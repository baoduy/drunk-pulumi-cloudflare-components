// @new — Bug reproduction: Zero Trust dynamic resources never update or clean up
// (DRK-3074 items 1–4; owner decisions 2027-01-02; brief DRK-3088 §6a)
import * as pulumi from '@pulumi/pulumi';
import {
  ACCOUNT_ID,
  Deployment,
  SdkCall,
  apiCallsSoFar,
  deploy,
  destroy,
  failSdk,
  gatewayRulesIn,
  resetCloud,
  resolveAll,
  runInOwnProcess,
  seedCertificate,
  seedGatewayRules,
} from './harness';
import { zeroTrust } from '../index';
import { accountHelper } from '../helpers';
import type { PoliciesPlan } from './support/deployPoliciesImport';

type Rule = zeroTrust.ZeroTrustPoliciesImportInputs['gatewayRules'][number];

const WARP_URL = 'https://api.cloudflare.com/client/v4/accounts/acc-0001/access/warp';
const CERT = 'drunk:cloudflare:ZeroTrustGatewayCertificateActivation:gateway-cert';
const POLICIES = 'drunk:cloudflare:ZeroTrustPoliciesImport:policies';

const resourceOf = (d: Deployment<unknown>, name: string) => d.resources.find((r) => r.name === name);
const rest = (d: Deployment<unknown>) => d.apiCalls.map((c) => `${c.method} ${c.url}`);
const sdk = (d: { sdkCalls: SdkCall[] }) => d.sdkCalls.map((c) => [c.path, ...c.args]);
const deletes = (d: { sdkCalls: SdkCall[] }) =>
  d.sdkCalls.filter((c) => c.path === 'zeroTrust.gateway.rules.delete').map((c) => c.args);
const ruleIds = () => gatewayRulesIn().map((r) => r.id);

const ok = (d: Deployment<unknown>) => {
  expect(d.error).toBeUndefined();
  expect(d.failures).toEqual([]);
};

beforeEach(resetCloud);

describe('@new Item 1: an edit to a Zero Trust settings resource reaches Cloudflare on the next up', () => {
  const settings = [
    {
      resource: 'ZeroTrustAccessWarp',
      name: 'drunk:cloudflare:ZeroTrustAccessWarp:warp',
      build: (inputs: object, opts: pulumi.CustomResourceOptions) =>
        new zeroTrust.ZeroTrustAccessWarpResource('warp', { ...inputs } as any, opts),
      before: { accountId: ACCOUNT_ID, policies: ['policy-1'] },
      after: { accountId: ACCOUNT_ID, policies: ['policy-2'] },
      calls: (d: Deployment<unknown>) => d.apiCalls.map((c) => [c.method, c.url, c.body]),
      sent: [
        ['GET', WARP_URL, undefined],
        ['PUT', WARP_URL, { policies: ['policy-2'], allowed_idps: [] }],
      ],
    },
    {
      resource: 'ZeroTrustConnectivitySettings',
      name: 'drunk:cloudflare:ZeroTrustConnectivitySettings:connectivity',
      build: (inputs: object, opts: pulumi.CustomResourceOptions) =>
        new zeroTrust.ZeroTrustConnectivitySettingsResource('connectivity', { ...inputs } as any, opts),
      before: { accountId: ACCOUNT_ID, icmpProxyEnabled: false, offrampWarpEnabled: true },
      after: { accountId: ACCOUNT_ID, icmpProxyEnabled: true, offrampWarpEnabled: true },
      calls: sdk,
      sent: [
        [
          'zeroTrust.connectivitySettings.edit',
          { account_id: 'acc-0001', icmp_proxy_enabled: true, offramp_warp_enabled: true },
        ],
      ],
    },
    {
      resource: 'ZeroTrustDeviceSettings',
      name: 'drunk:cloudflare:ZeroTrustDeviceSettings:devices',
      build: (inputs: object, opts: pulumi.CustomResourceOptions) =>
        new zeroTrust.ZeroTrustDeviceSettingsResource('devices', { ...inputs } as any, opts),
      before: { accountId: ACCOUNT_ID, gatewayProxyEnabled: false, disableForTime: 3600 },
      after: { accountId: ACCOUNT_ID, gatewayProxyEnabled: true, disableForTime: 3600 },
      calls: sdk,
      sent: [
        [
          'zeroTrust.devices.settings.update',
          { account_id: 'acc-0001', disable_for_time: 3600, gateway_proxy_enabled: true },
        ],
      ],
    },
  ];

  // Given a deployed <resource>
  // When one of its inputs is edited and the platform owner deploys again
  // Then Cloudflare receives the edited value and the new inputs are saved
  it.each(settings)('D1: $resource sends the edited value', async ({ name, build, before, after, calls, sent }) => {
    await deploy((opts) => build(before, opts));

    const d = await deploy((opts) => build(after, opts));

    ok(d);
    expect(calls(d)).toEqual(sent);
    expect(resourceOf(d, name)?.outputs).toEqual(after);
  });

  it.each(settings)('D2: $resource sends nothing when its inputs are unchanged', async ({ build, before }) => {
    await deploy((opts) => build(before, opts));

    const d = await deploy((opts) => build(before, opts));

    ok(d);
    expect(d.apiCalls).toEqual([]);
    expect(d.sdkCalls).toEqual([]);
  });
});

describe('@new Item 2: ZeroTrustAccessWarp writes to the account it is given', () => {
  it.each([
    {
      row: 'D4',
      accountId: 'acc-other',
      url: 'https://api.cloudflare.com/client/v4/accounts/acc-other/access/warp',
    },
    { row: 'D5', accountId: '', url: 'https://api.cloudflare.com/client/v4/accounts/acc-0001/access/warp' },
  ])('$row: accountId "$accountId" reads and writes $url', async ({ accountId, url }) => {
    const d = await deploy(
      (opts) => new zeroTrust.ZeroTrustAccessWarpResource('warp', { accountId, policies: ['policy-1'] }, opts),
    );

    ok(d);
    expect(rest(d)).toEqual([`GET ${url}`, `PUT ${url}`]);
  });

  it('D6: an http:// URL is requested as-is', async () => {
    await accountHelper.request('http://api.test/client/v4/accounts/acc-other/access/warp', 'GET');

    expect(apiCallsSoFar().map((c) => `${c.method} ${c.url}`)).toEqual([
      'GET http://api.test/client/v4/accounts/acc-other/access/warp',
    ]);
  });
});

describe('@new Item 3: a new gateway certificate is activated; the id and status hold on every path', () => {
  const activation = (certificateId: string) => (opts: pulumi.CustomResourceOptions) =>
    new zeroTrust.ZeroTrustGatewayCertificateActivationResource(
      'gateway-cert',
      { accountId: ACCOUNT_ID, certificateId },
      opts,
    );

  it('D3: a changed certificateId activates the new, inactive certificate', async () => {
    await deploy(activation('cert-1'));
    seedCertificate('cert-2', 'inactive');

    const d = await deploy(activation('cert-2'));

    ok(d);
    expect(sdk(d)).toEqual([
      ['zeroTrust.gateway.certificates.get', 'cert-2', { account_id: 'acc-0001' }],
      ['zeroTrust.gateway.certificates.activate', 'cert-2', { account_id: 'acc-0001' }],
    ]);
    expect(resourceOf(d, CERT)?.outputs).toEqual({
      accountId: 'acc-0001',
      certificateId: 'cert-2',
      status: 'pending_deployment',
    });
  });

  it.each([
    { row: 'D7/D8', binding: 'available', activated: false, status: 'available' },
    { row: 'D7/D8', binding: 'inactive', activated: true, status: 'pending_deployment' },
  ])('$row: a certificate found $binding gives id "gateway-cert" and status $status', async (c) => {
    seedCertificate('cert-1', c.binding);

    const d = await deploy(activation('cert-1'));

    ok(d);
    expect(d.sdkCalls.map((s) => s.path)).toEqual(
      c.activated
        ? ['zeroTrust.gateway.certificates.get', 'zeroTrust.gateway.certificates.activate']
        : ['zeroTrust.gateway.certificates.get'],
    );
    expect(resourceOf(d, CERT)?.id).toBe('gateway-cert');
    // Row 9: `status` is typed as the string it holds (checked by `tsc -p tsconfig.test.json`).
    const status: pulumi.Output<zeroTrust.ZeroTrustGatewayCertificateActivationOutputs['status']> = d.result!.status;
    expect(await resolveAll(status)).toBe(c.status);
  });
});

describe('@new Item 4: ZeroTrustPoliciesImport deletes every rule it created, and only those', () => {
  const rule = (name: string, filter = 'dns', action = 'block') => ({ name, filters: [filter], action }) as Rule;
  const deployPolicies = (gatewayRules: Rule[], namePrefix?: string) =>
    deploy(
      (opts) =>
        new zeroTrust.ZeroTrustPoliciesImportResource(
          'policies',
          { accountId: ACCOUNT_ID, namePrefix, gatewayRules },
          opts,
        ),
    );
  const recordIdsOf = (d: Deployment<unknown>) => resourceOf(d, POLICIES)?.outputs.recordIds;
  const runPlan = (plan: PoliciesPlan) =>
    runInOwnProcess<{ steps: Array<{ errors: string[]; calls: string[] }>; rules: Array<{ id: string }> }>(
      'deployPoliciesImport.ts',
      JSON.stringify(plan),
    );
  const GAMES = rule('Block Games');
  const BETS = rule('Block Bets');
  const ADS = rule('Block Ads', 'http');
  const ACCOUNT = { account_id: 'acc-0001' };
  const FAILED_REGISTER =
    'failed to register new resource drunk:cloudflare:ZeroTrustPoliciesImport:policies [pulumi-nodejs:dynamic:Resource]';

  it('D9: a rule that exists by name (prefixed or not) is updated but not recorded', async () => {
    seedGatewayRules([
      { id: 'seed-prefixed', name: '[pulumi] DNS Block Games', filters: ['dns'] },
      { id: 'seed-plain', name: 'HTTP Block Ads', filters: ['http'] },
    ]);

    const d = await deployPolicies([GAMES, ADS, BETS], '[pulumi]');

    ok(d);
    // each call with its target: the rule id, the new rule's name, or the listed account
    const target = (a: any) => (typeof a === 'string' ? a : (a.name ?? a.account_id));
    expect(d.sdkCalls.map((c) => [c.path, target(c.args[0])])).toEqual([
      ['zeroTrust.gateway.rules.list', 'acc-0001'],
      ['zeroTrust.gateway.rules.update', 'seed-prefixed'],
      ['zeroTrust.gateway.rules.update', 'seed-plain'],
      ['zeroTrust.gateway.rules.create', '[pulumi] DNS Block Bets'],
    ]);
    expect(gatewayRulesIn().map((r) => [r.id, r.name])).toEqual([
      ['seed-prefixed', '[pulumi] DNS Block Games'],
      ['seed-plain', '[pulumi] HTTP Block Ads'],
      ['rule-1', '[pulumi] DNS Block Bets'],
    ]);
    expect(recordIdsOf(d)).toEqual(['rule-1']);
  });

  it('D10: a created rule removed from gatewayRules is deleted and leaves recordIds', async () => {
    await deployPolicies([GAMES, BETS]);

    const d = await deployPolicies([GAMES]);

    ok(d);
    expect(deletes(d)).toEqual([['rule-2', ACCOUNT]]);
    expect(recordIdsOf(d)).toEqual(['rule-1']);
    expect(ruleIds()).toEqual(['rule-1']);
  });

  it('D11: an adopted rule removed from gatewayRules stays in Cloudflare', async () => {
    seedGatewayRules([{ id: 'seed-games', name: 'DNS Block Games', filters: ['dns'] }]);
    await deployPolicies([GAMES, BETS]);

    const d = await deployPolicies([BETS]);

    ok(d);
    expect(deletes(d)).toEqual([]);
    expect(recordIdsOf(d)).toEqual(['rule-1']);
    expect(ruleIds()).toEqual(['seed-games', 'rule-1']);
  });

  it('D12: an empty gatewayRules deletes every rule it created', async () => {
    await deployPolicies([GAMES, BETS]);
    expect(ruleIds()).toEqual(['rule-1', 'rule-2']);

    const d = await deployPolicies([]);

    ok(d);
    expect(deletes(d)).toEqual([
      ['rule-1', ACCOUNT],
      ['rule-2', ACCOUNT],
    ]);
    expect(recordIdsOf(d)).toEqual([]);
    expect(ruleIds()).toEqual([]);
  });

  it('D13: a failed write fails the run before anything is deleted', () => {
    const outcome = runPlan({
      steps: [
        { gatewayRules: [GAMES, BETS] },
        {
          gatewayRules: [rule('Block Games', 'dns', 'allow')],
          fail: [{ path: 'zeroTrust.gateway.rules.update', status: 500 }],
        },
      ],
    });

    expect(outcome.steps[1].errors).toEqual([
      `${FAILED_REGISTER}: Error processing policy "Block Games": Error: 500 zeroTrust.gateway.rules.update failed`,
    ]);
    expect(outcome.steps[1].calls).toEqual(['zeroTrust.gateway.rules.list', 'zeroTrust.gateway.rules.update rule-1']);
    expect(outcome.rules.map((r) => r.id)).toEqual(['rule-1', 'rule-2']);
  });

  it('D14: destroy deletes only the rules it created', async () => {
    seedGatewayRules([{ id: 'seed-games', name: 'DNS Block Games', filters: ['dns'] }]);
    await deployPolicies([GAMES, BETS]);

    const gone = await destroy();

    expect(gone.errors).toEqual([]);
    expect(deletes(gone)).toEqual([['rule-1', ACCOUNT]]);
    expect(ruleIds()).toEqual(['seed-games']);
  });

  describe('D15: a rule Cloudflare reports already gone (404) counts as deleted', () => {
    beforeEach(async () => {
      await deployPolicies([GAMES, BETS, ADS]);
      failSdk('zeroTrust.gateway.rules.delete', 404, 'rule-2');
    });

    it('on destroy', async () => {
      const gone = await destroy();

      expect(gone.errors).toEqual([]);
      expect(deletes(gone)).toEqual([
        ['rule-1', ACCOUNT],
        ['rule-2', ACCOUNT],
        ['rule-3', ACCOUNT],
      ]);
      // rule-2 answered 404: Cloudflare no longer has it (the fake keeps it only because the failure was injected)
      expect(ruleIds()).toEqual(['rule-2']);
    });

    it('on update', async () => {
      const d = await deployPolicies([]);

      ok(d);
      expect(deletes(d).map(([id]) => id)).toEqual(['rule-1', 'rule-2', 'rule-3']);
      expect(recordIdsOf(d)).toEqual([]);
    });
  });

  describe('D16: a failed delete (500) still tries every other rule, then fails naming it', () => {
    const FAILED = 'Failed to delete Gateway rules: rule-1 (500 zeroTrust.gateway.rules.delete failed)';

    it('on destroy', async () => {
      await deployPolicies([GAMES, BETS, ADS]);
      failSdk('zeroTrust.gateway.rules.delete', 500, 'rule-1');

      const gone = await destroy();

      expect(gone.errors.map((e) => (e as Error).message)).toEqual([FAILED]);
      expect(deletes(gone).map(([id]) => id)).toEqual(['rule-1', 'rule-2', 'rule-3']);
      expect(ruleIds()).toEqual(['rule-1']);
    });

    it('on update: the failed rule stays tracked and the next run deletes it', () => {
      const outcome = runPlan({
        steps: [
          { gatewayRules: [GAMES, BETS, ADS] },
          { gatewayRules: [], fail: [{ path: 'zeroTrust.gateway.rules.delete', status: 500, id: 'rule-1' }] },
          { gatewayRules: [] },
        ],
      });
      const deleted = (step: number) => outcome.steps[step].calls.filter((c) => c.includes('.delete '));

      expect(outcome.steps[1].errors).toEqual([`${FAILED_REGISTER}: ${FAILED}`]);
      expect(deleted(1)).toEqual([
        'zeroTrust.gateway.rules.delete rule-1',
        'zeroTrust.gateway.rules.delete rule-2',
        'zeroTrust.gateway.rules.delete rule-3',
      ]);
      // R4: the failed run left the state unchanged, so all three are still tracked and tried again;
      // rule-2 and rule-3 are gone by now (404), which counts as deleted.
      expect(outcome.steps[2].errors).toEqual([]);
      expect(deleted(2)).toEqual([
        'zeroTrust.gateway.rules.delete rule-1',
        'zeroTrust.gateway.rules.delete rule-2',
        'zeroTrust.gateway.rules.delete rule-3',
      ]);
      expect(outcome.rules).toEqual([]);
    });
  });
});
