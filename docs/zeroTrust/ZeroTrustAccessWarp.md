# ZeroTrustAccessWarp

Dynamic resource that sets who may log in to the WARP client: the Access policies and the identity providers of the account's WARP login settings. It reads the current settings first and sends them back with only those fields changed, and it turns on the automatic redirect when exactly one identity provider is allowed.

```typescript
import { zeroTrust } from '@drunk-pulumi/cloudflare-components'; // zeroTrust.ZeroTrustAccessWarpResource
```

> **Status:** stable
> **Also created by:** `CloudflareZeroTrustAccount` (`enableAzIdentity`)

## 🚀 Quick start

```typescript
import { zeroTrust } from '@drunk-pulumi/cloudflare-components';

new zeroTrust.ZeroTrustAccessWarpResource('warp', {
  accountId: process.env.CLOUDFLARE_ACCOUNT_ID!,
  policies: ['enrollment-policy-id'],
});
```

## 🏭 Full example

```typescript
import * as pulumi from '@pulumi/pulumi';
import { zeroTrust } from '@drunk-pulumi/cloudflare-components';

const config = new pulumi.Config();

new zeroTrust.ZeroTrustAccessWarpResource('warp', {
  accountId: process.env.CLOUDFLARE_ACCOUNT_ID!,
  policies: [config.require('enrollmentPolicyId')], // only users who pass this policy can enroll a device
  allowedIdps: [config.require('entraIdpId'), config.require('githubIdpId')],
  autoRedirectToIdp: false, // with two identity providers, let the user pick
});
```

## 🧩 Through CloudflareZeroTrustAccount

When the account creates an Azure AD identity provider (`enableAzIdentity: true` and an `organization`), it also creates `<name>-access-warp` with that identity provider as the only allowed one and the account's device enrollment policy as the only policy. Being a single identity provider, the redirect is on.

```typescript
import { CloudflareZeroTrustAccount } from '@drunk-pulumi/cloudflare-components';

new CloudflareZeroTrustAccount('corp', {
  organization: { name: 'corp' },
  enableAzIdentity: true,
});
```

## 🔑 Prerequisites

| Needs | Value | Why |
|---|---|---|
| `CLOUDFLARE_API_TOKEN` | API token | every API call |
| `CLOUDFLARE_ACCOUNT_ID` | account id | the account whose WARP settings are read and written; see the gotcha on `accountId` |
| `CLOUDFLARE_API_BASE_URL` | URL, optional | base URL of the Cloudflare API, `https://api.cloudflare.com/client/v4` by default |
| Token permission | Account · Edit on the Access WARP settings | `GET` and `PUT` `/accounts/<account id>/access/warp` |

The calls go through the package's internal account request helper: a `fetch` to `<CLOUDFLARE_API_BASE_URL>/accounts/<CLOUDFLARE_ACCOUNT_ID>/<path>` with the API token as a bearer token. A response that is not 2xx throws an error holding the method, the URL and Cloudflare's response body.

## ⚙️ Inputs

Only the inputs this component adds. Shared inputs are on the [Common inputs](../types.md) page.

| Input | Type | Default | What it does |
|---|---|---|---|
| `accountId` | `string` | — | Required by the type, but not used for the call: the account comes from `CLOUDFLARE_ACCOUNT_ID`. |
| `policies` | `string[]` | — | Ids of the Access policies that decide who may log in to WARP. Replaces the current list. |
| `allowedIdps` | `string[]` | `[]` | Ids of the identity providers offered at WARP login. Left out or empty, the list is cleared. |
| `autoRedirectToIdp` | `boolean` | — | Sends the user straight to the identity provider. Forced to `true` when `allowedIdps` has exactly one id; not sent when `allowedIdps` is empty. |

Every other field of the WARP settings keeps its current value.

## 📤 Outputs

The resource outputs its inputs (`accountId`, `policies`, `allowedIdps`, `autoRedirectToIdp`). Its id is the resource name.

## 🧱 What it creates

| Resource | Cloudflare type | Created when |
|---|---|---|
| `<name>` | dynamic resource `drunk:cloudflare:ZeroTrustAccessWarp:<name>` | always; it changes the existing WARP settings of the account, it creates no Cloudflare object |

## 🔐 Security and access

- **Tokens:** none — this resource creates no API token.
- **Secrets:** none.
- **Access:** sets which Access policies and identity providers gate WARP login for the whole account.

## ⚠️ Gotchas and limits

- **Applied once, at create.** The resource has no update step: changing an input later is saved in the Pulumi state but never sent to Cloudflare. Replace the resource (for example with `pulumi up --replace <urn>`) to apply a change.
- **Not undone on destroy.** The resource has no delete step: destroying it leaves the WARP settings as they are.
- **`accountId` is ignored.** The call always targets the `CLOUDFLARE_ACCOUNT_ID` account, whatever `accountId` says.

## 🔗 Reference

- Source: `src/zeroTrust/ZeroTrustAccessWarp.ts`
- Related: [CloudflareZeroTrustAccount](../CloudflareZeroTrustAccount.md)
