import * as pulumi from '@pulumi/pulumi';
import {BaseOptions, BaseProvider, BaseResource, commonHelpers} from '../base';
import type Cloudflare from 'cloudflare';

export interface ZeroTrustPoliciesImportInputs {
    accountId: string;
    startPrecedence?: number;
    /** Put in front of every rule name, e.g. `[pulumi]` -> `[pulumi] DNS Block Games`. */
    namePrefix?: string;
    gatewayRules: Array<Omit<Cloudflare.ZeroTrust.Gateway.RuleCreateParams, 'account_id'>>;
}

export interface ZeroTrustPoliciesImportOutputs {
    accountId: string;
    recordIds: string[];

}

type GatewayRuleInput = ZeroTrustPoliciesImportInputs['gatewayRules'][number];
type GatewayFilter = NonNullable<GatewayRuleInput['filters']>[number];

/** Where `writeFilter` writes: the account, its rules as listed before the write, and the ids this resource manages. */
type WriteTarget = {
    cf: commonHelpers.CloudflareApi;
    account_id: string;
    existing: Cloudflare.ZeroTrust.Gateway.GatewayRule[];
    namePrefix?: string;
    managed: Set<string>;
};

/** Deletes every rule, counting one Cloudflare no longer has (404) as deleted; then throws naming each that failed. */
const deleteRules = async (cf: commonHelpers.CloudflareApi, account_id: string, recordIds: string[]): Promise<void> => {
    const failed: string[] = [];
    for (const recordId of recordIds) {
        await cf.zeroTrust.gateway.rules.delete(recordId, {account_id}).catch((error: any) => {
            if (error?.status !== 404) failed.push(`${recordId} (${error?.message ?? error})`);
        });
    }
    if (failed.length > 0) throw new Error(`Failed to delete Gateway rules: ${failed.join(', ')}`);
};

class ZeroTrustPoliciesImportProvider extends BaseProvider<
    ZeroTrustPoliciesImportInputs,
    ZeroTrustPoliciesImportOutputs
> {
    constructor(private readonly name: string) {
        super();
    }

    public async create(inputs: ZeroTrustPoliciesImportInputs): Promise<pulumi.dynamic.CreateResult> {
        return {id: this.name, outs: await this.write(inputs, new Set())};
    }

    /**
     * Writes every rule and returns the ids this resource manages: the rules it created, plus the `managed` ids it
     * still holds. A rule it took over by name is written but never managed, so it is never deleted.
     */
    private async write(inputs: ZeroTrustPoliciesImportInputs, managed: Set<string>): Promise<ZeroTrustPoliciesImportOutputs> {
        const cf = await commonHelpers.getCloudflareClient();
        const account_id = inputs.accountId ?? commonHelpers.cloudflareAccountId;
        const recordIds = new Array<string>();
        if (inputs.gatewayRules.length <= 0) return {accountId: account_id, recordIds};

        const list = await cf.zeroTrust.gateway.rules.list({account_id});
        const target: WriteTarget = {cf, account_id, existing: list.result, namePrefix: inputs.namePrefix, managed};
        let precedence = inputs.startPrecedence ?? 5000000;

        for (const c of inputs.gatewayRules) {
            try {
                for (const f of c.filters ?? []) {
                    recordIds.push(...(await this.writeFilter(target, c, f, precedence++)));
                }
            } catch (error) {
                throw new Error(`Error processing policy "${c.name}": ${error}`);
            }
        }

        return {accountId: account_id, recordIds};
    }

    /** Writes `rule` for one `filter`; returns the id this resource manages for it, if any. */
    private async writeFilter(target: WriteTarget, rule: GatewayRuleInput, filter: GatewayFilter, precedence: number): Promise<string[]> {
        const {cf, account_id, existing, namePrefix, managed} = target;
        const unprefixed = `${filter.toUpperCase()} ${rule.name}`;
        const name = namePrefix ? `${namePrefix} ${unprefixed}` : unprefixed;
        const byName = (n: string) => existing.find((i: any) => i.name && i.name.toLowerCase() === n.toLowerCase());
        //Also match the unprefixed name, so adding a prefix renames the rule instead of duplicating it.
        const existed = byName(name) ?? byName(unprefixed);

        if (existed) {
            await cf.zeroTrust.gateway.rules.update(existed.id!, {
                ...rule,
                name,
                precedence,
                //cannot update filters after created.
                filters: existed.filters,
                account_id
            });
            return managed.has(existed.id!) ? [existed.id!] : [];
        }

        const record = await cf.zeroTrust.gateway.rules.create({
            ...rule,
            name,
            precedence,
            filters: [filter],
            account_id
        });
        return [record.id!];
    }

    public async update(id: string, olds: ZeroTrustPoliciesImportOutputs, news: ZeroTrustPoliciesImportInputs): Promise<pulumi.dynamic.UpdateResult<ZeroTrustPoliciesImportOutputs>> {
        // every write must succeed before anything is deleted
        const outs = await this.write(news, new Set(olds.recordIds));
        const removed = olds.recordIds.filter((recordId) => !outs.recordIds.includes(recordId));
        await deleteRules(await commonHelpers.getCloudflareClient(), olds.accountId, removed);
        return {outs};
    }

    public async delete(id: string, props: ZeroTrustPoliciesImportOutputs): Promise<void> {
        await deleteRules(await commonHelpers.getCloudflareClient(), props.accountId ?? commonHelpers.cloudflareAccountId, props.recordIds);
    }
}

export class ZeroTrustPoliciesImportResource extends BaseResource<
    ZeroTrustPoliciesImportInputs,
    ZeroTrustPoliciesImportOutputs
> {
    declare readonly name: string;

    constructor(name: string, props: BaseOptions<ZeroTrustPoliciesImportInputs>, opts?: pulumi.CustomResourceOptions) {
        super(new ZeroTrustPoliciesImportProvider(name), `drunk:cloudflare:ZeroTrustPoliciesImport:${name}`, props, opts);
        this.name = name;
    }
}
