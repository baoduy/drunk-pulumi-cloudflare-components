// Build additions to the DnsRecords reproduction (DRK-3081): the CIDR strip, the TXT quote compare, an http:// API base.
import { ApiCall, ZONE_ID, deploy, dnsRecordsIn, resetCloud, runInOwnProcess, seedDnsRecords } from './harness';
import { domain } from '../index';

const deployRecords = (records: domain.DnsRecordInput[]) =>
  deploy((opts) => new domain.DnsRecordsResource('app', { zoneId: ZONE_ID, records }, opts));
const path = (c: ApiCall) => new URL(c.url).pathname.replace(/^\/client\/v4/, '');

beforeEach(resetCloud);

it('R1: a TXT value ending in a CIDR suffix is sent intact', async () => {
  const d = await deployRecords([{ type: 'TXT', name: '@', content: 'v=spf1 ip4:192.0.2.0/24' }]);

  expect(d.failures).toEqual([]);
  expect(d.apiCalls.filter((c) => c.method === 'POST').map((c) => c.body.content)).toEqual(['v=spf1 ip4:192.0.2.0/24']);
});

it('Q3: only quotes around the whole TXT value are ignored when comparing content', async () => {
  // Inner quotes are part of the value: neither record has the entry's content.
  const existing = { 'first-id': 'v=x', 'tail-id': 'v="keep"', 'head-id': '"keep" v=1' };
  seedDnsRecords(
    ZONE_ID,
    Object.entries(existing).map(([id, content]) => ({ id, type: 'TXT', name: 'drunkcoding.net', content })),
  );

  const d = await deployRecords(
    ['v=keep', 'keep v=1'].map((content) => ({ type: 'TXT' as const, name: '@', content })),
  );

  expect(d.failures).toEqual([]);
  expect(d.apiCalls.filter((c) => c.method === 'PUT').map((c) => [path(c), c.body.content])).toEqual([
    ['/zones/zone-0001/dns_records/first-id', 'v=keep'],
    ['/zones/zone-0001/dns_records/tail-id', 'keep v=1'],
  ]);
  expect(dnsRecordsIn(ZONE_ID).map((r) => r.id)).toEqual(['first-id', 'tail-id', 'head-id']);
});

it('DRK-3082 2a: an http:// CLOUDFLARE_API_BASE_URL reaches /zones/<zoneId>/dns_records', () => {
  const outcome = runInOwnProcess<{ errors: string[]; calls: string[] }>(
    'deployWithApiBaseUrl.ts',
    'http://api.test/client/v4',
  );

  expect(outcome.errors).toEqual([]);
  expect(outcome.calls).toEqual([
    'GET http://api.test/client/v4/zones/zone-0001',
    'GET http://api.test/client/v4/zones/zone-0001/dns_records?per_page=100&page=1',
    'POST http://api.test/client/v4/zones/zone-0001/dns_records',
  ]);
});
