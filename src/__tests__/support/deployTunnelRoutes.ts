/**
 * Child-process runner for the tunnel zone-guard scenarios (DRK-3126 D11/D12): a host outside the zone must fail
 * the deployment, and a failed deployment is an unhandled rejection only a separate process can observe.
 * Usage: node --import tsx deployTunnelRoutes.ts '<TunnelPlan JSON>'
 * Deploys a standalone route config "web" on tunnel "tunnel-0001" (`hosts`), or the account "drunk-prod" (`account`).
 * Prints `RESULT:{"errors":[...],"dnsWrites":["POST /zones/..."],"configs":[...],"records":[...]}`.
 */
import { ZONE_ID, deploy, dnsRecordsIn, ofType } from '../harness';
import { CloudflareZeroTrustAccount, CloudflareZeroTrustAccountArgs, zeroTrust } from '../../index';

export interface TunnelPlan {
  hosts?: zeroTrust.PublicHostNameArgs[];
  account?: CloudflareZeroTrustAccountArgs;
}

export interface TunnelResult {
  errors: string[];
  /** REST calls to the zone's DNS records. */
  dnsWrites: string[];
  /** Names of the tunnel ingress configs registered. */
  configs: string[];
  /** The DNS records the zone holds after the deployment. */
  records: unknown[];
}

const unhandled: string[] = [];
process.on('unhandledRejection', (e) => unhandled.push(e instanceof Error ? e.message : String(e)));

const plan: TunnelPlan = JSON.parse(process.argv[2]);

void (async () => {
  const d = await deploy((opts) =>
    plan.account
      ? new CloudflareZeroTrustAccount('drunk-prod', plan.account, opts)
      : new zeroTrust.ZeroTunnelRouteConfig('web', { hosts: plan.hosts ?? [], tunnelId: 'tunnel-0001' }, opts),
  );
  // Let Pulumi's own registration chains reject before reporting.
  await new Promise((r) => setTimeout(r, 200));
  const result: TunnelResult = {
    errors: [...new Set([...d.failures, ...unhandled])],
    dnsWrites: d.apiCalls
      .filter((c) => /\/dns_records/.test(c.url))
      .map((c) => `${c.method} ${new URL(c.url).pathname.replace(/^\/client\/v4/, '')}`),
    configs: ofType(d, 'cloudflare:index/zeroTrustTunnelCloudflaredConfig:ZeroTrustTunnelCloudflaredConfig').map(
      (r) => r.name,
    ),
    records: dnsRecordsIn(ZONE_ID),
  };
  process.stdout.write(`\nRESULT:${JSON.stringify(result)}\n`);
})();
