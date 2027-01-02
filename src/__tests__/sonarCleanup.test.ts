// @unit — Feature: SonarCloud cleanup of drunk-pulumi-cloudflare-components with no change in behaviour (DRK-3109 §5)
// Characterization tests: today's code already satisfies every scenario here; they pin the behaviour the cleanup keeps.
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { DYNAMIC_TYPE, VAULT, ZONE_ID, ZONE_NAME, deploy, resetCloud } from './harness';
import { CloudflareZeroTrustAccount, CloudflareZeroTrustAccountArgs, domain, zeroTrust } from '../index';
import { parseIp, stringifyIp } from '../cidr-tools/ip-bigint';

const DEVICE_PROFILE_TYPE = 'cloudflare:index/zeroTrustDeviceDefaultProfile:ZeroTrustDeviceDefaultProfile';

let ruleFolders: string[] = [];

/** A gateway-rule folder holding `files` (name → text). */
const gatewayRuleFolder = (files: Record<string, string>) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gateway-rules-'));
  ruleFolders.push(dir);
  for (const [name, text] of Object.entries(files)) fs.writeFileSync(path.join(dir, name), text);
  return dir;
};

const deployAccount = (args: CloudflareZeroTrustAccountArgs) =>
  deploy((opts) => new CloudflareZeroTrustAccount('drunk-prod', args, opts));

beforeEach(resetCloud);
afterEach(() => {
  for (const dir of ruleFolders) fs.rmSync(dir, { recursive: true, force: true });
  ruleFolders = [];
});

describe('@unit Scenario Outline: The local-range part of the Zero Trust device exclusion list is the same as today', () => {
  // Given a Zero Trust account with private hostname routing turned on
  // And its device profile includes the local ranges <local ranges>
  // When the device exclusion list is worked out
  // Then the exclusions marked as local IP addresses are exactly <exclusions>, in this order
  it.each([
    ['none', undefined, ['172.16.0.0/12', '192.168.0.0/16', '10.0.0.0/8']],
    [
      '10.1.0.0/16',
      ['10.1.0.0/16'],
      [
        '10.0.0.0/16', '10.2.0.0/15', '10.4.0.0/14', '10.8.0.0/13', '10.16.0.0/12', '10.32.0.0/11', '10.64.0.0/10',
        '10.128.0.0/9', '172.16.0.0/12', '192.168.0.0/16',
      ],
    ],
    [
      '10.1.0.0/16 and 10.2.0.0/16',
      ['10.1.0.0/16', '10.2.0.0/16'],
      [
        '10.0.0.0/16', '10.3.0.0/16', '10.4.0.0/14', '10.8.0.0/13', '10.16.0.0/12', '10.32.0.0/11', '10.64.0.0/10',
        '10.128.0.0/9', '172.16.0.0/12', '192.168.0.0/16',
      ],
    ],
    [
      '172.20.0.0/16 and 192.168.1.0/24',
      ['172.20.0.0/16', '192.168.1.0/24'],
      [
        '10.0.0.0/8', '172.16.0.0/14', '172.21.0.0/16', '172.22.0.0/15', '172.24.0.0/13', '192.168.0.0/24',
        '192.168.2.0/23', '192.168.4.0/22', '192.168.8.0/21', '192.168.16.0/20', '192.168.32.0/19', '192.168.64.0/18',
        '192.168.128.0/17',
      ],
    ],
  ])('local ranges %s', async (_label, localRanges, exclusions) => {
    const d = await deployAccount({
      deviceProfiles: { enablePrivateHostNameRoute: true, localIncludesIpAddressSpaces: localRanges },
    });

    expect(d.error).toBeUndefined();
    expect(d.failures).toEqual([]);
    const [profile] = d.resources.filter((r) => r.type === DEVICE_PROFILE_TYPE);
    const local = profile.inputs.excludes
      .filter((e: { description?: string }) => e.description === 'Local Ip Addresses')
      .map((e: { address: string }) => e.address);
    expect(local).toEqual(exclusions);
  });
});

describe('@unit Scenario Outline: The gateway-rule folder is read the same as today', () => {
  // Given the gateway-rule folder <folder>
  // When the Zero Trust account reads the gateway rules
  // Then <result>
  const blockAds = JSON.stringify({ name: 'block-ads', action: 'block', enabled: true });
  const blockAdsRule = { name: 'block-ads', action: 'block', enabled: true };

  it.each([
    ['does not exist', () => path.join(os.tmpdir(), 'no-such-gateway-rule-folder-drk-3109'), []],
    [
      'holds "block-ads.json" with the rule inside "result" and an "id"',
      () =>
        gatewayRuleFolder({
          'block-ads.json': JSON.stringify({ result: { id: 'rule-0001', name: 'block-ads', action: 'block', enabled: true } }),
        }),
      [blockAdsRule],
    ],
    [
      'holds a traffic rule "block-ads" that has "conditions"',
      () =>
        gatewayRuleFolder({
          'block-ads.json': JSON.stringify({
            name: 'block-ads',
            action: 'block',
            traffic: 'any(dns.content_category[*] in {66})',
            conditions: [{ type: 'traffic', expression: { any: { in: { lhs: 'dns.content_category', rhs: [66] } } } }],
          }),
        }),
      [{ name: 'block-ads', action: 'block', traffic: 'any(dns.content_category[*] in {66})' }],
    ],
    [
      'holds "no-name.json" with no name and "block-ads.json"',
      () => gatewayRuleFolder({ 'no-name.json': JSON.stringify({ action: 'allow' }), 'block-ads.json': blockAds }),
      [blockAdsRule],
    ],
    [
      'holds "readme.txt" and "block-ads.json"',
      () => gatewayRuleFolder({ 'readme.txt': JSON.stringify({ name: 'readme', action: 'allow' }), 'block-ads.json': blockAds }),
      [blockAdsRule],
    ],
  ])('folder %s', async (_label, folder, rules) => {
    const d = await deployAccount({ imports: { gatewayRulesDirectory: folder() } });

    expect(d.error).toBeUndefined();
    expect(d.failures).toEqual([]);
    const imports = d.resources.filter((r) => 'gatewayRules' in r.inputs);
    expect(imports.map((r) => r.inputs.gatewayRules)).toEqual([rules]);
  });
});

describe('@unit Scenario: The origin-certificate identifier is the same as today', () => {
  // The harness's generic SDK fake answers `zones.list` with no `result`; this scenario needs a zone and no certificates.
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const helpers = require('../base/helpers');
  let harnessSdk: unknown;
  beforeEach(() => {
    harnessSdk = helpers.getCloudflareClient;
    helpers.getCloudflareClient = async () => ({
      zones: { list: async () => ({ result: [{ id: ZONE_ID, name: ZONE_NAME }] }) },
      originCACertificates: { list: async function* () {} },
    });
  });
  afterEach(() => {
    helpers.getCloudflareClient = harnessSdk;
  });

  it('an origin-certificate resource named "drunk-origin" gets identifier "70e4ab7b23a5190c162c156b9dc08ffcd47c04ec"', async () => {
    // Given an origin-certificate resource named "drunk-origin"
    // When the resource is created
    const d = await deploy((opts) => new domain.OriginCertResource('drunk-origin', { domain: ZONE_NAME }, opts));

    // Then its identifier is "70e4ab7b23a5190c162c156b9dc08ffcd47c04ec"
    expect(d.error).toBeUndefined();
    expect(d.failures).toEqual([]);
    expect(d.resources.map((r) => [r.name, r.id])).toEqual([
      ['drunk:cloudflare:OriginCertProvider:drunk-origin', '70e4ab7b23a5190c162c156b9dc08ffcd47c04ec'],
    ]);
  });
});

describe('@unit Scenario: The tunnel route configuration still creates one DNS record per host', () => {
  it('creates 2 proxied CNAME records, "app" and "api", pointing to the "drunk-tunnel" tunnel address', async () => {
    // Given a tunnel route configuration for tunnel "drunk-tunnel" with hosts "app.drunkcoding.net" and "api.drunkcoding.net"
    // When it is deployed in a test
    const d = await deploy(
      (opts) =>
        new zeroTrust.ZeroTunnelRouteConfig(
          'drunk-routes',
          {
            tunnelId: 'drunk-tunnel',
            hosts: [
              { fqdn: 'app.drunkcoding.net', protocol: 'https', ipAddress: '10.0.0.4' },
              { fqdn: 'api.drunkcoding.net', protocol: 'https', ipAddress: '10.0.0.5' },
            ],
          },
          opts,
        ),
    );

    // Then it creates 2 proxied CNAME records, "app.drunkcoding.net" and "api.drunkcoding.net", that point to the "drunk-tunnel" tunnel address
    expect(d.error).toBeUndefined();
    expect(d.failures).toEqual([]);
    const created = d.apiCalls
      .filter((c) => c.method === 'POST' && c.url.endsWith(`/zones/${ZONE_ID}/dns_records`))
      .map(({ body }) => ({ type: body.type, name: body.name, content: body.content, proxied: body.proxied }))
      .sort((a, b) => a.name.localeCompare(b.name));
    expect(created).toEqual([
      { type: 'CNAME', name: 'api.drunkcoding.net', content: 'drunk-tunnel.cfargotunnel.com', proxied: true },
      { type: 'CNAME', name: 'app.drunkcoding.net', content: 'drunk-tunnel.cfargotunnel.com', proxied: true },
    ]);
  });
});

describe('@unit Scenario: The Zero Trust account still creates the 6 resources it keeps no reference to', () => {
  it('creates the gateway certificate activation, connectivity settings, device settings, WARP access, vault secret and gateway policies import resources', async () => {
    // Given a Zero Trust account with every optional part turned on
    // When it is deployed in a test
    const d = await deployAccount({
      organization: { name: 'drunk' },
      enableAzIdentity: true,
      enableDeviceIntuneIntegration: true,
      deviceProfiles: { enablePrivateHostNameRoute: true, localIncludesIpAddressSpaces: ['10.1.0.0/16'] },
      tunnels: [{ name: 'app' }],
      vaultInfo: VAULT,
      imports: {
        gatewayRulesDirectory: gatewayRuleFolder({ 'block-ads.json': JSON.stringify({ name: 'block-ads', action: 'block' }) }),
      },
    });

    // Then it creates the gateway certificate activation, connectivity settings, device settings, WARP access,
    // vault secret and gateway policies import resources
    expect(d.error).toBeUndefined();
    expect(d.failures).toEqual([]);
    expect(d.resources.map((r) => `${r.type}::${r.name}`)).toEqual(
      expect.arrayContaining([
        `${DYNAMIC_TYPE}::drunk:cloudflare:ZeroTrustGatewayCertificateActivation:drunk-prod-gateway-cert-activation`,
        `${DYNAMIC_TYPE}::drunk:cloudflare:ZeroTrustConnectivitySettings:drunk-prod-connectivity-settings`,
        `${DYNAMIC_TYPE}::drunk:cloudflare:ZeroTrustDeviceSettings:drunk-prod-devices-settings`,
        `${DYNAMIC_TYPE}::drunk:cloudflare:ZeroTrustAccessWarp:drunk-prod-access-warp`,
        'drunk:azure:VaultSecret::drunk-prod-app-token',
        `${DYNAMIC_TYPE}::drunk:cloudflare:ZeroTrustPoliciesImport:drunk-prod-policies-import`,
      ]),
    );
  });
});

describe('@unit Scenario: An IPv6 address with a zone name keeps its address and zone name', () => {
  it('"fe80::1%eth0" is read and written back as "fe80::1%eth0"', () => {
    // Given the IPv6 address "fe80::1%eth0"
    // When the IP-range tools read and write it back
    const result = stringifyIp(parseIp('fe80::1%eth0'));

    // Then the result is "fe80::1%eth0"
    expect(result).toBe('fe80::1%eth0');
  });
});
