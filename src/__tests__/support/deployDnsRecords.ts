/**
 * Child-process runner for the DnsRecords failure scenarios (DRK-3073 item 3): a failed REST call must fail the
 * deployment, and a failed deployment is an unhandled rejection only a separate process can observe.
 * Usage: node --import tsx deployDnsRecords.ts '<DnsPlan JSON>'
 * Deploys the resource "app" on the environment's zone once per step, in order.
 * Prints `RESULT:{"steps":[{"errors":[...],"calls":["GET /zones/..."]}],"records":[...]}`.
 */
import { FakeDnsRecord, ZONE_ID, deploy, dnsRecordsIn, failApi, seedDnsRecords } from '../harness';
import { domain } from '../../index';

export interface DnsPlan {
  seed?: FakeDnsRecord[];
  /** `fail`: REST calls that fail from this step on (method, URL regex source, message). */
  steps: Array<{ records: domain.DnsRecordInput[]; fail?: Array<{ method: string; url: string; message: string }> }>;
}

const unhandled: string[] = [];
process.on('unhandledRejection', (e) => unhandled.push(e instanceof Error ? e.message : String(e)));

const plan: DnsPlan = JSON.parse(process.argv[2]);
seedDnsRecords(ZONE_ID, plan.seed ?? []);

void (async () => {
  const steps = [];
  for (const step of plan.steps) {
    for (const f of step.fail ?? []) failApi(f.method, new RegExp(f.url), f.message);
    const d = await deploy((opts) => new domain.DnsRecordsResource('app', { zoneId: ZONE_ID, records: step.records }, opts));
    // Let Pulumi's own registration chains reject before reporting.
    await new Promise((r) => setTimeout(r, 200));
    steps.push({
      errors: [...new Set([...d.failures, ...unhandled.splice(0)])],
      calls: d.apiCalls.map((c) => `${c.method} ${new URL(c.url).pathname.replace(/^\/client\/v4/, '')}`),
    });
  }
  process.stdout.write(`\nRESULT:${JSON.stringify({ steps, records: dnsRecordsIn(ZONE_ID) })}\n`);
})();
