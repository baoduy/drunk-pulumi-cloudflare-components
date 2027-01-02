// Build tests for the SonarCloud cleanup (DRK-3109): pin today's behaviour of every file the cleanup touched,
// so the refactors are proven byte-identical. Expected values are today's outputs, worked out by hand.
import { ACCOUNT_ID, DYNAMIC_TYPE, ZONE_ID, ZONE_NAME, deploy, destroy, resetCloud } from './harness';
import { FirewallRulesetResource, TurnstileResource, ruleHelpers, zeroTrust } from '../index';
import { CfDomainClient } from '../domain/CloudflareClient';
import cidr from '../cidr-tools';
import { ipVersion, normalizeIp, parseIp } from '../cidr-tools/ip-bigint';
import { readConfigs } from '../helpers/helpersFunctions';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

// eslint-disable-next-line @typescript-eslint/no-require-imports
const helpers = require('../base/helpers');
const harnessSdk = helpers.getCloudflareClient;
let sdkCalls: unknown[][] = [];

/** An SDK method that records its call and answers with `answer(...args)`. */
const call =
  (name: string, answer: (...args: any[]) => unknown = () => ({})) =>
  async (...args: any[]) => {
    sdkCalls.push([name, ...args]);
    return answer(...args);
  };
/** An SDK list method: returns an async-iterable page of `items` without being awaited. */
const pages =
  (name: string, items: unknown[]) =>
  (...args: any[]) => {
    sdkCalls.push([name, ...args]);
    return (async function* () {
      yield* items;
    })();
  };
const useSdk = (sdk: object) => {
  helpers.getCloudflareClient = async () => sdk;
};

beforeEach(resetCloud);
afterEach(() => {
  helpers.getCloudflareClient = harnessSdk;
  sdkCalls = [];
});

describe('cidr-tools keeps its results', () => {
  it.each([
    ['adjacent ranges', ['10.0.0.0/24', '10.0.1.0/24'], ['10.0.0.0/23']],
    ['ranges with a gap', ['10.0.2.0/24', '10.0.0.0/24'], ['10.0.0.0/24', '10.0.2.0/24']],
    ['a single IP', '1.2.3.4', ['1.2.3.4/32']],
    ['IPv4 before IPv6', ['::1/128', '10.0.0.0/8'], ['10.0.0.0/8', '::1/128']],
    ['two IPs whose second is even', ['10.0.0.1', '10.0.0.2'], ['10.0.0.1/32', '10.0.0.2/32']],
    ['two IPs whose second is odd', ['10.0.0.2', '10.0.0.3'], ['10.0.0.2/31']],
    ['a run not on a block boundary', ['10.0.0.1', '10.0.0.2', '10.0.0.3', '10.0.0.4'], ['10.0.0.1/32', '10.0.0.2/31', '10.0.0.4/32']],
    ['a run whose first block starts past its start', ['10.0.0.7', '10.0.0.8/29', '10.0.0.16'], ['10.0.0.7/32', '10.0.0.8/29', '10.0.0.16/32']],
    ['a run that ends on a block boundary', ['10.0.0.4/30', '10.0.0.8/30'], ['10.0.0.4/30', '10.0.0.8/30']],
    ['a range that holds an IP', ['10.0.0.0/24', '10.0.0.5'], ['10.0.0.0/24']],
  ])('mergeCidr merges %s', (_, nets, expected) => {
    expect(cidr.mergeCidr(nets)).toEqual(expected);
  });

  it.each([
    ['the upper half', '10.0.0.0/23', '10.0.1.0/24', ['10.0.0.0/24']],
    ['the same range', '10.0.0.0/24', '10.0.0.0/24', []],
    ['an unrelated range', '10.0.0.0/24', '192.168.0.0/24', ['10.0.0.0/24']],
    ['a range that holds it', '10.0.1.0/24', '10.0.0.0/16', []],
    ['the lower half of an IPv6 range', '2001:db8::/32', '2001:db8::/33', ['2001:db8:8000::/33']],
    ['a range in the middle', '10.0.0.0/30', '10.0.0.1', ['10.0.0.0/32', '10.0.0.2/31']],
    ['part of the first range, sorting the rest', ['10.0.0.0/24', '10.0.2.0/24'], '10.0.0.0/25', ['10.0.0.128/25', '10.0.2.0/24']],
    ['nothing from IPv6, keeping IPv4 first', ['::1/128', '10.0.0.0/8'], '192.168.0.0/16', ['10.0.0.0/8', '::1/128']],
  ])('excludeCidr removes %s', (_, base, excl, expected) => {
    expect(cidr.excludeCidr(base, excl)).toEqual(expected);
  });

  it('expandCidr lists every IP of a network', () => {
    expect([...cidr.expandCidr('10.0.0.0/30')]).toEqual(['10.0.0.0', '10.0.0.1', '10.0.0.2', '10.0.0.3']);
  });

  it.each([
    ['10.0.0.0/8', '10.1.0.0/16', true],
    ['10.1.0.0/16', '10.0.0.0/8', true],
    ['10.0.0.0/8', '192.168.0.0/16', false],
    ['192.168.0.0/16', '10.0.0.0/8', false],
    ['10.0.0.0/8', '::/0', false],
  ])('overlapCidr(%s, %s) is %s', (a, b, expected) => {
    expect(cidr.overlapCidr(a, b)).toBe(expected);
  });

  it.each([
    ['10.0.0.0/8', ['10.1.0.0/16', '10.2.0.0/16'], true],
    ['10.1.0.0/16', '10.0.0.0/8', false],
    ['10.0.0.0/16', '9.0.0.0/8', false],
    ['10.0.0.0/8', '::1', false],
  ])('containsCidr(%s, %s) is %s', (a, b, expected) => {
    expect(cidr.containsCidr(a, b)).toBe(expected);
  });

  it.each([
    ['10.0.0.5/24', undefined, '10.0.0.0/24'],
    [['2001:0db8:0000::1'], undefined, ['2001:db8::1']],
    ['2001:db8::/32', { compress: false }, '2001:db8:0:0:0:0:0:0/32'],
  ])('normalizeCidr(%j, %j) is %j', (net, opts, expected) => {
    expect(cidr.normalizeCidr(net, opts)).toEqual(expected);
  });

  it('parseCidr keeps an IPv4-mapped address in dotted form', () => {
    expect(cidr.parseCidr('::ffff:1.2.3.4/128').cidr).toBe('::ffff:1.2.3.4/128');
  });

  it.each(['foo', '10.0.0.0/x'])('parseCidr rejects "%s"', (net) => {
    expect(() => cidr.parseCidr(net)).toThrow(`Network is not a CIDR or IP: ${net}`);
  });
});

describe('ip-bigint keeps its results', () => {
  it.each([
    ['::ffff:1.2.3.4', undefined, '::ffff:1.2.3.4'],
    ['::ffff:1.2.3.4', { hexify: true }, '::ffff:102:304'],
    ['::ffff:1.2.3.4', { compress: false }, '0:0:0:0:0:ffff:1.2.3.4'],
    ['1::1.2.3.4', undefined, '1::1.2.3.4'],
    ['2001:db8::1', { compress: false }, '2001:db8:0:0:0:0:0:1'],
    ['2001:db8:0:0:1:0:0:1', undefined, '2001:db8::1:0:0:1'],
    ['2001:db8:0:0:0:1:0:0', undefined, '2001:db8::1:0:0'],
    ['1:0:0:1:0:0:0:0', undefined, '1:0:0:1::'],
    ['::', undefined, '::'],
    ['fe80::1%eth0', undefined, 'fe80::1%eth0'],
    ['fe80::1%eth0%x', undefined, 'fe80::1%x'],
    ['fe80::1%en:0', undefined, 'fe80::1%en:0'],
    [':%x', undefined, '::%x'],
    ['1.2.3.4', undefined, '1.2.3.4'],
  ])('normalizeIp(%s, %j) is %s', (ip, opts, expected) => {
    expect(normalizeIp(ip, opts)).toBe(expected);
  });

  it.each([
    ['1.2.3.4', 4],
    ['::1', 6],
    ['abc', 0],
  ])('ipVersion(%s) is %d', (ip, expected) => {
    expect(ipVersion(ip)).toBe(expected);
  });

  it('parseIp rejects a text that is no IP', () => {
    expect(() => parseIp('abc')).toThrow('Invalid IP address: abc');
  });

  it('parseIp rejects an IPv6 address with an empty zone name', () => {
    expect(() => parseIp('fe80::1%')).toThrow();
  });
});

describe('readConfigs keeps what it reads', () => {
  let dir: string;
  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gateway-rules-build-'));
  });
  afterEach(() => {
    jest.restoreAllMocks();
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('keeps the conditions of a rule with no traffic', async () => {
    const rule = { name: 'Allow Office', action: 'allow', conditions: [{ type: 'device_posture' }] };
    fs.writeFileSync(path.join(dir, 'office.json'), JSON.stringify(rule));

    expect(await readConfigs(dir)).toEqual([rule]);
  });

  it('logs the file a rule with no name came from, and skips it', async () => {
    const error = jest.spyOn(console, 'error').mockImplementation(() => undefined);
    fs.writeFileSync(path.join(dir, 'no-name.json'), JSON.stringify({ action: 'allow' }));

    expect(await readConfigs(dir)).toEqual([]);
    expect(error.mock.calls).toEqual([
      ['Error reading or parsing JSON file no-name.json:', new Error('Missing "name" property: no-name.json')],
    ]);
  });
});

describe('ruleHelpers keep their expressions', () => {
  const host = 'app.drunkcoding.net';
  const hooks = ruleHelpers.pathStartsWith('/hooks/');

  it.each([
    [['office', 'vpn'], undefined, `(not (ip.src in $office or ip.src in $vpn) and http.host eq "${host}")`],
    [['office'], { pathCondition: hooks }, `(http.host eq "${host}" and ${hooks} and not (ip.src in $office))`],
    [[], { pathCondition: hooks }, `(http.host eq "${host}" and starts_with(http.request.uri.path, "/hooks/"))`],
  ])('allowsIpListsRule with lists %j and options %j', (lists, options, expression) => {
    expect(ruleHelpers.allowsIpListsRule(host, lists, options)).toEqual({ expression });
  });

  it.each([
    [['203.0.113.1', '203.0.113.2'], undefined, `(not ip.src in {203.0.113.1 203.0.113.2} and http.host eq "${host}")`],
    [['203.0.113.1'], { pathCondition: hooks }, `(http.host eq "${host}" and ${hooks} and not ip.src in {203.0.113.1})`],
    [[], { pathCondition: hooks }, `(http.host eq "${host}" and ${hooks})`],
  ])('allowsSpecificIPsRule with IPs %j and options %j', (ips, options, expression) => {
    expect(ruleHelpers.allowsSpecificIPsRule(host, ips, options)).toEqual({ expression });
  });

  it('a host-wide rule with no IP list throws', () => {
    expect(() => ruleHelpers.allowsIpListsRule(host, [])).toThrow(
      `allowsIpListsRule("${host}"): no IP list would block every request to the host.`,
    );
    expect(() => ruleHelpers.allowsSpecificIPsRule(host, [])).toThrow(
      `allowsSpecificIPsRule("${host}"): empty IP list would block every request to the host.`,
    );
  });

  it.each([
    ['rateLimitRule', () => ruleHelpers.rateLimitRule({ host, requests: 100, period: 60 }), `(http.host eq "${host}")`, 100, 60, 60],
    ['rateLimitsRule', () => ruleHelpers.rateLimitsRule('/api'), '(http.request.uri.path wildcard "/api*")', 100, 10, 10],
    ['defaultRateLimitsRule', () => ruleHelpers.defaultRateLimitsRule(5), '(http.request.uri.path wildcard "/*")', 50, 10, 10],
  ])('%s keeps its rate limit', (_, rule, expression, requests, period, mitigation) => {
    expect(rule()).toEqual({
      expression,
      ratelimit: {
        characteristics: ['ip.src', 'cf.colo.id'],
        requests_to_origin: false,
        requests_per_period: requests,
        period,
        mitigation_timeout: mitigation,
      },
    });
  });

  it('a rate limit with neither host nor condition throws', () => {
    expect(() => ruleHelpers.rateLimitRule({ requests: 1, period: 10 })).toThrow(
      'rateLimitRule: needs a host or a condition; an empty expression matches nothing.',
    );
  });
});

describe('CfDomainClient keeps its calls', () => {
  const zone = { id: ZONE_ID, name: ZONE_NAME };
  const sdk = (universalEnabled: boolean, zones: unknown[] = [zone]) => ({
    zones: { list: call('zones.list', () => ({ result: zones })) },
    ssl: {
      certificatePacks: { list: pages('ssl.certificatePacks.list', [{ id: 'pack-1' }]) },
      universal: {
        settings: {
          get: call('ssl.universal.settings.get', () => ({ enabled: universalEnabled })),
          edit: call('ssl.universal.settings.edit'),
        },
      },
    },
    clientCertificates: {
      list: pages('clientCertificates.list', [{ id: 'mtls-1' }]),
      create: call('clientCertificates.create', () => ({ id: 'mtls-2' })),
    },
    originCACertificates: {
      list: pages('originCACertificates.list', [{ id: 'origin-1', hostnames: [ZONE_NAME] }]),
      create: call('originCACertificates.create', () => ({ id: 'origin-2' })),
    },
  });

  it('a second getZone() answers from the cache with one zone lookup', async () => {
    useSdk(sdk(true));
    const client = new CfDomainClient(ZONE_NAME);

    expect(await client.getZone()).toEqual(zone);
    expect(await client.getZone()).toEqual(zone);
    expect(sdkCalls).toEqual([['zones.list', { match: 'any', name: ZONE_NAME }]]);
  });

  it('getZone() throws when no zone has the domain name', async () => {
    useSdk(sdk(true, []));
    await expect(new CfDomainClient(ZONE_NAME).getZone()).rejects.toThrow(`No zone found for domain ${ZONE_NAME}`);
  });

  it('lists and creates certificates in the zone', async () => {
    useSdk(sdk(false));
    const client = new CfDomainClient(ZONE_NAME);

    expect(await client.getUniversalCerts()).toEqual([{ id: 'pack-1' }]);
    await client.ensureUniversalCertEnabled();
    expect(await client.getMtlsClientCerts()).toEqual([{ id: 'mtls-1' }]);
    expect(await client.createMtlsClientCert('mtls-csr')).toEqual({ id: 'mtls-2' });
    expect(await client.getOriginCerts()).toEqual([{ id: 'origin-1', hostnames: [ZONE_NAME] }]);
    expect(await client.createOriginCerts('origin-csr')).toEqual({ id: 'origin-2' });

    expect(sdkCalls).toEqual([
      ['zones.list', { match: 'any', name: ZONE_NAME }],
      ['ssl.certificatePacks.list', { zone_id: ZONE_ID }],
      ['ssl.universal.settings.get', { zone_id: ZONE_ID }],
      ['ssl.universal.settings.edit', { zone_id: ZONE_ID, enabled: true }],
      ['clientCertificates.list', { zone_id: ZONE_ID }],
      ['clientCertificates.create', { zone_id: ZONE_ID, validity_days: 3650, csr: 'mtls-csr' }],
      ['originCACertificates.list', { zone_id: ZONE_ID }],
      [
        'originCACertificates.create',
        {
          request_type: 'origin-rsa',
          requested_validity: 1095,
          csr: 'origin-csr',
          hostnames: [`*.${ZONE_NAME}`, ZONE_NAME, `www.${ZONE_NAME}`],
        },
      ],
    ]);
  });

  it('leaves universal certificates alone when they are already on', async () => {
    useSdk(sdk(true));
    const client = new CfDomainClient(ZONE_NAME);
    await client.getZone();
    await client.ensureUniversalCertEnabled();

    expect(sdkCalls.map(([name]) => name)).toEqual(['zones.list', 'ssl.universal.settings.get']);
  });
});

describe('the tunnel route configuration keeps its ingress rules', () => {
  const CONFIG_TYPE = 'cloudflare:index/zeroTrustTunnelCloudflaredConfig:ZeroTrustTunnelCloudflaredConfig';
  const deployRoutes = (hosts: zeroTrust.PublicHostNameArgs[]) =>
    deploy((opts) => new zeroTrust.ZeroTunnelRouteConfig('drunk-routes', { tunnelId: 'drunk-tunnel', hosts }, opts));

  it('uses the default port of each protocol unless a port is given', async () => {
    const d = await deployRoutes([
      { fqdn: 'web.drunkcoding.net', protocol: 'http', ipAddress: '10.0.0.4' },
      { fqdn: 'ssh.drunkcoding.net', protocol: 'tcp', ipAddress: '10.0.0.5' },
      { fqdn: 'dns.drunkcoding.net', protocol: 'udp', ipAddress: '10.0.0.6/32' },
      {
        fqdn: 'hooks.drunkcoding.net',
        protocol: 'https',
        ipAddress: '10.0.0.7',
        port: 8443,
        path: '/hooks',
        passThroughHostHeader: true,
        ignoreSslValidation: true,
      },
    ]);

    expect(d.failures).toEqual([]);
    expect(d.resources.filter((r) => r.type === DYNAMIC_TYPE).map((r) => r.name)).toEqual(
      ['web', 'ssh', 'dns', 'hooks'].map((h) => `drunk:cloudflare:DnsRecords:drunk-routes-dns-${h}.drunkcoding.net`),
    );
    expect(d.resources.filter((r) => r.type === CONFIG_TYPE).map((r) => r.inputs.config.ingresses)).toEqual([
      [
        { hostname: 'web.drunkcoding.net', service: 'http://10.0.0.4:80', originRequest: { noTlsVerify: false } },
        { hostname: 'ssh.drunkcoding.net', service: 'tcp://10.0.0.5:22', originRequest: { noTlsVerify: false } },
        { hostname: 'dns.drunkcoding.net', service: 'udp://10.0.0.6:53', originRequest: { noTlsVerify: false } },
        {
          hostname: 'hooks.drunkcoding.net',
          service: 'https://10.0.0.7:8443',
          path: '/hooks',
          originRequest: { originServerName: 'hooks.drunkcoding.net', noTlsVerify: true },
        },
        { service: 'http_status:404' },
      ],
    ]);
  });

  it('creates no DNS record and no tunnel configuration for no hosts', async () => {
    const d = await deployRoutes([]);

    expect(d.failures).toEqual([]);
    expect(d.resources.map((r) => r.type)).toEqual(['drunk:cloudflare:ZeroTunnelRouteConfig']);
  });
});

describe('the Turnstile widget keeps its create, update and delete calls', () => {
  it('creates, updates and deletes the widget by its site key', async () => {
    useSdk({
      turnstile: {
        widgets: {
          create: call('create', () => ({ name: 'drunk-widget', sitekey: 'site-1', secret: 'secret-1' })),
          update: call('update', () => ({ sitekey: 'site-2', secret: 'secret-2' })),
          delete: call('delete'),
        },
      },
    });
    const widget = (mode: string) =>
      deploy((opts) => new TurnstileResource('drunk', { name: 'drunk-widget', config: { domains: [ZONE_NAME], mode } as any }, opts));

    const created = await widget('managed');
    const updated = await widget('invisible');
    const destroyed = await destroy();

    expect([created.failures, updated.failures, destroyed.errors]).toEqual([[], [], []]);
    expect(created.resources.map((r) => [r.id, r.outputs])).toEqual([
      ['drunk-widget', { accountId: ACCOUNT_ID, siteKey: 'site-1', secret: 'secret-1' }],
    ]);
    expect(sdkCalls).toEqual([
      ['create', { domains: [ZONE_NAME], mode: 'managed', account_id: ACCOUNT_ID, name: 'drunk-widget' }],
      ['update', 'site-1', { domains: [ZONE_NAME], mode: 'invisible', account_id: ACCOUNT_ID, name: 'drunk-widget' }],
      ['delete', 'site-2', { account_id: ACCOUNT_ID }],
    ]);
  });
});

describe('the firewall ruleset keeps its create, update and delete calls', () => {
  const phase = 'http_request_firewall_custom';
  const rule = (ip: string) => [{ action: 'block' as const, expression: `(ip.src eq ${ip})` }];
  const ruleset = (ip: string) =>
    deploy((opts) => new FirewallRulesetResource('drunk', { phase, zoneId: ZONE_ID, description: 'WAF', rules: rule(ip) }, opts));

  it('creates the phase ruleset once, then replaces its rules; delete empties it', async () => {
    let existing: { id: string; description: string } | undefined;
    useSdk({
      rulesets: {
        phases: {
          get: call('phases.get', () => existing ?? Promise.reject(new Error('404'))),
          update: call('phases.update'),
        },
        create: call('create', () => (existing = { id: 'rs-1', description: 'WAF' })),
      },
    });

    const created = await ruleset('203.0.113.1');
    const updated = await ruleset('203.0.113.2');
    const destroyed = await destroy();

    expect([created.failures, updated.failures, destroyed.errors]).toEqual([[], [], []]);
    const update = (rules: unknown) => ['phases.update', phase, { description: 'WAF', rules, zone_id: ZONE_ID }];
    const get = ['phases.get', phase, { zone_id: ZONE_ID }];
    expect(sdkCalls).toEqual([
      get,
      ['create', { zone_id: ZONE_ID, description: 'WAF', kind: 'zone', phase, name: 'default', rules: [] }],
      update(rule('203.0.113.1')),
      get,
      update(rule('203.0.113.2')),
      get,
      update([]),
    ]);
  });
});

describe('the gateway certificate activation keeps its calls', () => {
  const activation = () =>
    deploy(
      (opts) =>
        new zeroTrust.ZeroTrustGatewayCertificateActivationResource(
          'drunk-gw',
          { accountId: ACCOUNT_ID, certificateId: 'cert-1' },
          opts,
        ),
    );

  it('activates a certificate that is not available yet, and does nothing when nothing changed', async () => {
    useSdk({
      zeroTrust: {
        gateway: {
          certificates: {
            get: call('get', () => ({ binding_status: 'inactive' })),
            activate: call('activate', () => ({ binding_status: 'pending_deployment' })),
          },
        },
      },
    });

    const first = await activation();
    const second = await activation();

    expect([first.failures, second.failures]).toEqual([[], []]);
    expect(first.resources.filter((r) => r.type === DYNAMIC_TYPE).map((r) => [r.id, r.outputs.status])).toEqual([
      ['drunk-gw', 'pending_deployment'],
    ]);
    expect(sdkCalls).toEqual([
      ['get', 'cert-1', { account_id: ACCOUNT_ID }],
      ['activate', 'cert-1', { account_id: ACCOUNT_ID }],
    ]);
  });
});

describe('the gateway policies import keeps its calls', () => {
  const rule = { name: 'Block Games', action: 'block', filters: ['dns', 'http'], traffic: 'any(dns.content_category[*] in {32})' };
  const policies = (gatewayRules: unknown[]) =>
    deploy(
      (opts) =>
        new zeroTrust.ZeroTrustPoliciesImportResource(
          'drunk-policies',
          { accountId: ACCOUNT_ID, namePrefix: '[pulumi]', gatewayRules: gatewayRules as any },
          opts,
        ),
    );
  const rulesSdk = () =>
    useSdk({
      zeroTrust: {
        gateway: {
          rules: {
            list: call('list', () => ({ result: [{ id: 'r-old', name: 'DNS Block Games', filters: ['dns'] }] })),
            update: call('update', () => ({ id: 'r-old' })),
            create: call('create', () => ({ id: 'r-new' })),
            delete: call('delete'),
          },
        },
      },
    });

  it('renames the rule that exists, creates the one that does not, and deletes both on destroy', async () => {
    rulesSdk();

    const d = await policies([rule]);
    const destroyed = await destroy();

    expect([d.failures, destroyed.errors]).toEqual([[], []]);
    expect(d.resources.map((r) => r.outputs.recordIds)).toEqual([['r-old', 'r-new']]);
    expect(sdkCalls).toEqual([
      ['list', { account_id: ACCOUNT_ID }],
      ['update', 'r-old', { ...rule, name: '[pulumi] DNS Block Games', precedence: 5000000, filters: ['dns'], account_id: ACCOUNT_ID }],
      ['create', { ...rule, name: '[pulumi] HTTP Block Games', precedence: 5000001, filters: ['http'], account_id: ACCOUNT_ID }],
      ['delete', 'r-old', { account_id: ACCOUNT_ID }],
      ['delete', 'r-new', { account_id: ACCOUNT_ID }],
    ]);
  });

  it('makes no call for no rules', async () => {
    rulesSdk();

    const d = await policies([]);

    expect(d.failures).toEqual([]);
    expect(d.resources.map((r) => r.outputs.recordIds)).toEqual([[]]);
    expect(sdkCalls).toEqual([]);
  });
});
