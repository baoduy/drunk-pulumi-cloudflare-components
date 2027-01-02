import * as pulumi from '@pulumi/pulumi';
import {BaseOptions, BaseProvider, BaseResource, commonHelpers} from '../base';
import {domainHelper} from '../helpers';

export interface DnsRecordInput {
    type: 'A' | 'AAAA' | 'CNAME' | 'TXT' | 'MX' | 'NS' | 'SRV' | 'CAA';
    name: string;
    content: string;
    ttl?: number;
    proxied?: boolean;
    priority?: number;
    comment?: string;
}

export interface DnsRecordsInputs {
    zoneId: string;
    records: DnsRecordInput[];
}

export interface DnsRecordOutput extends DnsRecordInput {
    id: string;
}

export interface DnsRecordsOutputs extends DnsRecordsInputs {
    recordIds: string[];
}

/** A DNS record as Cloudflare lists it: `name` is the full name. */
type ExistingRecord = DnsRecordInput & { id: string };

// Cloudflare's default page size for listing DNS records.
const PER_PAGE = 100;

const zoneUrl = (zoneId: string, path = '') => `${commonHelpers.cloudflareApiBaseUrl}/zones/${zoneId}${path}`;

const getZoneName = async (zoneId: string): Promise<string> =>
    ((await domainHelper.request(zoneUrl(zoneId), 'GET')).name as string).toLowerCase();

const listDnsRecords = async (zoneId: string): Promise<ExistingRecord[]> => {
    const records: ExistingRecord[] = [];
    for (let page = 1; ; page++) {
        const rs = await domainHelper.request(zoneUrl(zoneId, `/dns_records?per_page=${PER_PAGE}&page=${page}`), 'GET');
        records.push(...rs);
        if (rs.length < PER_PAGE) return records;
    }
};

const buildDnsRecordBody = (record: DnsRecordInput) => ({
    type: record.type,
    name: record.name,
    // an IP may carry a CIDR suffix; every other type's value is sent intact
    content: record.type === 'A' || record.type === 'AAAA' ? record.content.replace(/\/\d+$/, '') : record.content,
    ttl: record.ttl || 100,
    proxied: record.proxied ?? false,
    priority: record.priority,
    comment: record.comment,
});

const upsertDnsRecord = async (zoneId: string, record: DnsRecordInput, recordId?: string): Promise<any> => {
    const method = recordId ? 'PUT' : 'POST';
    const path = recordId ? `/dns_records/${recordId}` : `/dns_records`;

    try {
        return await domainHelper.request(zoneUrl(zoneId, path), method, buildDnsRecordBody(record));
    } catch (error) {
        const action = recordId ? 'updating' : 'creating';
        throw new Error(`Error ${action} DNS record: ${error}`);
    }
};

const deleteDnsRecord = async (zoneId: string, recordId: string): Promise<void> => {
    try {
        await domainHelper.request(zoneUrl(zoneId, `/dns_records/${recordId}`), 'DELETE');
    } catch (error) {
        throw new Error(`Error deleting DNS record: ${error}`);
    }
};

/** The full name in the zone: `@` is the apex, a name outside the zone is relative to it. */
const fullName = (name: string, zone: string) => {
    const n = name.toLowerCase().replace(/\.$/, '');
    if (n === '@') return zone;
    return n === zone || n.endsWith(`.${zone}`) ? n : `${n}.${zone}`;
};

// Cloudflare returns TXT content quoted.
const unquote = (content: string) => content.replace(/^"(.*)"$/, '$1');

/**
 * The existing record each entry takes, or undefined to create one. An entry takes a record of its full name and
 * type that no other entry took: one with equal content first, then any.
 */
const findExistingRecords = (existing: ExistingRecord[], records: DnsRecordInput[], zone: string, taken: Set<string>) => {
    const matches: Array<ExistingRecord | undefined> = records.map(() => undefined);
    const sameContent = (r: ExistingRecord, record: DnsRecordInput) =>
        unquote(r.content) === unquote(buildDnsRecordBody(record).content);

    for (const pass of [sameContent, () => true]) {
        records.forEach((record, i) => {
            matches[i] ??= existing.find(
                (r) =>
                    !taken.has(r.id) &&
                    r.type.toUpperCase() === record.type &&
                    fullName(r.name, zone) === fullName(record.name, zone) &&
                    pass(r, record),
            );
            if (matches[i]) taken.add(matches[i]!.id);
        });
    }
    return matches;
};

/** Creates the record, or updates `recordId`. Returns the id written and whether this call created it. */
const performUpsert = async (zoneId: string, zone: string, record: DnsRecordInput, taken: Set<string>, recordId?: string) => {
    try {
        const result = await upsertDnsRecord(zoneId, record, recordId);
        return { id: (recordId ?? result.id) as string, created: !recordId };
    } catch (error: any) {
        // the record appeared after we listed the zone (e.g. another resource created it): take it over
        if (!recordId && error.message.includes('identical record already exists')) {
            const [existing] = findExistingRecords(await listDnsRecords(zoneId), [record], zone, taken);
            if (existing) {
                await upsertDnsRecord(zoneId, record, existing.id);
                return { id: existing.id, created: false };
            }
        }
        throw error;
    }
};

const zoneOf = (inputs: DnsRecordsInputs) => inputs.zoneId || commonHelpers.cloudflareZoneId;

class DnsRecordsProvider extends BaseProvider<DnsRecordsInputs, DnsRecordsOutputs> {
    constructor(private readonly name: string) {
        super();
    }

    /**
     * Writes every entry and returns the ids this resource manages: the records it created, plus the `managed` ids it
     * still holds. A record it adopted is written but never managed, so it is never deleted. Throws on any failure.
     */
    private async write(inputs: DnsRecordsInputs, managed: Set<string>): Promise<string[]> {
        const zoneId = zoneOf(inputs);
        const zone = await getZoneName(zoneId);
        const taken = new Set<string>();
        const matches = findExistingRecords(await listDnsRecords(zoneId), inputs.records, zone, taken);

        const recordIds: string[] = [];
        for (const [i, record] of inputs.records.entries()) {
            const {id, created} = await performUpsert(zoneId, zone, record, taken, matches[i]?.id);
            if (created || managed.has(id)) recordIds.push(id);
        }
        return recordIds;
    }

    public async create(inputs: DnsRecordsInputs): Promise<pulumi.dynamic.CreateResult> {
        const recordIds = await this.write(inputs, new Set());

        return {
            id: zoneOf(inputs),
            outs: {
                ...inputs,
                recordIds,
            },
        };
    }

    public async update(
        id: string,
        olds: DnsRecordsOutputs,
        news: DnsRecordsInputs,
    ): Promise<pulumi.dynamic.UpdateResult> {
        // every write must succeed before anything is deleted
        const recordIds = await this.write(news, new Set(olds.recordIds || []));

        // Delete the records it created that are no longer in the input
        for (const recordId of olds.recordIds || []) {
            if (!recordIds.includes(recordId)) {
                await deleteDnsRecord(zoneOf(olds), recordId).catch(error => console.warn(`Failed to delete DNS record ${recordId}:`, error));
            }
        }

        return {
            outs: {...news, recordIds},
        };
    }

    public async delete(id: string, props: DnsRecordsOutputs): Promise<void> {
        // Delete the records it created
        for (const recordId of props.recordIds || []) {
            await deleteDnsRecord(zoneOf(props), recordId).catch(error => console.warn(`Failed to delete DNS record ${recordId}:`, error));
        }
    }
}

export class DnsRecordsResource extends BaseResource<DnsRecordsInputs, DnsRecordsOutputs> {
    declare readonly name: string;
    public readonly recordIds!: pulumi.Output<string[]>;

    constructor(name: string, props: BaseOptions<DnsRecordsInputs>, opts?: pulumi.CustomResourceOptions) {
        super(new DnsRecordsProvider(name), `drunk:cloudflare:DnsRecords:${name}`, props, opts);
        this.name = name;
    }
}
