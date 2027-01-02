// @new — Feature: Combined Cloudflare setup with a read-only monitoring token (DRK-3021 §5, spec rev 6)
import {
  ACCOUNT_TOKEN_TYPE,
  Deployment,
  RegisteredResource,
  USER_TOKEN_TYPE,
  VAULT,
  ZERO_TRUST_COMPONENT_TYPE,
  ZONE_COMPONENT_TYPE,
  componentsWithOutputs,
  deploy,
  dnsRecordsCreated,
  ofType,
  permissionName,
  resetCloud,
  resolveAll,
  runInOwnProcess,
  vaultSecretsOf,
} from './harness';
import { CloudflareSetup, CloudflareSetupArgs } from '../index';

const ZONE_POLICY_RESOURCES = { 'com.cloudflare.api.account.acc-0001': { 'com.cloudflare.api.account.zone.*': '*' } };
const ACCOUNT_POLICY_RESOURCES = { 'com.cloudflare.api.account.acc-0001': '*' };

const deploySetup = (args: CloudflareSetupArgs) => deploy((opts) => new CloudflareSetup('drunk-prod', args, opts));

/** The one account token a deployment created; fails the test when there is not exactly one. */
const theToken = (d: Deployment<unknown>): RegisteredResource => {
  expect(d.error).toBeUndefined();
  expect(d.failures).toEqual([]);
  const tokens = ofType(d, ACCOUNT_TOKEN_TYPE);
  expect(tokens).toHaveLength(1);
  return tokens[0];
};

const policyOn = (token: RegisteredResource, resources: object) =>
  (token.inputs.policies as Array<{ effect: string; resources: string; permissionGroups: Array<{ id: string }> }>).find(
    (p) => JSON.stringify(JSON.parse(p.resources)) === JSON.stringify(resources),
  );

const permissionIds = (token: RegisteredResource) =>
  (token.inputs.policies as Array<{ permissionGroups: Array<{ id: string }> }>).flatMap((p) =>
    p.permissionGroups.map((g) => g.id),
  );

// Only Date is faked: Pulumi's own scheduling keeps the real timers.
const onDate = (iso: string) =>
  jest.useFakeTimers({
    now: new Date(iso),
    doNotFake: [
      'hrtime',
      'nextTick',
      'performance',
      'queueMicrotask',
      'setImmediate',
      'clearImmediate',
      'setInterval',
      'clearInterval',
      'setTimeout',
      'clearTimeout',
    ],
  });

beforeEach(resetCloud);
afterEach(() => jest.useRealTimers());

describe('Scenario Outline: Only the parts with options are created', () => {
  // Given the platform owner prepares the setup "drunk-prod" with <parts> options
  // When the platform owner deploys it
  // Then only the <parts> part is created
  const zone: CloudflareSetupArgs['zone'] = { dns: { records: [{ type: 'A', name: 'api', content: '203.0.113.10' }] } };
  const zeroTrust: CloudflareSetupArgs['zeroTrust'] = { organization: { name: 'drunk' } };

  it.each([
    // Examples from the spec
    { parts: 'zone', args: { zone, vaultInfo: VAULT }, zonePart: true, zeroTrustPart: false, tokenPart: false },
    { parts: 'Zero Trust', args: { zeroTrust, vaultInfo: VAULT }, zonePart: false, zeroTrustPart: true, tokenPart: false },
    { parts: 'token', args: { readOnlyToken: {}, vaultInfo: VAULT }, zonePart: false, zeroTrustPart: false, tokenPart: true },
    // Brief §6a D1: no part, every part
    { parts: 'no', args: { vaultInfo: VAULT }, zonePart: false, zeroTrustPart: false, tokenPart: false },
    {
      parts: 'every',
      args: { zone, zeroTrust, readOnlyToken: {}, vaultInfo: VAULT },
      zonePart: true,
      zeroTrustPart: true,
      tokenPart: true,
    },
  ])('with $parts options', async ({ args, zonePart, zeroTrustPart, tokenPart }) => {
    const d = await deploySetup(args);

    expect(d.error).toBeUndefined();
    expect(d.failures).toEqual([]);
    expect({
      zonePart: ofType(d, ZONE_COMPONENT_TYPE).length,
      zeroTrustPart: ofType(d, ZERO_TRUST_COMPONENT_TYPE).length,
      tokenPart: ofType(d, ACCOUNT_TOKEN_TYPE).length,
    }).toEqual({ zonePart: zonePart ? 1 : 0, zeroTrustPart: zeroTrustPart ? 1 : 0, tokenPart: tokenPart ? 1 : 0 });
  });
});

describe("Scenario: The zone part configures the environment's zone", () => {
  it('creates the record "api" in the zone "drunkcoding.net"', async () => {
    // Given the deployment environment names the zone "drunkcoding.net" (CLOUDFLARE_ZONE_ID, see setupEnv.ts)
    // And the setup "drunk-prod" has zone options with one DNS record "api"
    // When the platform owner deploys it
    const d = await deploySetup({ zone: { dns: { records: [{ type: 'A', name: 'api', content: '203.0.113.10' }] } } });

    // Then the record "api" is created in the zone "drunkcoding.net"
    expect(d.error).toBeUndefined();
    expect(d.failures).toEqual([]);
    expect(dnsRecordsCreated(d)).toEqual([{ zone: 'drunkcoding.net', name: 'api' }]);
  });
});

describe("Scenario: The Zero Trust part takes today's Zero Trust options", () => {
  it('creates the organization "drunk" as today\'s Zero Trust component creates it', async () => {
    // Given the setup "drunk-prod" has Zero Trust options with the organization "drunk"
    // When the platform owner deploys it
    const d = await deploySetup({ zeroTrust: { organization: { name: 'drunk' } } });

    // Then the Zero Trust organization "drunk" is created as today's Zero Trust component creates it
    expect(d.error).toBeUndefined();
    expect(d.failures).toEqual([]);
    const orgs = ofType(d, 'cloudflare:index/zeroTrustOrganization:ZeroTrustOrganization');
    expect(orgs.map((o) => o.inputs)).toEqual([
      {
        accountId: 'acc-0001',
        allowAuthenticateViaWarp: true,
        autoRedirectToIdentity: true,
        isUiReadOnly: false,
        sessionDuration: '8h',
        warpAuthSessionDuration: '24h',
        userSeatExpirationInactiveTime: '730h',
        name: 'drunk',
        authDomain: 'drunk.cloudflareaccess.com',
      },
    ]);
  });
});

describe('Scenario: One Key Vault is shared by the parts that store secrets', () => {
  it('saves the tunnel token and the read-only token both in "kv-drunk-prod"', async () => {
    // Given the setup "drunk-prod" has the vault "kv-drunk-prod", a tunnel "app" and token options
    // When the platform owner deploys it
    const d = await deploySetup({ zeroTrust: { tunnels: [{ name: 'app' }] }, readOnlyToken: {}, vaultInfo: VAULT });

    // Then the tunnel token and the read-only token are both saved in "kv-drunk-prod"
    expect(d.error).toBeUndefined();
    expect(d.failures).toEqual([]);
    expect(
      vaultSecretsOf(d)
        .map((s) => `${s.vaultName} <- ${s.value}`)
        .sort(),
    ).toEqual(['kv-drunk-prod <- cf-secret-token-value-1', 'kv-drunk-prod <- cf-tunnel-token-value']);
  });
});

describe('@integration Scenario: The token is account-owned and covers all zones', () => {
  it('creates the account-owned token "drunk-prod-readonly" over every zone of the account', async () => {
    // Given the setup "drunk-prod" has token options and the vault "kv-drunk-prod"
    // When the platform owner deploys it
    const d = await deploySetup({ readOnlyToken: {}, vaultInfo: VAULT });

    // Then Cloudflare holds an account-owned token "drunk-prod-readonly"
    const token = theToken(d);
    expect(ofType(d, USER_TOKEN_TYPE)).toEqual([]);
    expect(token.inputs.accountId).toBe('acc-0001');
    expect(token.inputs.name).toBe('drunk-prod-readonly');
    // And the token covers every zone in the account, including zones added later (the zone.* wildcard)
    expect(policyOn(token, ZONE_POLICY_RESOURCES)).toBeDefined();
  });
});

describe('Scenario: The token carries exactly the read list', () => {
  it('carries the 8 zone reads on all zones and the 10 account reads on the account, nothing else', async () => {
    // Given the setup "drunk-prod" has token options
    // When the platform owner deploys it
    const token = theToken(await deploySetup({ readOnlyToken: {}, vaultInfo: VAULT }));

    // Then the token carries Zone, Zone Settings, DNS, SSL and Certificates, Zone WAF, Firewall Services,
    // Analytics and Logs Read on all zones
    const zonePolicy = policyOn(token, ZONE_POLICY_RESOURCES)!;
    expect(zonePolicy.effect).toBe('allow');
    expect(zonePolicy.permissionGroups.map((g) => g.id).sort()).toEqual([
      'pg-analytics-read',
      'pg-dns-read',
      'pg-firewall-read',
      'pg-ssl-read',
      'pg-zone-logs-read',
      'pg-zone-read',
      'pg-zone-settings-read',
      'pg-zone-waf-read',
    ]);
    // And the token carries Account Settings, Account WAF, Account Rulesets, Account Analytics, Logs, Zero Trust,
    // Access Apps, Access Policies, Access Audit Logs and Cloudflare Tunnel Read on the account
    const accountPolicy = policyOn(token, ACCOUNT_POLICY_RESOURCES)!;
    expect(accountPolicy.effect).toBe('allow');
    expect(accountPolicy.permissionGroups.map((g) => g.id).sort()).toEqual([
      'pg-access-apps-read',
      'pg-access-audit-logs-read',
      'pg-access-policies-read',
      'pg-account-analytics-read',
      'pg-account-logs-read',
      'pg-account-rulesets-read',
      'pg-account-settings-read',
      'pg-account-waf-read',
      'pg-tunnel-read',
      'pg-zero-trust-read',
    ]);
    // And the token carries no other permission
    expect(token.inputs.policies).toHaveLength(2);
    expect(permissionIds(token)).toHaveLength(18);
  });
});

describe('Scenario: The token never carries a write or sensitive read', () => {
  it('carries no Edit permission, no Zero Trust: PII Read and no Access: Keys Read', async () => {
    // Given the setup "drunk-prod" has token options
    // When the platform owner deploys it
    const token = theToken(await deploySetup({ readOnlyToken: {}, vaultInfo: VAULT }));
    const names = permissionIds(token).map(permissionName);

    // Then the token carries no Edit permission
    expect(names.filter((n) => n === undefined || / (Edit|Write)$/.test(n))).toEqual([]);
    // And the token carries neither Zero Trust: PII Read nor Access: Keys Read
    expect(names).not.toContain('Zero Trust: PII Read');
    expect(names).not.toContain('Access: Keys Read');
  });
});

describe('Scenario: A permission Cloudflare does not offer stops the deployment', () => {
  it('fails naming "Account Rulesets Read" and creates no token', () => {
    // Given Cloudflare no longer offers the permission "Account Rulesets Read"
    // When the platform owner deploys the setup "drunk-prod" with token options (in its own process: see harness)
    const outcome = runInOwnProcess<{ errors: string[]; tokens: number }>(
      'deployWithoutPermission.ts',
      'Account Rulesets Read',
    );

    // Then the deployment fails with a message naming "Account Rulesets Read"
    expect(outcome.errors.filter((e) => e.includes('Account Rulesets Read'))).not.toEqual([]);
    // And no token is created
    expect(outcome.tokens).toBe(0);
  }, 60_000);
});

describe('Scenario Outline: The IP limit is optional', () => {
  // Given the setup "drunk-prod" has token options with allowed IPs <allowed>
  // When the platform owner deploys it
  // Then the token works from <works from>
  it.each([
    // Examples from the spec
    { allowed: ['203.0.113.10/32'], worksFrom: '203.0.113.10 only', condition: { requestIp: { ins: ['203.0.113.10/32'] } } },
    { allowed: undefined, worksFrom: 'any IP address', condition: undefined },
    // Brief §6a D3: an empty list, an IPv6 range
    { allowed: [], worksFrom: 'any IP address', condition: undefined },
    { allowed: ['2001:db8::/32'], worksFrom: '2001:db8::/32 only', condition: { requestIp: { ins: ['2001:db8::/32'] } } },
  ])('allowed IPs $allowed -> works from $worksFrom', async ({ allowed, condition }) => {
    const token = theToken(await deploySetup({ readOnlyToken: { allowedIps: allowed }, vaultInfo: VAULT }));

    expect(token.inputs.condition).toEqual(condition);
  });
});

describe('Scenario: The default expiry is one year after first creation and is kept', () => {
  it('still expires on 2028-01-10 when deployed again on 2027-03-01', async () => {
    // Given the setup "drunk-prod" with token options and no expiry date was first deployed on 2027-01-10
    onDate('2027-01-10T00:00:00.000Z');
    const first = theToken(await deploySetup({ readOnlyToken: {}, vaultInfo: VAULT }));
    expect(new Date(first.inputs.expiresOn).toISOString()).toBe('2028-01-10T00:00:00.000Z');

    // When the platform owner deploys it again on 2027-03-01
    onDate('2027-03-01T00:00:00.000Z');
    const again = theToken(await deploySetup({ readOnlyToken: {}, vaultInfo: VAULT }));

    // Then the token still expires on 2028-01-10
    expect(new Date(again.inputs.expiresOn).toISOString()).toBe('2028-01-10T00:00:00.000Z');
    expect(again.id).toBe(first.id);
  });
});

describe('Scenario: A given expiry date is used', () => {
  it('expires on 2027-06-30', async () => {
    // Given the setup "drunk-prod" has token options with the expiry date 2027-06-30
    // When the platform owner deploys it
    const token = theToken(
      await deploySetup({ readOnlyToken: { expiresOn: '2027-06-30T00:00:00Z' }, vaultInfo: VAULT }),
    );

    // Then the token expires on 2027-06-30
    expect(token.inputs.expiresOn).toBe('2027-06-30T00:00:00Z');
  });
});

describe('Scenario: Changing the expiry date replaces the token and the secret', () => {
  it('replaces the token expiring 2027-06-30 with one expiring 2027-12-31 and stores the new value', async () => {
    // Given the token of "drunk-prod" expires on 2027-06-30
    const old = theToken(await deploySetup({ readOnlyToken: { expiresOn: '2027-06-30T00:00:00Z' }, vaultInfo: VAULT }));
    expect(old.outputs.value).toBe('cf-secret-token-value-1');

    // When the platform owner changes the expiry date to 2027-12-31 and deploys
    const d = await deploySetup({ readOnlyToken: { expiresOn: '2027-12-31T00:00:00Z' }, vaultInfo: VAULT });

    // Then a new token expiring on 2027-12-31 replaces the old one
    const replacement = theToken(d);
    expect(replacement.id).not.toBe(old.id);
    expect(replacement.inputs.expiresOn).toBe('2027-12-31T00:00:00Z');
    expect(replacement.outputs.value).toBe('cf-secret-token-value-2');
    // And the secret "cloudflare-readonly-token" holds the new token value
    expect(vaultSecretsOf(d)).toEqual([
      { vaultName: 'kv-drunk-prod', name: 'cloudflare-readonly-token', value: 'cf-secret-token-value-2' },
    ]);
  });
});

describe('Scenario Outline: The token value is saved to Key Vault', () => {
  // Given the setup "drunk-prod" has the vault "kv-drunk-prod" and token options with secret name <given>
  // When the platform owner deploys it
  // Then the token value is saved in "kv-drunk-prod" as <secret>
  it.each([
    { given: undefined, secret: 'cloudflare-readonly-token' },
    { given: 'cf-agent-token', secret: 'cf-agent-token' },
  ])('secret name $given -> saved as $secret', async ({ given, secret }) => {
    const d = await deploySetup({ readOnlyToken: { vaultSecretName: given }, vaultInfo: VAULT });

    theToken(d);
    expect(vaultSecretsOf(d)).toEqual([{ vaultName: 'kv-drunk-prod', name: secret, value: 'cf-secret-token-value-1' }]);
  });
});

describe('Scenario: Token options without a vault are refused', () => {
  it('fails saying a Key Vault is required and creates no token', async () => {
    // Given the setup "drunk-prod" has token options and no vault
    // When the platform owner deploys it
    const d = await deploySetup({ readOnlyToken: {} });

    // Then the deployment fails with a message that a Key Vault is required
    expect(d.error).toBeInstanceOf(Error);
    expect((d.error as Error).message).toMatch(/Key Vault is required/);
    // And no token is created
    expect(ofType(d, ACCOUNT_TOKEN_TYPE)).toEqual([]);
  });
});

describe('Scenario: The token part reports its details but never the value', () => {
  it('reports id, name, expiry and secret name, and no output or log line holds the value', async () => {
    // Given the setup "drunk-prod" has token options and the vault "kv-drunk-prod"
    // When the platform owner deploys it
    onDate('2027-01-10T00:00:00.000Z');
    const d = await deploySetup({ readOnlyToken: {}, vaultInfo: VAULT });
    const token = theToken(d);

    // Then the outputs show the token id, the name "drunk-prod-readonly", the expiry date and the secret name
    // "cloudflare-readonly-token"
    const outputs = (await resolveAll(d.result!.getOutputs())) as Record<string, any>;
    const { expiresOn, ...rest } = outputs.readOnlyToken;
    expect(rest).toEqual({ id: token.id, name: 'drunk-prod-readonly', vaultSecretName: 'cloudflare-readonly-token' });
    expect(new Date(expiresOn).toISOString()).toBe('2028-01-10T00:00:00.000Z');

    // And no output or log line contains the token value
    expect(token.outputs.value).toBe('cf-secret-token-value-1');
    for (const component of componentsWithOutputs()) {
      expect(JSON.stringify(await resolveAll(component.getOutputs()))).not.toContain('cf-secret-token-value-1');
    }
    expect(d.logs.filter((line) => line.includes('cf-secret-token-value-1'))).toEqual([]);
  });
});
