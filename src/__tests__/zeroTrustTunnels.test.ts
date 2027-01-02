// @new — DRK-3075 items 1–4: Zero Trust account gateway settings, tunnel vault name and tunnel routing (DRK-3126 §6a)
import * as pulumi from '@pulumi/pulumi';
import {
  VAULT,
  ZERO_TRUST_COMPONENT_TYPE,
  ZONE_ID,
  deploy,
  dnsRecordsCreated,
  dnsRecordsIn,
  ofType,
  optionsOf,
  resetCloud,
  runInOwnProcess,
  vaultSecretsOf,
  Deployment,
} from './harness';
import { CloudflareZeroTrustAccount, CloudflareZeroTrustAccountArgs, zeroTrust } from '../index';
import type { TunnelPlan, TunnelResult } from './support/deployTunnelRoutes';

beforeEach(resetCloud);

const CONFIG = 'cloudflare:index/zeroTrustTunnelCloudflaredConfig:ZeroTrustTunnelCloudflaredConfig';
const DNS = 'pulumi-nodejs:dynamic:Resource';
const APP = 'drunk:cloudflare:ZeroTrustApplication';
const ROUTES = 'drunk:cloudflare:ZeroTunnelRouteConfig';
const CATCH_ALL = { service: 'http_status:404' };
const outsideZone = (fqdn: string) =>
  `Tunnel hostname ${fqdn} is outside the Cloudflare zone drunkcoding.net (CLOUDFLARE_ZONE_ID)`;

const host = (fqdn: string, port = 8080) => ({ fqdn, protocol: 'http' as const, ipAddress: '10.0.0.5', port });
/** The ingress entry Cloudflare receives for `host(fqdn, port)`. */
const ingress = (fqdn: string, port = 8080) => ({
  hostname: fqdn,
  service: `http://10.0.0.5:${port}`,
  originRequest: { noTlsVerify: false },
});

const account = (args: CloudflareZeroTrustAccountArgs, name = 'drunk-prod') =>
  deploy((opts) => new CloudflareZeroTrustAccount(name, args, opts));
const routes = (...fqdns: string[]) =>
  deploy(
    (opts) => new zeroTrust.ZeroTunnelRouteConfig('web', { hosts: fqdns.map((f) => host(f)), tunnelId: 'tunnel-0001' }, opts),
  );

/** `name → ingresses` of every tunnel ingress config written in a deployment. */
const ingressByConfig = (d: Deployment<unknown>) =>
  Object.fromEntries(ofType(d, CONFIG).map((r) => [r.name, r.inputs.config.ingresses]));
/** A deployment expected to fail runs in its own process: Pulumi reports the failure as unhandled rejections. */
const inOwnProcess = (plan: TunnelPlan) => runInOwnProcess<TunnelResult>('deployTunnelRoutes.ts', JSON.stringify(plan));

const WEB_CONFIG = 'drunk-prod-web-private-app-public-routes-public-routes';
const API_CONFIG = 'drunk-prod-api-private-app-public-routes-public-routes';
const webAndApi = {
  name: 'app',
  applications: [
    { name: 'Web', publicHostNames: [host('web.drunkcoding.net')] },
    { name: 'Api', anonymousHostNames: [host('api.drunkcoding.net', 9090)] },
  ],
};

describe('@new Item 1: gatewaySettings overrides reach Cloudflare', () => {
  const settingsSent = (d: Deployment<unknown>) =>
    ofType(d, 'cloudflare:index/zeroTrustGatewaySettings:ZeroTrustGatewaySettings')[0].inputs.settings;
  const certId = (d: Deployment<unknown>) =>
    ofType(d, 'cloudflare:index/zeroTrustGatewayCertificate:ZeroTrustGatewayCertificate')[0].id;
  const defaults = (cert: string) => ({
    activityLog: { enabled: true },
    certificate: { id: cert },
    antivirus: {
      enabledDownloadPhase: true,
      enabledUploadPhase: true,
      failClosed: false,
      notificationSettings: { enabled: true },
    },
    bodyScanning: { inspectionMode: 'shallow' },
    inspection: { mode: 'dynamic' },
    protocolDetection: { enabled: true },
  });

  it('D1: without gatewaySettings the defaults are sent, with the gateway certificate', async () => {
    const d = await account({});
    expect(d.failures).toEqual([]);
    expect(settingsSent(d)).toEqual(defaults(certId(d)));
  });

  it('D2: a key the user sets replaces its default and the other defaults stay', async () => {
    const d = await account({ gatewaySettings: { settings: { activityLog: { enabled: false } } } });
    expect(d.failures).toEqual([]);
    expect(settingsSent(d)).toEqual({ ...defaults(certId(d)), activityLog: { enabled: false } });
    expect(settingsSent(d)).not.toHaveProperty('settings');
  });

  it('D3: an empty settings object sends the defaults', async () => {
    const d = await account({ gatewaySettings: { settings: {} } });
    expect(d.failures).toEqual([]);
    expect(settingsSent(d)).toEqual(defaults(certId(d)));
  });

  it('D4: settings given as an Output are resolved and merged', async () => {
    const d = await account({ gatewaySettings: { settings: pulumi.output({ activityLog: { enabled: false } }) } });
    expect(d.failures).toEqual([]);
    expect(settingsSent(d)).toEqual({ ...defaults(certId(d)), activityLog: { enabled: false } });
  });

  it('Q3: a nested key replaces its whole top-level default', async () => {
    const d = await account({ gatewaySettings: { settings: { antivirus: { failClosed: true } } } });
    expect(d.failures).toEqual([]);
    expect(settingsSent(d)).toEqual({ ...defaults(certId(d)), antivirus: { failClosed: true } });
  });
});

describe('@new Item 2: tunnels[].vaultSecretName is the stored Key Vault name', () => {
  it('D5: with vaultInfo the output is the name the secret is stored under', async () => {
    const d = await account({ tunnels: [{ name: 'app' }], vaultInfo: VAULT });
    expect(d.failures).toEqual([]);
    expect(d.result!.tunnels!.app.vaultSecretName).toBe('drunk-prod-app-token');
    expect(vaultSecretsOf(d).map((s) => s.name)).toEqual(['drunk-prod-app-token']);
  });

  it('D6: a name Key Vault normalises (case, "_", stack name) is output normalised', async () => {
    const d = await account({ tunnels: [{ name: 'App' }], vaultInfo: VAULT }, 'Drunk_Prod-unittest');
    expect(d.failures).toEqual([]);
    expect(d.result!.tunnels!.App.vaultSecretName).toBe('drunk-prod-app-token');
    expect(vaultSecretsOf(d).map((s) => s.name)).toEqual(['drunk-prod-app-token']);
  });

  it('D7: without vaultInfo there is no vaultSecretName and no secret', async () => {
    const d = await account({ tunnels: [{ name: 'app' }] });
    expect(d.failures).toEqual([]);
    expect(d.result!.tunnels!.app).not.toHaveProperty('vaultSecretName');
    expect(d.result!.tunnels!.app).toHaveProperty('id');
    expect(vaultSecretsOf(d)).toEqual([]);
    expect(ofType(d, 'drunk:azure:VaultSecret')).toEqual([]);
  });
});

describe('@new Item 4: the CNAME is the full hostname in the CLOUDFLARE_ZONE_ID zone', () => {
  it('D8: app.<zone> is sent as the full name, the same record as before', async () => {
    const d = await routes('app.drunkcoding.net');
    expect(d.failures).toEqual([]);
    expect(dnsRecordsCreated(d)).toEqual([{ zone: 'drunkcoding.net', name: 'app.drunkcoding.net' }]);
    expect(dnsRecordsIn(ZONE_ID).map((r) => r.name)).toEqual(['app.drunkcoding.net']);
  });

  it('D9: app.dev.<zone> keeps every label', async () => {
    const d = await routes('app.dev.drunkcoding.net');
    expect(d.failures).toEqual([]);
    expect(dnsRecordsCreated(d)).toEqual([{ zone: 'drunkcoding.net', name: 'app.dev.drunkcoding.net' }]);
    expect(dnsRecordsIn(ZONE_ID).map((r) => r.name)).toEqual(['app.dev.drunkcoding.net']);
  });

  it('D10: the zone apex is allowed', async () => {
    const d = await routes('drunkcoding.net');
    expect(d.failures).toEqual([]);
    expect(dnsRecordsIn(ZONE_ID).map((r) => r.name)).toEqual(['drunkcoding.net']);
    expect(Object.keys(ingressByConfig(d))).toEqual(['web-public-routes']);
  });

  it('D11: a host in another zone fails the deploy and writes no DNS record and no ingress', () => {
    const r = inOwnProcess({ hosts: [host('ok.drunkcoding.net'), host('app.other.com')] });
    expect(r.errors).toEqual([outsideZone('app.other.com')]);
    expect(r.dnsWrites).toEqual([]);
    expect(r.configs).toEqual([]);
    expect(r.records).toEqual([]);
  });

  it('D11: on an account tunnel, one app with an outside host stops every app of the tunnel', () => {
    const r = inOwnProcess({
      account: {
        tunnels: [
          {
            name: 'app',
            applications: [
              { name: 'Web', publicHostNames: [host('web.drunkcoding.net')] },
              { name: 'Api', anonymousHostNames: [host('api.other.com')] },
            ],
          },
        ],
      },
    });
    expect(r.errors).toEqual([outsideZone('api.other.com')]);
    expect(r.dnsWrites).toEqual([]);
    expect(r.configs).toEqual([]);
  });

  it('D12: a name that only ends with the zone text is outside the zone', () => {
    const r = inOwnProcess({ hosts: [host('evildrunkcoding.net')] });
    expect(r.errors).toEqual([outsideZone('evildrunkcoding.net')]);
    expect(r.dnsWrites).toEqual([]);
    expect(r.configs).toEqual([]);
  });

  it('D12: the zone match ignores case, and the CNAME name is lower case', async () => {
    const d = await routes('App.DrunkCoding.NET');
    expect(d.failures).toEqual([]);
    expect(dnsRecordsCreated(d)).toEqual([{ zone: 'drunkcoding.net', name: 'app.drunkcoding.net' }]);
  });

  it('D12: a trailing dot is ignored', async () => {
    const d = await routes('app.drunkcoding.net.');
    expect(d.failures).toEqual([]);
    expect(dnsRecordsCreated(d)).toEqual([{ zone: 'drunkcoding.net', name: 'app.drunkcoding.net' }]);
  });
});

describe('@new Item 3: apps on one account tunnel write one merged ingress document', () => {
  it('D13: two apps keep their own configs, each holding both apps\' hosts, and their own DNS records', async () => {
    const d = await account({ tunnels: [webAndApi] });
    expect(d.failures).toEqual([]);
    const merged = [ingress('web.drunkcoding.net'), ingress('api.drunkcoding.net', 9090), CATCH_ALL];
    expect(ingressByConfig(d)).toEqual({ [WEB_CONFIG]: merged, [API_CONFIG]: merged });
    expect(optionsOf(CONFIG, WEB_CONFIG)?.retainOnDelete).toBe(true);
    expect(optionsOf(CONFIG, API_CONFIG)?.retainOnDelete).toBe(true);
    expect(dnsRecordsIn(ZONE_ID).map((r) => r.name).sort()).toEqual(['api.drunkcoding.net', 'web.drunkcoding.net']);
  });

  it('D14: when the first app has only private hosts, the second app writes the ingress', async () => {
    const d = await account({
      tunnels: [
        {
          name: 'app',
          applications: [
            { name: 'Vpn', privateHostNames: [{ fqdn: 'vpn.internal', port: 22 }] },
            { name: 'Web', publicHostNames: [host('web.drunkcoding.net')] },
          ],
        },
      ],
    });
    expect(d.failures).toEqual([]);
    expect(ingressByConfig(d)).toEqual({ [WEB_CONFIG]: [ingress('web.drunkcoding.net'), CATCH_ALL] });
  });

  it('D15: each tunnel\'s configs hold that tunnel\'s hosts only', async () => {
    const d = await account({
      tunnels: [
        webAndApi,
        {
          name: 'ops',
          applications: [
            { name: 'Grafana', publicHostNames: [host('grafana.drunkcoding.net', 3000)] },
            { name: 'Status', anonymousHostNames: [host('status.drunkcoding.net', 3001)] },
          ],
        },
      ],
    });
    expect(d.failures).toEqual([]);
    const app = [ingress('web.drunkcoding.net'), ingress('api.drunkcoding.net', 9090), CATCH_ALL];
    const ops = [ingress('grafana.drunkcoding.net', 3000), ingress('status.drunkcoding.net', 3001), CATCH_ALL];
    expect(ingressByConfig(d)).toEqual({
      [WEB_CONFIG]: app,
      [API_CONFIG]: app,
      'drunk-prod-grafana-private-app-public-routes-public-routes': ops,
      'drunk-prod-status-private-app-public-routes-public-routes': ops,
    });
  });

  it('D16: two standalone apps on one tunnel keep one config each, as today', async () => {
    const d = await deploy((opts) => [
      new zeroTrust.ZeroTrustApplication(
        'web',
        { name: 'Web', publicHostNames: [host('web.drunkcoding.net')], tunnelId: 'tunnel-0001' },
        opts,
      ),
      new zeroTrust.ZeroTrustApplication(
        'api',
        { name: 'Api', anonymousHostNames: [host('api.drunkcoding.net', 9090)], tunnelId: 'tunnel-0001' },
        opts,
      ),
    ]);
    expect(d.failures).toEqual([]);
    expect(ingressByConfig(d)).toEqual({
      'web-public-routes-public-routes': [ingress('web.drunkcoding.net'), CATCH_ALL],
      'api-public-routes-public-routes': [ingress('api.drunkcoding.net', 9090), CATCH_ALL],
    });
  });

  it('D20: a standalone route config keeps today\'s options (no retainOnDelete)', async () => {
    const d = await routes('app.drunkcoding.net');
    expect(d.failures).toEqual([]);
    expect(optionsOf(CONFIG, 'web-public-routes')).toBeDefined();
    expect(optionsOf(CONFIG, 'web-public-routes')?.retainOnDelete).toBeUndefined();
  });
});

describe('@new Upgrade: an existing stack keeps every route config, DNS record and ingress config', () => {
  const tree = (d: Deployment<unknown>) => d.resources.map((r) => `${r.type}::${r.name} <- ${r.parent}`).sort();

  it('D17: a one-app tunnel declares the same resource types, names and parents as dev @ 7ab98d7', async () => {
    const d = await account({
      tunnels: [{ name: 'app', applications: [{ name: 'Web', publicHostNames: [host('web.drunkcoding.net')] }] }],
    });
    expect(d.failures).toEqual([]);
    const acct = `${ZERO_TRUST_COMPONENT_TYPE}::drunk-prod`;
    const app = `${APP}::drunk-prod-web-private-app`;
    const routeConfig = `${ROUTES}::drunk-prod-web-private-app-public-routes`;
    expect(tree(d)).toEqual(
      [
        `${ZERO_TRUST_COMPONENT_TYPE}::drunk-prod <- undefined`,
        `cloudflare:index/zeroTrustDeviceDefaultProfile:ZeroTrustDeviceDefaultProfile::drunk-prod-devices-default-profile <- ${acct}`,
        `cloudflare:index/zeroTrustGatewayCertificate:ZeroTrustGatewayCertificate::drunk-prod-gateway-cert <- ${acct}`,
        `cloudflare:index/zeroTrustGatewayLogging:ZeroTrustGatewayLogging::drunk-prod-gateway-logging <- ${acct}`,
        `cloudflare:index/zeroTrustGatewaySettings:ZeroTrustGatewaySettings::drunk-prod-gateway-settings <- ${acct}`,
        `cloudflare:index/zeroTrustTunnelCloudflared:ZeroTrustTunnelCloudflared::drunk-prod-app-tunnel <- ${acct}`,
        `cloudflare:index/zeroTrustTunnelCloudflaredVirtualNetwork:ZeroTrustTunnelCloudflaredVirtualNetwork::drunk-prod-default-network <- ${acct}`,
        `drunk:azure:RandomPassword::drunk-prod-app-tunnel-secret <- ${acct}`,
        `random:index/randomPassword:RandomPassword::drunk-prod-app-tunnel-secret <- drunk:azure:RandomPassword::drunk-prod-app-tunnel-secret`,
        `pulumi-nodejs:dynamic:Resource::drunk:cloudflare:ZeroTrustConnectivitySettings:drunk-prod-connectivity-settings <- ${acct}`,
        `pulumi-nodejs:dynamic:Resource::drunk:cloudflare:ZeroTrustDeviceSettings:drunk-prod-devices-settings <- ${acct}`,
        `pulumi-nodejs:dynamic:Resource::drunk:cloudflare:ZeroTrustGatewayCertificateActivation:drunk-prod-gateway-cert-activation <- ${acct}`,
        `${app} <- ${acct}`,
        `cloudflare:index/zeroTrustAccessApplication:ZeroTrustAccessApplication::drunk-prod-web-private-app <- ${app}`,
        `${routeConfig} <- ${app}`,
        `${DNS}::drunk:cloudflare:DnsRecords:drunk-prod-web-private-app-public-routes-dns-web.drunkcoding.net <- ${routeConfig}`,
        `${CONFIG}::${WEB_CONFIG} <- ${routeConfig}`,
      ].sort(),
    );
  });

  it('D18: a two-app tunnel keeps both apps\' ingress config names and every DNS resource name', async () => {
    const d = await account({ tunnels: [webAndApi] });
    expect(d.failures).toEqual([]);
    expect(ofType(d, CONFIG).map((r) => r.name).sort()).toEqual([API_CONFIG, WEB_CONFIG]);
    expect(
      ofType(d, DNS)
        .map((r) => r.name)
        .filter((n) => n.startsWith('drunk:cloudflare:DnsRecords:'))
        .sort(),
    ).toEqual([
      'drunk:cloudflare:DnsRecords:drunk-prod-api-private-app-public-routes-dns-api.drunkcoding.net',
      'drunk:cloudflare:DnsRecords:drunk-prod-web-private-app-public-routes-dns-web.drunkcoding.net',
    ]);
  });

  it('D19: removing the second app rewrites app 1\'s config and retains app 2\'s, with no tunnel-config delete', async () => {
    const first = await account({ tunnels: [webAndApi] });
    expect(first.failures).toEqual([]);
    expect(Object.keys(ingressByConfig(first)).sort()).toEqual([API_CONFIG, WEB_CONFIG]);

    const d = await account({ tunnels: [{ name: 'app', applications: [webAndApi.applications[0]] }] });
    expect(d.failures).toEqual([]);
    expect(ingressByConfig(d)).toEqual({ [WEB_CONFIG]: [ingress('web.drunkcoding.net'), CATCH_ALL] });
    expect(d.retained).toEqual([`${CONFIG}::${API_CONFIG}`]);
    expect(d.deleted.filter((k) => k.startsWith(`${CONFIG}::`))).toEqual([]);
  });
});
