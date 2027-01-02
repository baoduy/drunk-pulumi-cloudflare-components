import * as pulumi from '@pulumi/pulumi';
import {BaseOptions, BaseProvider, BaseResource, commonHelpers,} from '../base';
import {accountHelper} from "../helpers";

export interface ZeroTrustAccessWarpInputs {
    accountId: string;
    policies: string[];
    allowedIdps?: string[];
    autoRedirectToIdp?: boolean;
}

export interface ZeroTrustAccessWarpOutputs extends ZeroTrustAccessWarpInputs {
}

const warpUrl = (accountId: string) =>
    `${commonHelpers.cloudflareApiBaseUrl}/accounts/${accountId || commonHelpers.cloudflareAccountId}/access/warp`;

const getWrap = async (accountId: string): Promise<any> => {
    return accountHelper.request(warpUrl(accountId), 'GET');
};

const updateWrap = async (accountId: string, wrap: any): Promise<any> => {
    return accountHelper.request(warpUrl(accountId), 'PUT', wrap);
};

class ZeroTrustAccessWarpProvider extends BaseProvider<ZeroTrustAccessWarpInputs, ZeroTrustAccessWarpOutputs> {
    constructor(private readonly name: string) {
        super();
    }

    public async create(inputs: ZeroTrustAccessWarpInputs): Promise<pulumi.dynamic.CreateResult> {
        await this.write(inputs);
        return {id: this.name, outs: inputs};
    }

    public async update(id: string, olds: ZeroTrustAccessWarpOutputs, news: ZeroTrustAccessWarpInputs): Promise<pulumi.dynamic.UpdateResult> {
        await this.write(news);
        return {outs: news};
    }

    private async write(inputs: ZeroTrustAccessWarpInputs): Promise<void> {
        const body = await getWrap(inputs.accountId);
        const newBody = {...body, policies: inputs.policies};

        if (!inputs.allowedIdps || inputs.allowedIdps.length === 0) {
            newBody['allowed_idps'] = [];
        } else {
            newBody['allowed_idps'] = inputs.allowedIdps;
            newBody['auto_redirect_to_identity'] = inputs.allowedIdps.length === 1 ? true : inputs.autoRedirectToIdp;
        }
        await updateWrap(inputs.accountId, newBody);
    }
}

export class ZeroTrustAccessWarpResource extends BaseResource<ZeroTrustAccessWarpInputs, ZeroTrustAccessWarpOutputs> {
    declare readonly name: string;

    constructor(name: string, props: BaseOptions<ZeroTrustAccessWarpInputs>, opts?: pulumi.CustomResourceOptions) {
        super(
            new ZeroTrustAccessWarpProvider(name),
            `drunk:cloudflare:ZeroTrustAccessWarp:${name}`, props, opts,);
        this.name = name;
    }
}
