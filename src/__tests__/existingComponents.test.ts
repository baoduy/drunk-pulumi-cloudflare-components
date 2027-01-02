// @existing — Feature: Combined Cloudflare setup with a read-only monitoring token (DRK-3021 §5)
import {
  VAULT,
  ZERO_TRUST_COMPONENT_TYPE,
  ZONE_COMPONENT_TYPE,
  deploy,
  dnsRecordsCreated,
  resetCloud,
  vaultSecretsOf,
} from './harness';
import { CloudflareZeroTrustAccount, CloudflareZone } from '../index';

beforeEach(resetCloud);

describe('@existing Scenario: Today\'s components keep working unchanged', () => {
  // Given a project creates today's zone component and Zero Trust component directly
  // When the platform owner deploys it after upgrading the package
  // Then both components create the same resources as before
  it('the zone component creates the same resources as before', async () => {
    const d = await deploy(
      (opts) =>
        new CloudflareZone(
          'drunk-prod',
          {
            dns: { records: [{ type: 'A', name: 'api', content: '203.0.113.10' }] },
            ipLists: [{ name: 'office_ips', items: [{ ip: '203.0.113.10' }] }],
          },
          opts,
        ),
    );

    expect(d.error).toBeUndefined();
    expect(d.failures).toEqual([]);
    expect(d.resources.map((r) => `${r.type}::${r.name}`).sort()).toEqual([
      'cloudflare:index/list:List::drunk-prod-list-office_ips',
      `${ZONE_COMPONENT_TYPE}::drunk-prod`,
      'pulumi-nodejs:dynamic:Resource::drunk:cloudflare:DnsRecords:drunk-prod-dns',
    ]);
    expect(dnsRecordsCreated(d)).toEqual([{ zone: 'drunkcoding.net', name: 'api' }]);
  });

  it('the Zero Trust component creates the same resources as before', async () => {
    const d = await deploy(
      (opts) =>
        new CloudflareZeroTrustAccount(
          'drunk-prod',
          {
            organization: { name: 'drunk' },
            tunnels: [{ name: 'app' }],
            vaultInfo: VAULT,
          },
          opts,
        ),
    );

    expect(d.error).toBeUndefined();
    expect(d.failures).toEqual([]);
    expect(d.resources.map((r) => `${r.type}::${r.name}`).sort()).toEqual([
      'cloudflare:index/zeroTrustDeviceDefaultProfile:ZeroTrustDeviceDefaultProfile::drunk-prod-devices-default-profile',
      'cloudflare:index/zeroTrustGatewayCertificate:ZeroTrustGatewayCertificate::drunk-prod-gateway-cert',
      'cloudflare:index/zeroTrustGatewayLogging:ZeroTrustGatewayLogging::drunk-prod-gateway-logging',
      'cloudflare:index/zeroTrustGatewaySettings:ZeroTrustGatewaySettings::drunk-prod-gateway-settings',
      'cloudflare:index/zeroTrustOrganization:ZeroTrustOrganization::drunk-prod-org',
      'cloudflare:index/zeroTrustTunnelCloudflared:ZeroTrustTunnelCloudflared::drunk-prod-app-tunnel',
      'cloudflare:index/zeroTrustTunnelCloudflaredVirtualNetwork:ZeroTrustTunnelCloudflaredVirtualNetwork::drunk-prod-default-network',
      'drunk:azure:RandomPassword::drunk-prod-app-tunnel-secret',
      'drunk:azure:VaultSecret::drunk-prod-app-token',
      `${ZERO_TRUST_COMPONENT_TYPE}::drunk-prod`,
      'pulumi-nodejs:dynamic:Resource::csp:VaultSecrets:drunk-prod-app-token',
      'pulumi-nodejs:dynamic:Resource::drunk:cloudflare:ZeroTrustConnectivitySettings:drunk-prod-connectivity-settings',
      'pulumi-nodejs:dynamic:Resource::drunk:cloudflare:ZeroTrustDeviceSettings:drunk-prod-devices-settings',
      'pulumi-nodejs:dynamic:Resource::drunk:cloudflare:ZeroTrustGatewayCertificateActivation:drunk-prod-gateway-cert-activation',
      'random:index/randomPassword:RandomPassword::drunk-prod-app-tunnel-secret',
    ]);
    expect(vaultSecretsOf(d)).toEqual([{ vaultName: 'kv-drunk-prod', name: 'drunk-prod-app-token', value: 'cf-tunnel-token-value' }]);
  });
});
