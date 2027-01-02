// @new — Bug reproduction: DnsRecords defects (DRK-3073 items 1–6; owner decisions 2027-01-02; brief DRK-3081 §6a)
import {
  ApiCall,
  Deployment,
  FakeDnsRecord,
  ZONE_ID,
  addZone,
  deploy,
  destroy,
  dnsRecordsIn,
  resetCloud,
  runInOwnProcess,
  seedDnsRecords,
} from './harness';
import { domain } from '../index';
import type { DnsPlan } from './support/deployDnsRecords';

type Entry = domain.DnsRecordInput;

const RESOURCE = 'drunk:cloudflare:DnsRecords:app';

const deployRecords = (records: Entry[], zoneId: string = ZONE_ID) =>
  deploy((opts) => new domain.DnsRecordsResource('app', { zoneId, records }, opts));

const path = (c: ApiCall) => new URL(c.url).pathname.replace(/^\/client\/v4/, '');
const callsOf = (d: { apiCalls: ApiCall[] }, method: string) => d.apiCalls.filter((c) => c.method === method);
const listCalls = (d: Deployment<unknown>) => callsOf(d, 'GET').filter((c) => path(c).endsWith('/dns_records'));
const recordIdsOf = (d: Deployment<unknown>) => d.resources.find((r) => r.name === RESOURCE)?.outputs.recordIds;
const idOf = (zoneId: string, name: string) => dnsRecordsIn(zoneId).find((r) => r.name === name)?.id;

const ok = (d: Deployment<unknown>) => {
  expect(d.error).toBeUndefined();
  expect(d.failures).toEqual([]);
};

const runPlan = (plan: DnsPlan) =>
  runInOwnProcess<{ steps: Array<{ errors: string[]; calls: string[] }>; records: FakeDnsRecord[] }>(
    'deployDnsRecords.ts',
    JSON.stringify(plan),
  );

beforeEach(resetCloud);

describe('@new Item 1: a record value is sent intact; only an A/AAAA CIDR suffix is stripped', () => {
  // Given a DNS record entry of <type> with <content>
  // When the platform owner deploys it
  // Then Cloudflare receives <sent>
  it.each([
    { row: 'D1', type: 'A', content: '203.0.113.10/32', sent: '203.0.113.10' },
    { row: 'D2', type: 'AAAA', content: '2001:db8::1/128', sent: '2001:db8::1' },
    { row: 'D2', type: 'A', content: '203.0.113.10', sent: '203.0.113.10' },
    { row: 'D3', type: 'TXT', content: 'v=DKIM1; k=rsa; p=MIGf/AB+c/d==', sent: 'v=DKIM1; k=rsa; p=MIGf/AB+c/d==' },
    { row: 'D4', type: 'CNAME', content: 'target.example.com/x', sent: 'target.example.com/x' },
    { row: 'D4', type: 'CAA', content: '0 iodef "https://example.com/report"', sent: '0 iodef "https://example.com/report"' },
    { row: 'D4', type: 'SRV', content: '10 5 443 sip.example.com/x', sent: '10 5 443 sip.example.com/x' },
    { row: 'D4', type: 'MX', content: 'mail.example.com/x', sent: 'mail.example.com/x' },
    { row: 'D4', type: 'NS', content: 'ns1.example.com/x', sent: 'ns1.example.com/x' },
  ] as Array<{ row: string; type: Entry['type']; content: string; sent: string }>)(
    '$row: $type "$content" is sent as "$sent"',
    async ({ type, content, sent }) => {
      const d = await deployRecords([{ type, name: 'rec', content }]);

      ok(d);
      expect(callsOf(d, 'POST').map((c) => c.body.content)).toEqual([sent]);
    },
  );
});

describe('@new Item 2: every request goes to the zoneId it is given', () => {
  it('D5: GET, POST, PUT and DELETE all target /zones/zone-other/ when zoneId is "zone-other"', async () => {
    // Given the account holds the zone "zone-other" with the existing record "keep"
    addZone('zone-other', 'other.example');
    seedDnsRecords('zone-other', [{ id: 'keep-id', type: 'CNAME', name: 'keep.other.example', content: 'a.example' }]);

    // When the platform owner deploys "keep" and "fresh" to "zone-other", then removes "fresh"
    const first = await deployRecords(
      [
        { type: 'CNAME', name: 'keep', content: 'b.example' },
        { type: 'A', name: 'fresh', content: '203.0.113.10' },
      ],
      'zone-other',
    );
    const freshId = idOf('zone-other', 'fresh.other.example');
    const second = await deployRecords([{ type: 'CNAME', name: 'keep', content: 'b.example' }], 'zone-other');

    // Then every call went to "zone-other", and the records live there
    ok(first);
    ok(second);
    const calls = [...first.apiCalls, ...second.apiCalls];
    expect([...new Set(calls.map((c) => c.method))].sort()).toEqual(['DELETE', 'GET', 'POST', 'PUT']);
    expect(calls.filter((c) => !path(c).startsWith('/zones/zone-other'))).toEqual([]);
    expect(callsOf(first, 'PUT').map(path)).toEqual(['/zones/zone-other/dns_records/keep-id']);
    expect(callsOf(second, 'DELETE').map(path)).toEqual([`/zones/zone-other/dns_records/${freshId}`]);
    expect(dnsRecordsIn('zone-other').map((r) => [r.id, r.name, r.content])).toEqual([
      ['keep-id', 'keep.other.example', 'b.example'],
    ]);
    expect(dnsRecordsIn(ZONE_ID)).toEqual([]);
  });

  it("D6: an empty zoneId uses the environment's zone", async () => {
    const d = await deployRecords([{ type: 'A', name: 'api', content: '203.0.113.10' }], '');

    ok(d);
    expect(callsOf(d, 'POST').map(path)).toEqual(['/zones/zone-0001/dns_records']);
    expect(dnsRecordsIn(ZONE_ID).map((r) => r.name)).toEqual(['api.drunkcoding.net']);
  });
});

describe('@new Item 3: a failed list, zone lookup, create or update fails the deployment and deletes nothing', () => {
  const api = { type: 'A', name: 'api', content: '203.0.113.10' } as const;

  it('D9: the record list fails → the deployment fails and nothing is created', () => {
    const outcome = runPlan({
      steps: [{ records: [api], fail: [{ method: 'GET', url: '/dns_records', message: 'dns list unavailable' }] }],
    });

    expect(outcome.steps[0].errors).toEqual([expect.stringContaining('dns list unavailable')]);
    expect(outcome.steps[0].calls.filter((c) => c.startsWith('POST'))).toEqual([]);
  });

  it('D9/R3: the record list fails on update → the deployment fails and no managed record is deleted', () => {
    const outcome = runPlan({
      steps: [
        { records: [api] },
        {
          records: [{ type: 'A', name: 'www', content: '203.0.113.20' }],
          fail: [{ method: 'GET', url: '/dns_records', message: 'dns list unavailable' }],
        },
      ],
    });

    expect(outcome.steps[0].errors).toEqual([]);
    expect(outcome.steps[1].errors).toEqual([expect.stringContaining('dns list unavailable')]);
    expect(outcome.steps[1].calls.filter((c) => c.startsWith('DELETE') || c.startsWith('POST'))).toEqual([]);
    expect(outcome.records.map((r) => r.name)).toEqual(['api.drunkcoding.net']);
  });

  it('D10: the zone lookup fails → the deployment fails and nothing is created', () => {
    const outcome = runPlan({
      steps: [{ records: [api], fail: [{ method: 'GET', url: '/zones/zone-0001$', message: 'zone lookup unavailable' }] }],
    });

    expect(outcome.steps[0].errors).toEqual([expect.stringContaining('zone lookup unavailable')]);
    expect(outcome.steps[0].calls.filter((c) => c.startsWith('POST'))).toEqual([]);
    expect(outcome.records).toEqual([]);
  });

  it('D17: a failed create fails the deployment', () => {
    const outcome = runPlan({
      steps: [{ records: [api], fail: [{ method: 'POST', url: '/dns_records$', message: 'record quota exceeded' }] }],
    });

    expect(outcome.steps[0].errors).toEqual([expect.stringContaining('record quota exceeded')]);
    expect(outcome.records).toEqual([]);
  });

  it('D17: a failed update fails the deployment', () => {
    const outcome = runPlan({
      seed: [{ id: 'api-id', type: 'A', name: 'api.drunkcoding.net', content: '192.0.2.1' }],
      steps: [{ records: [api], fail: [{ method: 'PUT', url: '/dns_records/api-id$', message: 'record locked' }] }],
    });

    expect(outcome.steps[0].errors).toEqual([expect.stringContaining('record locked')]);
    expect(outcome.records).toEqual([{ id: 'api-id', type: 'A', name: 'api.drunkcoding.net', content: '192.0.2.1' }]);
  });

  it('D17: Cloudflare rejects a duplicate entry as "identical record" and no record is left to take → the deployment fails', () => {
    const txt = { type: 'TXT', name: '@', content: 'v=same' } as const;
    const outcome = runPlan({
      seed: [{ id: 'txt-id', type: 'TXT', name: 'drunkcoding.net', content: 'v=same' }],
      steps: [{ records: [txt, txt] }],
    });

    expect(outcome.steps[0].errors).toEqual([expect.stringContaining('An identical record already exists.')]);
    expect(outcome.records.map((r) => r.id)).toEqual(['txt-id']);
  });

  it('D18: the update of a managed record fails → the deployment fails and that record is NOT deleted', () => {
    const outcome = runPlan({
      steps: [
        { records: [api] },
        {
          records: [{ ...api, content: '203.0.113.20' }],
          fail: [{ method: 'PUT', url: '/dns_records/', message: 'record locked' }],
        },
      ],
    });

    expect(outcome.steps[0].errors).toEqual([]);
    expect(outcome.steps[1].errors).toEqual([expect.stringContaining('record locked')]);
    expect(outcome.steps[1].calls.filter((c) => c.startsWith('DELETE'))).toEqual([]);
    expect(outcome.records.map((r) => [r.name, r.content])).toEqual([['api.drunkcoding.net', '203.0.113.10']]);
  });

  it('a record another resource created a moment earlier is taken over, not failed', async () => {
    // Given two resources in one deployment both hold the entry TXT "shared" "v=same"
    const entry: Entry = { type: 'TXT', name: 'shared', content: 'v=same' };
    const d = await deploy((opts) => [
      new domain.DnsRecordsResource('one', { zoneId: ZONE_ID, records: [entry] }, opts),
      new domain.DnsRecordsResource('two', { zoneId: ZONE_ID, records: [entry] }, opts),
    ]);

    // Then one created it, the other updated it, and only the creator manages it
    ok(d);
    const created = dnsRecordsIn(ZONE_ID);
    expect(created.map((r) => [r.name, r.content])).toEqual([['shared.drunkcoding.net', 'v=same']]);
    expect(callsOf(d, 'PUT').map(path)).toEqual([`/zones/zone-0001/dns_records/${created[0].id}`]);
    const ids = ['one', 'two'].map(
      (n) => d.resources.find((r) => r.name === `drunk:cloudflare:DnsRecords:${n}`)?.outputs.recordIds,
    );
    expect(ids.sort((a, b) => b.length - a.length)).toEqual([[created[0].id], []]);
  });
});

describe('@new Item 4: every page of the zone is read', () => {
  const PER_PAGE = 100;
  const others = (n: number): FakeDnsRecord[] =>
    Array.from({ length: n }, (_, i) => ({ id: `other-${i}`, type: 'A', name: `host${i}.drunkcoding.net`, content: '192.0.2.1' }));
  const pages = (d: Deployment<unknown>) =>
    listCalls(d).map((c) => [new URL(c.url).searchParams.get('per_page'), new URL(c.url).searchParams.get('page')]);
  const api: Entry = { type: 'A', name: 'api', content: '203.0.113.10' };
  const apiRecord: FakeDnsRecord = { id: 'api-id', type: 'A', name: 'api.drunkcoding.net', content: '192.0.2.9' };

  it('D7: an empty zone is read in one page and the entry is created', async () => {
    const d = await deployRecords([api]);

    ok(d);
    expect(pages(d)).toEqual([[`${PER_PAGE}`, '1']]);
    expect(callsOf(d, 'POST')).toHaveLength(1);
  });

  it('D7/D8: exactly per_page records → the matching last one is updated; one extra empty page at most', async () => {
    seedDnsRecords(ZONE_ID, [...others(PER_PAGE - 1), apiRecord]);

    const d = await deployRecords([api]);

    ok(d);
    expect(pages(d)).toEqual([
      ['100', '1'],
      ['100', '2'],
    ]);
    expect(callsOf(d, 'PUT').map(path)).toEqual(['/zones/zone-0001/dns_records/api-id']);
    expect(callsOf(d, 'POST')).toEqual([]);
  });

  it('D7/D8: per_page + 1 records → the matching record on page 2 is updated, none created', async () => {
    seedDnsRecords(ZONE_ID, [...others(PER_PAGE), apiRecord]);

    const d = await deployRecords([api]);

    ok(d);
    expect(pages(d)).toEqual([
      ['100', '1'],
      ['100', '2'],
    ]);
    expect(callsOf(d, 'PUT').map(path)).toEqual(['/zones/zone-0001/dns_records/api-id']);
    expect(callsOf(d, 'POST')).toEqual([]);
  });
});

describe('@new Item 5: records match on the full name and type, one existing record per entry', () => {
  const puts = (d: Deployment<unknown>) => callsOf(d, 'PUT').map((c) => [path(c), c.body.content]);

  it('D11: "@" on example.co.uk matches the apex only', async () => {
    addZone('zone-uk', 'example.co.uk');
    seedDnsRecords('zone-uk', [
      { id: 'www-id', type: 'A', name: 'www.example.co.uk', content: '192.0.2.1' },
      { id: 'apex-id', type: 'A', name: 'example.co.uk', content: '192.0.2.2' },
    ]);

    const d = await deployRecords([{ type: 'A', name: '@', content: '203.0.113.10' }], 'zone-uk');

    ok(d);
    expect(puts(d)).toEqual([['/zones/zone-uk/dns_records/apex-id', '203.0.113.10']]);
    expect(callsOf(d, 'POST')).toEqual([]);
  });

  it('D12: "a" matches a.<zone>, not a.b.<zone>', async () => {
    seedDnsRecords(ZONE_ID, [
      { id: 'ab-id', type: 'A', name: 'a.b.drunkcoding.net', content: '192.0.2.1' },
      { id: 'a-id', type: 'A', name: 'a.drunkcoding.net', content: '192.0.2.2' },
    ]);

    const d = await deployRecords([{ type: 'A', name: 'a', content: '203.0.113.10' }]);

    ok(d);
    expect(puts(d)).toEqual([['/zones/zone-0001/dns_records/a-id', '203.0.113.10']]);
    expect(callsOf(d, 'POST')).toEqual([]);
  });

  it('D13: a full name in mixed case with a trailing "." matches app.<zone>', async () => {
    seedDnsRecords(ZONE_ID, [{ id: 'app-id', type: 'A', name: 'app.drunkcoding.net', content: '192.0.2.1' }]);

    const d = await deployRecords([{ type: 'A', name: 'App.DrunkCoding.NET.', content: '203.0.113.10' }]);

    ok(d);
    expect(puts(d)).toEqual([['/zones/zone-0001/dns_records/app-id', '203.0.113.10']]);
    expect(callsOf(d, 'POST')).toEqual([]);
  });

  it('D14: the two-label relative name "a.b" matches a.b.<zone>', async () => {
    seedDnsRecords(ZONE_ID, [{ id: 'ab-id', type: 'A', name: 'a.b.drunkcoding.net', content: '192.0.2.1' }]);

    const d = await deployRecords([{ type: 'A', name: 'a.b', content: '203.0.113.10' }]);

    ok(d);
    expect(puts(d)).toEqual([['/zones/zone-0001/dns_records/ab-id', '203.0.113.10']]);
    expect(callsOf(d, 'POST')).toEqual([]);
  });

  it('D15: the same name with another type does not match → created', async () => {
    seedDnsRecords(ZONE_ID, [{ id: 'api-id', type: 'A', name: 'api.drunkcoding.net', content: '192.0.2.1' }]);

    const d = await deployRecords([{ type: 'TXT', name: 'api', content: 'v=spf1 -all' }]);

    ok(d);
    expect(callsOf(d, 'PUT')).toEqual([]);
    expect(callsOf(d, 'POST').map((c) => [c.body.type, c.body.name])).toEqual([['TXT', 'api']]);
  });

  it('D16/R4: two TXT on "@", two existing, one with equal (quoted) content → equal-content pair first, each written once', async () => {
    seedDnsRecords(ZONE_ID, [
      { id: 'keep-id', type: 'TXT', name: 'drunkcoding.net', content: '"v=keep"' },
      { id: 'old-id', type: 'TXT', name: 'drunkcoding.net', content: '"v=old"' },
    ]);

    const d = await deployRecords([
      { type: 'TXT', name: '@', content: 'v=new' },
      { type: 'TXT', name: '@', content: 'v=keep' },
    ]);

    ok(d);
    expect(puts(d).sort()).toEqual([
      ['/zones/zone-0001/dns_records/keep-id', 'v=keep'],
      ['/zones/zone-0001/dns_records/old-id', 'v=new'],
    ]);
    expect(callsOf(d, 'POST')).toEqual([]);
  });

  it('D16/R4: two entries, one existing → the first entry takes it, the second is created', async () => {
    seedDnsRecords(ZONE_ID, [{ id: 'txt-id', type: 'TXT', name: 'drunkcoding.net', content: 'v=zero' }]);

    const d = await deployRecords([
      { type: 'TXT', name: '@', content: 'v=one' },
      { type: 'TXT', name: '@', content: 'v=two' },
    ]);

    ok(d);
    expect(puts(d)).toEqual([['/zones/zone-0001/dns_records/txt-id', 'v=one']]);
    expect(callsOf(d, 'POST').map((c) => c.body.content)).toEqual(['v=two']);
  });

  it('D16/R4: three entries, none existing → three created', async () => {
    const d = await deployRecords([
      { type: 'TXT', name: '@', content: 'v=one' },
      { type: 'TXT', name: '@', content: 'v=two' },
      { type: 'TXT', name: '@', content: 'v=three' },
    ]);

    ok(d);
    expect(callsOf(d, 'PUT')).toEqual([]);
    expect(callsOf(d, 'POST').map((c) => c.body.content)).toEqual(['v=one', 'v=two', 'v=three']);
  });
});

describe('@new Item 6: only records this resource created are ever deleted', () => {
  const legacy: FakeDnsRecord = { id: 'legacy-id', type: 'A', name: 'legacy.drunkcoding.net', content: '192.0.2.1' };

  it('D19: an adopted record is updated on create and left when its entry is removed', async () => {
    seedDnsRecords(ZONE_ID, [legacy]);

    const first = await deployRecords([{ type: 'A', name: 'legacy', content: '203.0.113.30' }]);
    const second = await deployRecords([{ type: 'A', name: 'fresh', content: '203.0.113.31' }]);

    ok(first);
    ok(second);
    expect(callsOf(first, 'PUT').map(path)).toEqual(['/zones/zone-0001/dns_records/legacy-id']);
    expect(recordIdsOf(first)).toEqual([]);
    expect(callsOf(second, 'DELETE')).toEqual([]);
    expect(dnsRecordsIn(ZONE_ID).map((r) => [r.id, r.content])).toEqual([
      ['legacy-id', '203.0.113.30'],
      [idOf(ZONE_ID, 'fresh.drunkcoding.net'), '203.0.113.31'],
    ]);
  });

  it('D20: destroy deletes only the record it created, never the adopted one', async () => {
    seedDnsRecords(ZONE_ID, [legacy]);
    const d = await deployRecords([
      { type: 'A', name: 'legacy', content: '203.0.113.30' },
      { type: 'A', name: 'fresh', content: '203.0.113.31' },
    ]);
    ok(d);
    const freshId = idOf(ZONE_ID, 'fresh.drunkcoding.net');
    expect(dnsRecordsIn(ZONE_ID).map((r) => r.id)).toEqual(['legacy-id', freshId]);

    const gone = await destroy();

    expect(gone.errors).toEqual([]);
    expect(callsOf(gone, 'DELETE').map(path)).toEqual([`/zones/zone-0001/dns_records/${freshId}`]);
    expect(dnsRecordsIn(ZONE_ID).map((r) => r.id)).toEqual(['legacy-id']);
  });

  it('D21: a record it created stays managed across an update that keeps its entry', async () => {
    const api: Entry = { type: 'A', name: 'api', content: '203.0.113.10' };
    const first = await deployRecords([api]);
    const apiId = idOf(ZONE_ID, 'api.drunkcoding.net');

    const second = await deployRecords([api, { type: 'A', name: 'www', content: '203.0.113.11' }]);

    ok(first);
    ok(second);
    expect(recordIdsOf(first)).toEqual([apiId]);
    expect(recordIdsOf(second)).toEqual([apiId, idOf(ZONE_ID, 'www.drunkcoding.net')]);
    expect(callsOf(second, 'DELETE')).toEqual([]);
  });
});
