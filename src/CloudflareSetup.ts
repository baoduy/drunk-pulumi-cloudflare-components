import * as pulumi from '@pulumi/pulumi';
import { BaseComponent } from './base';
import { CloudflareZone, CloudflareZoneArgs } from './CloudflareZone';
import { CloudflareZeroTrustAccount, CloudflareZeroTrustAccountArgs } from './CloudflareZeroTrustAccount';
import { CloudflareReadOnlyToken, ReadOnlyTokenArgs } from './token/CloudflareReadOnlyToken';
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

/**
 * Combined Cloudflare setup: zone, Zero Trust and a read-only monitoring token,
 * each created only when its options are given.
 */
export class CloudflareSetup extends BaseComponent<CloudflareSetupArgs> {
  public readonly zone?: CloudflareZone;
  public readonly zeroTrust?: CloudflareZeroTrustAccount;
  public readonly readOnlyToken?: CloudflareReadOnlyToken;

  constructor(name: string, args: CloudflareSetupArgs, opts?: pulumi.ComponentResourceOptions) {
    // Before super: nothing, not even this component, is registered when the token has nowhere to go.
    if (args.readOnlyToken && !args.vaultInfo) {
      throw new Error(`CloudflareSetup "${name}": a Key Vault is required for the read-only token; set vaultInfo.`);
    }
    super('CloudflareSetup', name, args, opts);
    const { zone, zeroTrust, readOnlyToken, vaultInfo } = args;

    if (zone) this.zone = new CloudflareZone(name, zone, { parent: this });
    if (zeroTrust) this.zeroTrust = new CloudflareZeroTrustAccount(name, { ...zeroTrust, vaultInfo }, { parent: this });
    if (readOnlyToken) {
      this.readOnlyToken = new CloudflareReadOnlyToken(
        `${name}-readonly`,
        { ...readOnlyToken, vaultInfo: vaultInfo! },
        { parent: this },
      );
    }

    this.registerOutputs();
  }

  public getOutputs() {
    return {
      zone: this.zone?.getOutputs(),
      zeroTrust: this.zeroTrust?.getOutputs(),
      readOnlyToken: this.readOnlyToken?.getOutputs(),
    };
  }
}
