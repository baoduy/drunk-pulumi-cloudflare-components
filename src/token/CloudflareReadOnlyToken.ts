import * as pulumi from '@pulumi/pulumi';
import * as cf from '@pulumi/cloudflare';
import { VaultSecret, vaultHelpers } from '@drunk-pulumi/azure-components/vault';
import { BaseComponent } from '../base';
import { ResourceInputs } from '../types';
import { DefaultExpiryResource } from './DefaultExpiryResource';
import { resolvePermissionGroups } from './permissions';

/** Options of the read-only, account-owned Cloudflare API token. */
export interface ReadOnlyTokenArgs {
  /** Token name shown in Cloudflare. Default `<setup name>-readonly`. */
  name?: string;
  /** IPv4/IPv6 addresses or CIDR ranges the token works from. Empty or absent: any IP address. */
  allowedIps?: pulumi.Input<string>[];
  /**
   * Expiry as an RFC 3339 date-time, e.g. `2027-06-30T00:00:00Z`. Absent: one year after the token is first
   * created, kept on later deployments. A new value replaces the token.
   */
  expiresOn?: pulumi.Input<string>;
  /** Key Vault secret that holds the token value. Default `cloudflare-readonly-token`. */
  vaultSecretName?: string;
}

export interface CloudflareReadOnlyTokenArgs extends ReadOnlyTokenArgs {
  /** Key Vault that receives the token value: the only place the value is written to. */
  vaultInfo: ResourceInputs;
}

/**
 * Account-owned Cloudflare API token with the fixed read list of `READ_ONLY_PERMISSIONS` on every zone
 * (present and future) and on the account. Its value goes to Key Vault only, never to outputs.
 */
export class CloudflareReadOnlyToken extends BaseComponent<CloudflareReadOnlyTokenArgs> {
  public readonly id: pulumi.Output<string>;
  public readonly tokenName: pulumi.Output<string>;
  public readonly expiresOn: pulumi.Output<string>;
  public readonly vaultSecretName: string;
  /** Kept for the resource graph only; never exposed, it carries the token value. */
  private readonly secret: VaultSecret;

  constructor(name: string, args: CloudflareReadOnlyTokenArgs, opts?: pulumi.ComponentResourceOptions) {
    super('CloudflareReadOnlyToken', name, args, opts);
    const { allowedIps, vaultInfo } = args;
    const secretName = args.vaultSecretName ?? 'cloudflare-readonly-token';

    // Throws inside the apply when a permission is missing,
    // so the token registration fails before it reaches Cloudflare.
    const groups = cf
      .getAccountApiTokenPermissionGroupsListOutput({ accountId: this.accountId }, { parent: this })
      .results.apply((results) => resolvePermissionGroups(results));
    const account = this.accountId!.apply((id) => `com.cloudflare.api.account.${id}`);

    const token = new cf.AccountToken(
      name,
      {
        accountId: this.accountId!,
        name: args.name ?? name,
        policies: [
          {
            effect: 'allow',
            permissionGroups: groups.zone,
            resources: account.apply((a) => JSON.stringify({ [a]: { 'com.cloudflare.api.account.zone.*': '*' } })),
          },
          {
            effect: 'allow',
            permissionGroups: groups.account,
            resources: account.apply((a) => JSON.stringify({ [a]: '*' })),
          },
        ],
        condition: allowedIps?.length ? { requestIp: { ins: allowedIps } } : undefined,
        expiresOn: args.expiresOn ?? new DefaultExpiryResource(`${name}-expiry`, { parent: this }).expiresOn,
      },
      { parent: this, replaceOnChanges: ['expiresOn'] },
    );

    this.secret = new VaultSecret(
      secretName,
      { vaultInfo, value: token.value, contentType: `${name} Cloudflare read-only API token` },
      { parent: this },
    );

    this.id = token.id;
    this.tokenName = token.name;
    this.expiresOn = token.expiresOn.apply((e) => e!);
    this.vaultSecretName = vaultHelpers.getSecretName(secretName);
    this.registerOutputs();
  }

  /** Never includes the token value. */
  public getOutputs() {
    return { id: this.id, name: this.tokenName, expiresOn: this.expiresOn, vaultSecretName: this.vaultSecretName };
  }
}
