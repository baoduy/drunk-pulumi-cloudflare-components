import {BaseOptions, BaseProvider, BaseResource, commonHelpers} from "../base";
import * as pulumi from "@pulumi/pulumi";
import type Cloudflare from "cloudflare";

export interface FirewallRulesetInputs extends Pick<Cloudflare.Rulesets.RulesetCreateParams, 'rules'> {
    // the SDK marks phase optional, but it identifies the ruleset we fetch and update, so it is required here.
    // PhaseParam is not re-exported from the Rulesets namespace, so take it off the params type.
    phase: NonNullable<Cloudflare.Rulesets.RulesetCreateParams['phase']>;
    zoneId?: string;
    description?: string
}

export interface FirewallRulesetOutputs extends FirewallRulesetInputs {

}

/** The id and description of the phase ruleset, whether it already existed or we just created it. */
type RulesetRef = { id: string; description?: string };

const getOrCreateRuleset = async (client: commonHelpers.CloudflareApi, inputs: FirewallRulesetInputs): Promise<RulesetRef> => {
    // the API 404s for a phase with no ruleset yet, so a rejection here is the normal "not created" path
    const set = await client.rulesets.phases.get(inputs.phase, {zone_id: inputs.zoneId}).catch(() => null);
    if (set?.id) return {id: set.id, description: set.description ?? undefined};

    // the SDK types RulesetCreateResponse as `unknown`, so narrow it structurally and check at runtime
    const created = await client.rulesets.create({
        zone_id: inputs.zoneId,
        description: inputs.description,
        kind: 'zone',
        phase: inputs.phase,
        name: 'default',
        rules: []
    }) as { id?: string; description?: string | null };

    if (!created?.id) throw new Error(`Cloudflare returned no ruleset id when creating the ${inputs.phase} phase.`);
    return {id: created.id, description: created.description ?? undefined};
}

class FirewallRulesetProvider extends BaseProvider<FirewallRulesetInputs, FirewallRulesetOutputs> {
    constructor(private readonly name: string) {
        super();
    }

    public async create(inputs: FirewallRulesetInputs): Promise<pulumi.dynamic.CreateResult<FirewallRulesetOutputs>> {
        const client = await commonHelpers.getCloudflareClient();
        const zoneId = inputs.zoneId || commonHelpers.cloudflareZoneId;

        const set = await getOrCreateRuleset(client, {...inputs, zoneId});
        await client.rulesets.phases.update(inputs.phase, {
            description: inputs.description ?? set.description,
            rules: inputs.rules,
            zone_id: zoneId
        });

        return {id: set.id, outs: {...inputs, zoneId}}
    }

    public async delete(id: string, props: FirewallRulesetOutputs): Promise<void> {
        await this.create({...props, rules: [],});
    }

    public async update(id: string, olds: FirewallRulesetOutputs, news: FirewallRulesetInputs): Promise<pulumi.dynamic.UpdateResult<FirewallRulesetOutputs>> {
        return await this.create(news);
    }
}

export class FirewallRulesetResource extends BaseResource<FirewallRulesetInputs, FirewallRulesetOutputs> {
    constructor(name: string, props: BaseOptions<FirewallRulesetInputs>, opts?: pulumi.CustomResourceOptions) {
        super(new FirewallRulesetProvider(name), `drunk:cloudflare:FirewallRuleset:${name}`, props, opts);
    }
}
