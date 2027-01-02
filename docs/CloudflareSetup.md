# CloudflareSetup

Combined entry point: creates a [`CloudflareZone`](CloudflareZone.md), a [`CloudflareZeroTrustAccount`](CloudflareZeroTrustAccount.md) and a read-only monitoring API token from one set of options, each part only when its options are given, with one Key Vault shared by every part that stores a secret.

```typescript
import { CloudflareSetup } from '@drunk-pulumi/cloudflare-components';
```

> **Status:** stable
> **Also created by:** standalone only

## 🧭 How the entry points fit together

There are three entry points. `CloudflareSetup` is the top one: it creates the other two for you, so a stack normally uses **either** `CloudflareSetup` **or** the two parts on their own, not both.

| Entry point | Creates | Use it when |
|---|---|---|
| `CloudflareSetup` | the two parts below + the read-only token | you want the whole account and zone set up from one place |
| [`CloudflareZeroTrustAccount`](CloudflareZeroTrustAccount.md) | the account's Zero Trust setup | you only manage Zero Trust |
| [`CloudflareZone`](CloudflareZone.md) | DNS, Turnstile, IP Lists and rulesets of one zone | you only manage a zone |

No output of one part feeds another: each part reads the account and zone from the environment variables (see [Common inputs](types.md)). The only thing the parts share is `vaultInfo`, which `CloudflareSetup` passes to the Zero Trust part and to the token. Each part gets the setup's `name` (the token gets `<name>-readonly`), so their child resources are named `<name>-…`.

## 🚀 Quick start

```typescript
import { CloudflareSetup } from '@drunk-pulumi/cloudflare-components';

const setup = new CloudflareSetup('drunk-prod', {
  zone: {
    dns: { records: [{ type: 'A', name: 'api', content: '203.0.113.10', proxied: true }] },
  },
});
```

## 🏭 Full example

```typescript
import { CloudflareSetup } from '@drunk-pulumi/cloudflare-components';

const vaultInfo = {
  resourceName: 'drunk-prod-vault',
  resourceGroupName: 'drunk-prod-rg',
  id: '/subscriptions/<subscription-id>/resourceGroups/drunk-prod-rg/providers/Microsoft.KeyVault/vaults/drunk-prod-vault',
};

const setup = new CloudflareSetup('drunk-prod', {
  // Shared by the Zero Trust part (tunnel tokens, Entra ID app secret) and the read-only token.
  vaultInfo,
  zone: {
    dns: { records: [{ type: 'A', name: 'api', content: '203.0.113.10', proxied: true }] },
  },
  zeroTrust: {
    organization: { name: 'drunk' },
    enableAzIdentity: true,
  },
  readOnlyToken: {
    allowedIps: ['198.51.100.7'], // the token only works from this address
    expiresOn: '2027-06-30T00:00:00Z', // a fixed end date; a new value replaces the token
  },
});

export const outputs = setup.getOutputs();
```

## 🔑 Prerequisites

| Needs | Value | Why |
|---|---|---|
| `CLOUDFLARE_API_TOKEN` | API token | every API call |
| `CLOUDFLARE_ACCOUNT_ID` / `CLOUDFLARE_ZONE_ID` | id | the package throws on load when one is missing, even for a setup with no zone part |
| Token permissions of each part | see [CloudflareZone](CloudflareZone.md#-prerequisites) and [CloudflareZeroTrustAccount](CloudflareZeroTrustAccount.md#-prerequisites) | only for the parts you set |
| Token permission (read-only token part) | list the account's API token permission groups, and create account-owned API tokens | the part looks up the permission groups, then creates the token |
| Azure Key Vault | `vaultInfo` | required by the read-only token part; optional otherwise |

An example of the permissions on a deploying token, as shown in the Cloudflare dashboard:

![Cloudflare API token permissions of a deploying token](images/cloudflare-account-permission.png)

## ⚙️ Inputs

Shared inputs (`vaultInfo`) are on the [Common inputs](types.md) page.

| Input | Type | Default | What it does |
|---|---|---|---|
| `zone` | `CloudflareZoneArgs` | — | Creates a `CloudflareZone` with these options. Nothing when absent. |
| `zeroTrust` | `CloudflareZeroTrustAccountArgs` without `vaultInfo` | — | Creates a `CloudflareZeroTrustAccount` with these options and the setup's `vaultInfo`. Nothing when absent. |
| `readOnlyToken` | `ReadOnlyTokenArgs` | — | Creates the read-only token. Nothing when absent. Requires `vaultInfo`. |
| `readOnlyToken.name` | `string` | `<name>-readonly` | Token name shown in Cloudflare. |
| `readOnlyToken.allowedIps` | `Input<string>[]` | any IP address | IPv4/IPv6 addresses or CIDR ranges the token works from. |
| `readOnlyToken.expiresOn` | `Input<string>` | one year after the token is first created | RFC 3339 date-time. A new value replaces the token. |
| `readOnlyToken.vaultSecretName` | `string` | `cloudflare-readonly-token` | Key Vault secret that receives the token value. |
| `vaultInfo` | `ResourceInputs` | — | Key Vault shared by every part that stores a secret. |

`ReadOnlyTokenArgs` is exported as a type from the package root.

## 📤 Outputs

| Property | Type | Notes |
|---|---|---|
| `zone` | `CloudflareZone \| undefined` | set when `zone` is given |
| `zeroTrust` | `CloudflareZeroTrustAccount \| undefined` | set when `zeroTrust` is given |
| `readOnlyToken` | read-only token component `\| undefined` | set when `readOnlyToken` is given |
| `getOutputs()` | `{ zone, zeroTrust, readOnlyToken }` | each part's own `getOutputs()`, or `undefined` for a part not created |

`getOutputs().readOnlyToken` is `{ id, name, expiresOn, vaultSecretName }`. It never holds the token value. `vaultSecretName` is the secret name as Key Vault stores it, after the Azure package normalises it.

## 🧱 What it creates

| Resource | Cloudflare type | Created when |
|---|---|---|
| `<name>` | `drunk:cloudflare:CloudflareZone` component | `zone` is set |
| `<name>` | `drunk:cloudflare:CloudflareAccount` component (`CloudflareZeroTrustAccount`) | `zeroTrust` is set |
| `<name>-readonly` | `drunk:cloudflare:CloudflareReadOnlyToken` component | `readOnlyToken` is set |
| `<name>-readonly` | `cloudflare:index/accountToken:AccountToken` | `readOnlyToken` is set |
| `<name>-readonly-expiry` | dynamic resource (default expiry date) | `readOnlyToken` is set without `expiresOn` |
| `<vaultSecretName>` | Key Vault secret (`VaultSecret` from `@drunk-pulumi/azure-components`) | `readOnlyToken` is set |

### The read-only token

An internal component (`CloudflareReadOnlyToken`) creates an **account-owned** Cloudflare API token meant for monitoring tools. It has two policies, both `allow`:

| Scope | Permissions |
|---|---|
| Every zone of the account, present and future | Zone Read, Zone Settings Read, DNS Read, SSL and Certificates Read, Zone WAF Read, Firewall Services Read, Analytics Read, Logs Read |
| The account | Account Settings Read, Account WAF Read, Account Rulesets Read, Account Analytics Read, Logs Read, Zero Trust Read, Access: Apps Read, Access: Policies Read, Access: Audit Logs Read, Cloudflare Tunnel Read |

The list is fixed: there is no input to add or remove a permission, and it holds no Edit permission. At deploy time the component maps each name to the permission group Cloudflare offers at that scope. When Cloudflare does not offer one of them, the deployment fails with `Cloudflare does not offer these read-only token permissions: <name> (<zone|account>), …` before the token is created.

**Expiry.** Without `expiresOn`, an internal dynamic resource (`DefaultExpiryResource`) stamps the date one year after its first deployment and never changes it, so later deployments keep that date. The token is replaced whenever `expiresOn` changes, so setting or changing it creates a new token and a new secret value.

## 🔐 Security and access

- **Tokens:** the read-only token above: read permissions only, optional IP restriction (`allowedIps`), one-year expiry unless `expiresOn` says otherwise.
- **Secrets:** the token value is written to the Key Vault secret only. It is not in `getOutputs()` or on any public property. The account and zone ids read from the environment are Pulumi secrets.
- **Access:** `CloudflareSetup` itself grants none. The Zero Trust part grants access as described on [its page](CloudflareZeroTrustAccount.md#-security-and-access).

## ⚠️ Gotchas and limits

- `readOnlyToken` without `vaultInfo` throws `CloudflareSetup "<name>": a Key Vault is required for the read-only token; set vaultInfo.` in the constructor, before anything is registered.
- The zone part acts on the zone in `CLOUDFLARE_ZONE_ID`; there is no input to choose another zone.
- The token expires. Nothing renews it: set a new `expiresOn` (which replaces the token) before the old date.
- `CloudflareSetup` with no part set is valid and creates only the component itself.

## 🔗 Reference

- Source: `src/CloudflareSetup.ts`, `src/token/CloudflareReadOnlyToken.ts`, `src/token/DefaultExpiryResource.ts`, `src/token/permissions.ts`
- Related: [CloudflareZone](CloudflareZone.md), [CloudflareZeroTrustAccount](CloudflareZeroTrustAccount.md), [Common inputs](types.md)
