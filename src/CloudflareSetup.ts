import * as pulumi from '@pulumi/pulumi';
import { BaseComponent } from './base';
import { CloudflareZoneArgs } from './CloudflareZone';
import { CloudflareZeroTrustAccountArgs } from './CloudflareZeroTrustAccount';
import { ReadOnlyTokenArgs } from './token/CloudflareReadOnlyToken';
import { ResourceInputs } from './types';

export interface CloudflareSetupArgs {
  /** Zone part: the same options as `CloudflareZone`. Not created when absent. */
  zone?: CloudflareZoneArgs;
  /** Zero Trust part: the same options as `CloudflareZeroTrustAccount`; its vault is `vaultInfo`. */
  zeroTrust?: Omit<CloudflareZeroTrustAccountArgs, 'vaultInfo'>;
  /** Read-only token part. Not created when absent; requires `vaultInfo`. */
  readOnlyToken?: ReadOnlyTokenArgs;
  /** Key Vault shared by every part that stores a secret. */
  vaultInfo?: ResourceInputs;
}

/** Combined Cloudflare setup: zone, Zero Trust and a read-only monitoring token. */
export class CloudflareSetup extends BaseComponent<CloudflareSetupArgs> {
  constructor(name: string, args: CloudflareSetupArgs, opts?: pulumi.ComponentResourceOptions) {
    throw new Error('Not implemented: CloudflareSetup');
    super('CloudflareSetup', name, args, opts);
  }

  public getOutputs(): pulumi.Inputs | pulumi.Output<pulumi.Inputs> {
    throw new Error('Not implemented: CloudflareSetup.getOutputs');
  }
}
