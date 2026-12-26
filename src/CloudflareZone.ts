import {BaseComponent, BaseOptions} from './base';
import * as pulumi from '@pulumi/pulumi';
import * as cf from '@pulumi/cloudflare';
import {DnsRecordsInputs, DnsRecordsResource} from "./domain";
import {FirewallRulesetInputs, FirewallRulesetResource, TurnstileInputs, TurnstileResource} from "./services";

/** An account-level IP List the zone's firewall rules reference as `ip.src in $name`.
 *  Declared alongside the rules on purpose: that `$name` is a plain string inside an
 *  expression, so Pulumi cannot see the dependency - the ruleset is made to wait for the
 *  lists here instead of failing at apply on an unknown list. */
export interface IpListArgs {
    /** Lowercase letters, digits and underscores only - Cloudflare rejects anything else. */
    name: string;
    description?: string;
    /** `comment` is the owner note shown next to the IP in the dashboard; a literal
     *  `{1.1.1.1 2.2.2.2}` set in an expression has nowhere to put one. */
    items: Array<{ip: string; comment?: string}>;
}

export interface CloudflareZoneArgs {
    /** Overwrites the list items on every deploy: edit these in code, not in the dashboard. */
    ipLists?: IpListArgs[];
    dns?: Omit<DnsRecordsInputs, 'zoneId'>;
    turnstile?: Omit<TurnstileInputs, 'accountId'>;
    // BaseOptions (= DeepInput) because FirewallRulesetResource already accepts Inputs: without it
    // a rule carrying an Output - a secret stamped into a header, say - does not typecheck here and
    // the caller has to cast it away.
    // `phase` stays concrete: createFirewallRules puts it in the resource name, and an Output
    // there would produce a broken URN that still typechecks.
    firewallRules?: Array<Omit<BaseOptions<FirewallRulesetInputs>, 'zoneId' | 'phase'> & Pick<FirewallRulesetInputs, 'phase'>>;
}

export class CloudflareZone extends BaseComponent<CloudflareZoneArgs> {
    constructor(name: string, args: CloudflareZoneArgs, opts?: pulumi.ComponentResourceOptions) {
        super('CloudflareZone', name, args, opts);

        this.createDns();
        this.createTurnstile();
        this.createFirewallRules(this.createIpLists());

        this.registerOutputs();
    }

    public getOutputs(): pulumi.Inputs | pulumi.Output<pulumi.Inputs> {
        return {}
    }

    private createDns() {
        const {dns} = this.args;
        if (!dns) return undefined;

        return new DnsRecordsResource(`${this.name}-dns`, {
            zoneId: this.zoneId!,
            records: dns.records
        }, {...this.opts, parent: this});
    }

    private createTurnstile() {
        const {turnstile} = this.args;
        if (!turnstile) return undefined;

        return new TurnstileResource(`${this.name}-turnstile`, {
            ...turnstile,
            accountId: this.accountId!,
        }, {...this.opts, parent: this});
    }

    private createIpLists() {
        const {ipLists} = this.args;
        if (!ipLists?.length) return undefined;

        return ipLists.map(l => new cf.List(`${this.name}-list-${l.name}`, {
            accountId: this.accountId!,
            kind: 'ip',
            name: l.name,
            description: l.description,
            items: l.items,
        }, {...this.opts, parent: this}));
    }

    // shortcut: `dependsOn` below replaces one passed in `opts` instead of merging with it;
    // merge them if a caller ever needs the zone to wait on something of its own.
    private createFirewallRules(ipLists?: pulumi.Resource[]) {
        const {firewallRules} = this.args;
        if (!firewallRules) return undefined;

        return firewallRules.map(f => new FirewallRulesetResource(`${this.name}-rule-${f.phase}`, {
            ...f,
            zoneId: this.zoneId!,
        }, {...this.opts, parent: this, dependsOn: ipLists}));
    }
}