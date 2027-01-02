// Build additions to the DnsRecords reproduction (DRK-3081): pin the CIDR strip and the TXT quote compare.
import { ApiCall, ZONE_ID, deploy, dnsRecordsIn, resetCloud, seedDnsRecords } from './harness';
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
  seedDnsRecords(ZONE_ID, [
    { id: 'first-id', type: 'TXT', name: 'drunkcoding.net', content: 'v=x' },
    { id: 'tail-id', type: 'TXT', name: 'drunkcoding.net', content: 'v="keep"' },
    { id: 'head-id', type: 'TXT', name: 'drunkcoding.net', content: '"keep" v=1' },
  ]);

  const d = await deployRecords([
    { type: 'TXT', name: '@', content: 'v=keep' },
    { type: 'TXT', name: '@', content: 'keep v=1' },
  ]);

  expect(d.failures).toEqual([]);
  expect(d.apiCalls.filter((c) => c.method === 'PUT').map((c) => [path(c), c.body.content])).toEqual([
    ['/zones/zone-0001/dns_records/first-id', 'v=keep'],
    ['/zones/zone-0001/dns_records/tail-id', 'keep v=1'],
  ]);
  expect(dnsRecordsIn(ZONE_ID).map((r) => r.id)).toEqual(['first-id', 'tail-id', 'head-id']);
});
