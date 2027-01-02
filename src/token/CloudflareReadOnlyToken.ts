import * as pulumi from '@pulumi/pulumi';

/** Options of the read-only, account-owned Cloudflare API token. */
export interface ReadOnlyTokenArgs {
  /** Token name shown in Cloudflare. Default `<setup name>-readonly`. */
  name?: string;
  /** IPv4/IPv6 addresses or CIDR ranges the token works from. Empty or absent: any IP address. */
  allowedIps?: pulumi.Input<string>[];
  /** Expiry date. Absent: one year after the token is first created, kept on later deployments. */
  expiresOn?: pulumi.Input<string>;
  /** Key Vault secret that holds the token value. Default `cloudflare-readonly-token`. */
  vaultSecretName?: string;
}
