import * as pulumi from '@pulumi/pulumi';
import {BaseOptions, BaseProvider, BaseResource, commonHelpers} from '../base';

export interface ZeroTrustConnectivitySettingsInputs {
    accountId: string;
    icmpProxyEnabled?: boolean;
    offrampWarpEnabled?: boolean;
}

export interface ZeroTrustConnectivitySettingsOutputs extends ZeroTrustConnectivitySettingsInputs {
}

class ZeroTrustConnectivitySettingsProvider extends BaseProvider<ZeroTrustConnectivitySettingsInputs, ZeroTrustConnectivitySettingsOutputs> {
    constructor(private readonly name: string) {
        super();
    }

    public async create(inputs: ZeroTrustConnectivitySettingsInputs): Promise<pulumi.dynamic.CreateResult> {
        await this.write(inputs);
        return {id: this.name, outs: inputs};
    }

    public async update(id: string, olds: ZeroTrustConnectivitySettingsOutputs, news: ZeroTrustConnectivitySettingsInputs): Promise<pulumi.dynamic.UpdateResult> {
        await this.write(news);
        return {outs: news};
    }

    private async write(inputs: ZeroTrustConnectivitySettingsInputs): Promise<void> {
        const cf = await commonHelpers.getCloudflareClient();
        await cf.zeroTrust.connectivitySettings.edit({
            account_id: inputs.accountId,
            icmp_proxy_enabled: inputs.icmpProxyEnabled,
            offramp_warp_enabled: inputs.offrampWarpEnabled
        });
    }
}

export class ZeroTrustConnectivitySettingsResource extends BaseResource<ZeroTrustConnectivitySettingsInputs, ZeroTrustConnectivitySettingsOutputs> {
    declare readonly name: string;

    constructor(name: string, props: BaseOptions<ZeroTrustConnectivitySettingsInputs>, opts?: pulumi.CustomResourceOptions) {
        super(
            new ZeroTrustConnectivitySettingsProvider(name),
            `drunk:cloudflare:ZeroTrustConnectivitySettings:${name}`, props, opts,);
        this.name = name;
    }
}
