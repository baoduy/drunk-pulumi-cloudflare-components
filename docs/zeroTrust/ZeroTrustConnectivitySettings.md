# ZeroTrustConnectivitySettings

Dynamic resource that sets the account's Zero Trust connectivity settings — the ICMP proxy and the WARP-to-WARP off-ramp — through the Cloudflare SDK's `zeroTrust.connectivitySettings.edit` call.

```typescript
import { zeroTrust } from '@drunk-pulumi/cloudflare-components'; // zeroTrust.ZeroTrustConnectivitySettingsResource
```

> **Status:** stable
> **Also created by:** `CloudflareZeroTrustAccount` (always)

## 🚀 Quick start

```typescript
import { zeroTrust } from '@drunk-pulumi/cloudflare-components';

new zeroTrust.ZeroTrustConnectivitySettingsResource('connectivity', {
  accountId: process.env.CLOUDFLARE_ACCOUNT_ID!,
  icmpProxyEnabled: true,
});
```

## 🏭 Full example

```typescript
import { zeroTrust } from '@drunk-pulumi/cloudflare-components';

new zeroTrust.ZeroTrustConnectivitySettingsResource('connectivity', {
  accountId: process.env.CLOUDFLARE_ACCOUNT_ID!,
  icmpProxyEnabled: true, // the value CloudflareZeroTrustAccount sets
  offrampWarpEnabled: false,
});
```

## 🧩 Through CloudflareZeroTrustAccount

Every `CloudflareZeroTrustAccount` creates `<name>-connectivity-settings` with `icmpProxyEnabled: true` and `offrampWarpEnabled` left out. The account has no input to change these values.

```typescript
import { CloudflareZeroTrustAccount } from '@drunk-pulumi/cloudflare-components';

new CloudflareZeroTrustAccount('corp', {});
```

## 🔑 Prerequisites

| Needs | Value | Why |
|---|---|---|
| `CLOUDFLARE_API_TOKEN` | API token | the Cloudflare SDK client is built with this token |
| `CLOUDFLARE_ACCOUNT_ID` / `CLOUDFLARE_ZONE_ID` | id | not read by this resource, but the package throws at import when either is empty |
| Token permission | `Account · Zero Trust · Edit` | `zeroTrust.connectivitySettings.edit` |

## ⚙️ Inputs

Only the inputs this component adds. Shared inputs are on the [Common inputs](../types.md) page.

| Input | Type | Default | What it does |
|---|---|---|---|
| `accountId` | `string` | — | Account whose settings are changed. |
| `icmpProxyEnabled` | `boolean` | — | Turns the ICMP proxy on or off. |
| `offrampWarpEnabled` | `boolean` | — | Turns the WARP-to-WARP off-ramp on or off. |

## 📤 Outputs

The resource outputs its inputs. Its id is the resource name.

## 🧱 What it creates

| Resource | Cloudflare type | Created when |
|---|---|---|
| `<name>` | dynamic resource `drunk:cloudflare:ZeroTrustConnectivitySettings:<name>` | always; it changes the account's existing settings, it creates no Cloudflare object |

## 🔐 Security and access

- **Tokens:** none — this resource creates no API token.
- **Secrets:** none.
- **Access:** None — this component grants no access.

## ⚠️ Gotchas and limits

- **Applied once, at create.** The resource has no update step: changing an input later is saved in the Pulumi state but never sent to Cloudflare. Replace the resource (for example with `pulumi up --replace <urn>`) to apply a change.
- **Not undone on destroy.** The resource has no delete step: destroying it leaves the settings as they are.

## 🔗 Reference

- Source: `src/zeroTrust/ZeroTrustConnectivitySettings.ts`
- Related: [CloudflareZeroTrustAccount](../CloudflareZeroTrustAccount.md), [ZeroTrustDeviceSettings](ZeroTrustDeviceSettings.md)
