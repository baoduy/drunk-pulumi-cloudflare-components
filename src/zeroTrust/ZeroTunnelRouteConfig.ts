import * as pulumi from '@pulumi/pulumi';
import {Inputs, Output} from '@pulumi/pulumi';
import {BaseComponent, commonHelpers} from '../base';
import {DnsRecordsResource} from "../domain";
import {domainHelper} from '../helpers';
import * as cf from "@pulumi/cloudflare";

/** The DNS name of a host: the full name, lower case, without a trailing dot. */
const cnameOf = (fqdn: string) => fqdn.toLowerCase().replace(/\.$/, '');

type Protocol = 'tcp' | 'udp' | 'http' | 'https';
export type PublicHostNameArgs = {
    fqdn: string,
    protocol: Protocol,
    ipAddress: string,
    path?: string,
    port?: number,
    passThroughHostHeader?: boolean,
    ignoreSslValidation?: boolean,
};

export interface ZeroTunnelRouteConfigArgs {
    /** Hosts exposed through the tunnel (DNS CNAME + ingress entry). Auth, if any, is enforced separately by an Access Application. */
    hosts: Array<PublicHostNameArgs>;
    tunnelId: pulumi.Input<string>;
}

export class ZeroTunnelRouteConfig extends BaseComponent<ZeroTunnelRouteConfigArgs> {
    constructor(name: string, args: ZeroTunnelRouteConfigArgs, opts?: pulumi.ComponentResourceOptions) {
        super('ZeroTunnelRouteConfig', name, args, opts);
        this.createRoutes();
        this.registerOutputs();
    }

    public getOutputs(): Inputs | Output<Inputs> {
        return {};
    }

    private getDefaultPorts(protocol: Protocol): number {
        switch (protocol) {
            case 'http':
                return 80;
            case 'https':
                return 443;
            case 'tcp':
                return 22;
            case 'udp':
                return 53;
            default:
                return 80;
        }
    }

    /** Hosts this config writes into the tunnel ingress. */
    protected ingressHosts(): PublicHostNameArgs[] {
        return this.args.hosts;
    }

    /** Options of the tunnel ingress config. */
    protected ingressOptions(): pulumi.CustomResourceOptions {
        return {parent: this};
    }

    /**
     * Resolves once every host is the `CLOUDFLARE_ZONE_ID` zone or under it, and fails otherwise.
     * DNS and ingress depend on it, so a host outside the zone writes nothing.
     */
    private checkHostsInZone(hosts: PublicHostNameArgs[]): pulumi.Output<string> {
        return this.zoneId!.apply(async (zoneId) => {
            const zone = (
                (await domainHelper.request(`${commonHelpers.cloudflareApiBaseUrl}/zones/${zoneId}`, 'GET')).name as string
            ).toLowerCase();
            const outside = hosts.find((h) => {
                const fqdn = cnameOf(h.fqdn);
                return fqdn !== zone && !fqdn.endsWith(`.${zone}`);
            });
            if (outside) {
                throw new Error(`Tunnel hostname ${outside.fqdn} is outside the Cloudflare zone ${zone} (CLOUDFLARE_ZONE_ID)`);
            }
            return zoneId;
        });
    }

    private createRoutes() {
        const {hosts, tunnelId} = this.args;
        if (!hosts || hosts.length === 0) return undefined;
        const ingressHosts = this.ingressHosts();
        const inZone = this.checkHostsInZone([...hosts, ...ingressHosts]);
        // Through dependsOn, not an input: an input's error reaches the user wrapped in "error serializing property".
        const afterCheck = (deps: pulumi.ResourceOptions['dependsOn'] = []) =>
            inZone.apply(() => deps) as pulumi.ResourceOptions['dependsOn'];

        //create DNS
        hosts.forEach(h => new DnsRecordsResource(`${this.name}-dns-${h.fqdn}`, {
                records: [{
                    name: cnameOf(h.fqdn),
                    type: 'CNAME',
                    content: pulumi.interpolate`${tunnelId}.cfargotunnel.com`,
                    proxied: true,
                    ttl: 1000
                }],
                zoneId: this.zoneId!,
            },
            {dependsOn: afterCheck(this.opts?.dependsOn), parent: this,}));

        //Create Cloudflared Config
        return new cf.ZeroTrustTunnelCloudflaredConfig(`${this.name}-public-routes`, {
            accountId: this.accountId!,
            tunnelId,
            config: {
                ingresses: [...ingressHosts.map(h => ({
                    hostname: h.fqdn,
                    service: `${h.protocol}://${h.ipAddress.split("/")[0]}:${h.port ?? this.getDefaultPorts(h.protocol)}`,
                    path: h.path,
                    originRequest: {
                        originServerName: h?.passThroughHostHeader ? h.fqdn : undefined,
                        noTlsVerify: h?.ignoreSslValidation ?? false,
                    }
                })), {
                    service: "http_status:404"
                }],
            },
        }, {...this.ingressOptions(), dependsOn: afterCheck()});
    }
}
