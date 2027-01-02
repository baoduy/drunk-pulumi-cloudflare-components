/**
 * Child-process runner for DRK-3082 finding 2a: DnsRecords with CLOUDFLARE_API_BASE_URL set.
 * src/ reads the base URL once when it loads, so only a fresh process can set it.
 * Usage: node --import tsx deployWithApiBaseUrl.ts "<base url>"
 * Prints `RESULT:{"errors":[...],"calls":["GET <url>", ...]}`.
 */
process.env.CLOUDFLARE_API_BASE_URL = process.argv[2];

const unhandled: string[] = [];
process.on('unhandledRejection', (e) => unhandled.push(e instanceof Error ? e.message : String(e)));

void (async () => {
  // Loaded after the variable is set: a static import would load src/ first.
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { ZONE_ID, deploy } = require('../harness') as typeof import('../harness');
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { domain } = require('../../index') as typeof import('../../index');
  const record = { type: 'A', name: 'api', content: '203.0.113.10' } as const;
  const d = await deploy((opts) => new domain.DnsRecordsResource('app', { zoneId: ZONE_ID, records: [record] }, opts));
  await new Promise((r) => setTimeout(r, 200));
  const errors = [...new Set([...d.failures, ...unhandled])];
  const calls = d.apiCalls.map((c) => `${c.method} ${c.url}`);
  process.stdout.write(`\nRESULT:${JSON.stringify({ errors, calls })}\n`);
})();
