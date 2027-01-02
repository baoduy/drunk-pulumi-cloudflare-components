# ZeroTrustDeviceSettings

Dynamic resource that sets the account-wide device settings — Gateway TCP and UDP proxy, installation of the Cloudflare root certificate, the WARP override time and the Zero Trust virtual IP — through the Cloudflare SDK's `zeroTrust.devices.settings.update` call.

```typescript
import { zeroTrust } from '@drunk-pulumi/cloudflare-components'; // zeroTrust.ZeroTrustDeviceSettingsResource
```

> **Status:** stable
> **Also created by:** `CloudflareZeroTrustAccount` (`deviceSettings`; created always)

## 🚀 Quick start

```typescript
import { zeroTrust } from '@drunk-pulumi/cloudflare-components';

new zeroTrust.ZeroTrustDeviceSettingsResource('devices', {
  accountId: process.env.CLOUDFLARE_ACCOUNT_ID!,
  gatewayProxyEnabled: true,
});
```

## 🏭 Full example

The values `CloudflareZeroTrustAccount` uses by default.

```typescript
import { zeroTrust } from '@drunk-pulumi/cloudflare-components';

new zeroTrust.ZeroTrustDeviceSettingsResource('devices', {
  accountId: process.env.CLOUDFLARE_ACCOUNT_ID!,
  disableForTime: 3600, // an override code turns WARP off for one hour at most
  gatewayProxyEnabled: true, // TCP traffic goes through Gateway filtering
  gatewayUdpProxyEnabled: true, // UDP traffic goes through Gateway filtering
  rootCertificateInstallationEnabled: true, // installs the Cloudflare managed root certificate
  useZtVirtualIp: false,
});
```

## 🧩 Through CloudflareZeroTrustAccount

Every `CloudflareZeroTrustAccount` creates `<name>-devices-settings` with the values of the full example. Set `deviceSettings` to override any of them; the account's own `accountId` is always used.

```typescript
import { CloudflareZeroTrustAccount } from '@drunk-pulumi/cloudflare-components';

new CloudflareZeroTrustAccount('corp', {
  deviceSettings: { gatewayUdpProxyEnabled: false },
});
```

## 🔑 Prerequisites

| Needs | Value | Why |
|---|---|---|
| `CLOUDFLARE_API_TOKEN` | API token | the Cloudflare SDK client is built with this token |
| `CLOUDFLARE_ACCOUNT_ID` / `CLOUDFLARE_ZONE_ID` | id | not read by this resource, but the package throws at import when either is empty |
| Token permission | `Account · Zero Trust · Edit` | `zeroTrust.devices.settings.update` |

## ⚙️ Inputs

Only the inputs this component adds. Shared inputs are on the [Common inputs](../types.md) page.

| Input | Type | Default | What it does |
|---|---|---|---|
| `accountId` | `string` | — | Account whose device settings are changed. |
| `disableForTime` | `number` | — | Time in seconds a user can turn WARP off with an override code. |
| `gatewayProxyEnabled` | `boolean` | — | Gateway proxy filtering on TCP. |
| `gatewayUdpProxyEnabled` | `boolean` | — | Gateway proxy filtering on UDP. |
| `rootCertificateInstallationEnabled` | `boolean` | — | Installs the Cloudflare managed root certificate on devices. |
| `useZtVirtualIp` | `boolean` | — | Gives devices a CGNAT virtual IPv4 address. |

## 📤 Outputs

The resource outputs its inputs. Its id is the resource name.

## 🧱 What it creates

| Resource | Cloudflare type | Created when |
|---|---|---|
| `<name>` | dynamic resource `drunk:cloudflare:ZeroTrustDeviceSettings:<name>` | always; it changes the account's existing device settings, it creates no Cloudflare object |

## 🔐 Security and access

- **Tokens:** none — this resource creates no API token.
- **Secrets:** none.
- **Access:** None — this component grants no access. It decides how much device traffic Gateway filters and how long a user can bypass WARP.

## ⚠️ Gotchas and limits

- **Applied once, at create.** The resource has no update step: changing an input later is saved in the Pulumi state but never sent to Cloudflare. Replace the resource (for example with `pulumi up --replace <urn>`) to apply a change.
- **Not undone on destroy.** The resource has no delete step: destroying it leaves the device settings as they are.

## 🔗 Reference

- Source: `src/zeroTrust/ZeroTrustDeviceSettings.ts`
- Related: [CloudflareZeroTrustAccount](../CloudflareZeroTrustAccount.md), [ZeroTrustConnectivitySettings](ZeroTrustConnectivitySettings.md)
