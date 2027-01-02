// Build additions to the Zero Trust reproduction (DRK-3088): first-deploy results, the URL anchor, the rule account,
// and a delete error naming several rules.
import * as pulumi from '@pulumi/pulumi';
import { ACCOUNT_ID, apiCallsSoFar, deploy, destroy, failSdk, resetCloud } from './harness';
import { zeroTrust } from '../index';
import { accountHelper } from '../helpers';

type Rule = zeroTrust.ZeroTrustPoliciesImportInputs['gatewayRules'][number];
type Build = (opts: pulumi.CustomResourceOptions) => unknown;

const rule = (name: string) => ({ name, filters: ['dns'], action: 'block' }) as Rule;
const policies = (accountId: string, gatewayRules: Rule[]) => (opts: pulumi.CustomResourceOptions) =>
  new zeroTrust.ZeroTrustPoliciesImportResource('policies', { accountId, gatewayRules }, opts);

beforeEach(resetCloud);

it.each([
  {
    resource: 'drunk:cloudflare:ZeroTrustAccessWarp:warp',
    build: ((o) =>
      new zeroTrust.ZeroTrustAccessWarpResource('warp', { accountId: ACCOUNT_ID, policies: ['p'] }, o)) as Build,
    outputs: { accountId: 'acc-0001', policies: ['p'] },
  },
  {
    resource: 'drunk:cloudflare:ZeroTrustConnectivitySettings:connectivity',
    build: ((o) =>
      new zeroTrust.ZeroTrustConnectivitySettingsResource(
        'connectivity',
        { accountId: ACCOUNT_ID, icmpProxyEnabled: true },
        o,
      )) as Build,
    outputs: { accountId: 'acc-0001', icmpProxyEnabled: true },
  },
  {
    resource: 'drunk:cloudflare:ZeroTrustDeviceSettings:devices',
    build: ((o) =>
      new zeroTrust.ZeroTrustDeviceSettingsResource(
        'devices',
        { accountId: ACCOUNT_ID, useZtVirtualIp: true },
        o,
      )) as Build,
    outputs: { accountId: 'acc-0001', useZtVirtualIp: true },
  },
])(
  'the first deploy of $resource has its name as id and its inputs as outputs',
  async ({ resource, build, outputs }) => {
    const d = await deploy(build);

    const created = d.resources.find((r) => r.name === resource);
    expect([created?.id, created?.outputs]).toEqual([resource.split(':').pop(), outputs]);
  },
);

it('a relative path that holds a URL is still sent under the account', async () => {
  await accountHelper.request('access/apps?domain=https://app.test', 'GET');

  expect(apiCallsSoFar().map((c) => c.url)).toEqual([
    'https://api.cloudflare.com/client/v4/accounts/acc-0001/access/apps?domain=https://app.test',
  ]);
});

it('an empty gatewayRules makes no Cloudflare call', async () => {
  const d = await deploy(policies(ACCOUNT_ID, []));

  expect(d.sdkCalls).toEqual([]);
});

it('rules are removed in the account they were created in, on update and on destroy', async () => {
  await deploy(policies('acc-other', [rule('Block Games'), rule('Block Bets')]));
  const updated = await deploy(policies('acc-other', [rule('Block Games')]));
  const gone = await destroy();

  const deletes = [...updated.sdkCalls, ...gone.sdkCalls].filter((c) => c.path === 'zeroTrust.gateway.rules.delete');
  expect(deletes.map((c) => c.args)).toEqual([
    ['rule-2', { account_id: 'acc-other' }],
    ['rule-1', { account_id: 'acc-other' }],
  ]);
});

it('a delete error names every rule that failed', async () => {
  await deploy(policies(ACCOUNT_ID, [rule('Block Games'), rule('Block Bets'), rule('Block Ads')]));
  failSdk('zeroTrust.gateway.rules.delete', 500, 'rule-1');
  failSdk('zeroTrust.gateway.rules.delete', 403, 'rule-3');

  const gone = await destroy();

  expect(gone.errors.map((e) => (e as Error).message)).toEqual([
    'Failed to delete Gateway rules: rule-1 (500 zeroTrust.gateway.rules.delete failed), rule-3 (403 zeroTrust.gateway.rules.delete failed)',
  ]);
});
