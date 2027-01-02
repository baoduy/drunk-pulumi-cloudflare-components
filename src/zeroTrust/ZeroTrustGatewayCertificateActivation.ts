import * as pulumi from '@pulumi/pulumi';
import {BaseOptions, BaseProvider, BaseResource, commonHelpers,} from '../base';

export interface ZeroTrustGatewayCertificateActivationInputs {
    accountId: string;
    certificateId: string;
}

export interface ZeroTrustGatewayCertificateActivationOutputs extends ZeroTrustGatewayCertificateActivationInputs {
    status: 'pending_deployment' | 'available' | 'pending_deletion' | 'inactive';
}

class ZeroTrustGatewayCertificateActivationProvider extends BaseProvider<ZeroTrustGatewayCertificateActivationInputs, ZeroTrustGatewayCertificateActivationOutputs> {

    constructor(private readonly name: string) {
        super();
    }

    public async diff(id: string, previousOutput: ZeroTrustGatewayCertificateActivationOutputs, news: ZeroTrustGatewayCertificateActivationInputs): Promise<pulumi.dynamic.DiffResult> {
        return {changes: previousOutput.accountId !== news.accountId || previousOutput.certificateId !== news.certificateId,};
    }

    public async create(inputs: ZeroTrustGatewayCertificateActivationInputs): Promise<pulumi.dynamic.CreateResult> {
        return {id: this.name, outs: await this.activate(inputs)};
    }

    public async update(id: string, olds: ZeroTrustGatewayCertificateActivationOutputs, news: ZeroTrustGatewayCertificateActivationInputs): Promise<pulumi.dynamic.UpdateResult> {
        return {outs: await this.activate(news)};
    }

    /** Activates the certificate unless it is already available; returns the outputs with its binding status. */
    private async activate(inputs: ZeroTrustGatewayCertificateActivationInputs) {
        const cf = await commonHelpers.getCloudflareClient();
        const current = await cf.zeroTrust.gateway.certificates.get(inputs.certificateId, {account_id: inputs.accountId,});

        if (current.binding_status == "available")
            return {...inputs, status: current.binding_status};

        // cloudflare 7.5 dropped the empty `body` param from CertificateActivateParams
        const rs = await cf.zeroTrust.gateway.certificates.activate(inputs.certificateId, {
            account_id: inputs.accountId
        });
        return {...inputs, status: rs.binding_status};
    }
}

export class ZeroTrustGatewayCertificateActivationResource extends BaseResource<ZeroTrustGatewayCertificateActivationInputs, ZeroTrustGatewayCertificateActivationOutputs> {
    declare readonly name: string;
    declare readonly certificateId: pulumi.Output<string>;
    declare readonly status: pulumi.Output<ZeroTrustGatewayCertificateActivationOutputs['status']>;

    constructor(name: string, props: BaseOptions<ZeroTrustGatewayCertificateActivationInputs>, opts?: pulumi.CustomResourceOptions) {
        super(
            new ZeroTrustGatewayCertificateActivationProvider(name),
            `drunk:cloudflare:ZeroTrustGatewayCertificateActivation:${name}`, {...props, status: undefined}, opts,);
        this.name = name;
    }
}
