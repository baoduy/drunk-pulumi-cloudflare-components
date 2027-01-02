# CloudflareZeroTrustAccount

Sets up the Zero Trust side of a Cloudflare account: Gateway (certificate, settings, logging), device settings and the default device profile are always created with secure defaults; the organization, an Entra ID (Azure AD) identity provider with its access policies, Intune device posture, Cloudflare tunnels and imported Gateway rules are added when you ask for them.

```typescript
import { CloudflareZeroTrustAccount } from '@drunk-pulumi/cloudflare-components';
```

> **Status:** stable
> **Also created by:** `CloudflareSetup` (`zeroTrust`)

## 🚀 Quick start

```typescript
import { CloudflareZeroTrustAccount } from '@drunk-pulumi/cloudflare-components';

const account = new CloudflareZeroTrustAccount('drunk', {
  organization: { name: 'drunk' }, // team domain: drunk.cloudflareaccess.com
});
```

Even with no options at all, the Gateway, device settings and default device profile below are created.

## 🏭 Full example

```typescript
import { CloudflareZeroTrustAccount } from '@drunk-pulumi/cloudflare-components';

const account = new CloudflareZeroTrustAccount('drunk', {
  // Receives the Entra ID app secret and every tunnel token.
  vaultInfo: {
    resourceName: 'drunk-prod-vault',
    resourceGroupName: 'drunk-prod-rg',
    id: '/subscriptions/<subscription-id>/resourceGroups/drunk-prod-rg/providers/Microsoft.KeyVault/vaults/drunk-prod-vault',
  },
  organization: { name: 'drunk', sessionDuration: '4h' },
  enableAzIdentity: true, // Entra ID login + SSO, device posture and device enrollment policies
  enableDeviceIntuneIntegration: true, // devices must be Intune-compliant
  deviceProfiles: {
    localIncludesIpAddressSpaces: ['10.10.0.0/16'], // send this private range through WARP
    allowedDevicePlatforms: ['windows', 'mac'],
  },
  tunnels: [
    {
      name: 'aks',
      applications: [
        {
          name: 'Internal API',
          privateHostNames: [{ fqdn: 'api.internal.example.com', port: 443 }],
          policies: { requiredSso: true, requiredDevicePosture: true }, // login and a compliant device
        },
      ],
    },
  ],
  imports: { gatewayRulesDirectory: './gateway-rules', gatewayRuleNamePrefix: '[pulumi]' },
});

export const outputs = account.getOutputs();
```

## 🧩 Through CloudflareSetup

```typescript
import { CloudflareSetup } from '@drunk-pulumi/cloudflare-components';

new CloudflareSetup('drunk-prod', {
  vaultInfo: {
    resourceName: 'drunk-prod-vault',
    resourceGroupName: 'drunk-prod-rg',
    id: '/subscriptions/<subscription-id>/resourceGroups/drunk-prod-rg/providers/Microsoft.KeyVault/vaults/drunk-prod-vault',
  },
  zeroTrust: { organization: { name: 'drunk' } }, // same inputs as above, without vaultInfo
});
```

## 🔑 Prerequisites

| Needs | Value | Why |
|---|---|---|
| `CLOUDFLARE_API_TOKEN` | API token | every API call |
| `CLOUDFLARE_ACCOUNT_ID` | id | every resource is account-level |
| `CLOUDFLARE_ZONE_ID` | id | not used here, but the package throws on load without it |
| Token permissions | write access to what the component creates: Zero Trust and Gateway settings, Access organizations, identity providers, apps and policies, device posture, Cloudflare Tunnel | see the example token on [CloudflareSetup](CloudflareSetup.md#-prerequisites) |
| Azure / Entra ID access | `@pulumi/azuread` and Azure Key Vault credentials | only with `enableAzIdentity` (app registration, group) or `vaultInfo` (secrets) |

## ⚙️ Inputs

Shared inputs (`vaultInfo`, `name`) are on the [Common inputs](types.md) page.

| Input | Type | Default | What it does |
|---|---|---|---|
| `organization` | `{ name: string } & Partial<ZeroTrustOrganizationArgs>` | — | Creates the Zero Trust organization. `name` sets the team domain `<name>.cloudflareaccess.com`; every other field overrides a default below. |
| `enableAzIdentity` | `boolean` | `false` | Needs `organization`. Creates the Entra ID app registration, the identity provider, the SSO, device posture and device enrollment policies and the WARP login settings. |
| `enableDeviceIntuneIntegration` | `boolean` | `false` | Needs `enableAzIdentity`. Adds the Intune posture integration and an Intune-compliance posture rule. |
| `gatewaySettings` | `{ settings?: ZeroTrustGatewaySettings['settings'] }` | see defaults | Meant to override the Gateway defaults. See Gotchas. |
| `deviceSettings` | `Partial<ZeroTrustDeviceSettingsArgs>` | see defaults | Overrides the account device settings defaults. |
| `deviceProfiles` | `Partial<ZeroTrustDeviceDefaultProfileArgs>` + the three fields below | see defaults | Overrides the default device profile (`excludes`/`includes` are computed and cannot be set). |
| `deviceProfiles.localIncludesIpAddressSpaces` | `string[]` | — | Private CIDRs (under `10.`, `172.` or `192.`) to route through WARP: they are cut out of the excluded private ranges. |
| `deviceProfiles.allowedDevicePlatforms` | `('windows' \| 'mac' \| 'linux' \| 'android' \| 'ios' \| 'chromeos')[]` | `['windows', 'mac']` | Platforms the Intune posture rule matches. |
| `deviceProfiles.enablePrivateHostNameRoute` | `boolean` | `false` | `true` keeps `100.64.0.0/10` in the tunnel so private hostnames resolve; otherwise it is excluded. |
| `tunnels` | `TunnelArgs[]` | — | Creates a default virtual network and one Cloudflare tunnel per entry. |
| `tunnels[].name` | `string` | — | Tunnel name; also the key in the `tunnels` output. |
| `tunnels[].configSrc` | `'local' \| 'cloudflare'` | `'cloudflare'` | Where the tunnel configuration lives. |
| `tunnels[].applications` | `ZeroTrustApplicationArgs[]` without `tunnelId`, `virtualNetworkId`, `policies`, plus `policies` below | — | One [ZeroTrustApplication](zeroTrust/ZeroTrustApplication.md) per entry, on this tunnel and the default network. |
| `tunnels[].applications[].policies.requiredSso` | `boolean` | — | Adds the SSO policy (only when `enableAzIdentity`). |
| `tunnels[].applications[].policies.requiredDevicePosture` | `boolean` | — | Adds the device posture policy (only when `enableAzIdentity`). |
| `tunnels[].applications[].policies.groupIds` | `Input<string>[]` | — | Entra ID group object ids; creates a group policy that requires membership (only when `enableAzIdentity`). |
| `imports.gatewayRulesDirectory` | `string` | — | Folder of `.json` Gateway rule files, imported with [ZeroTrustPoliciesImport](zeroTrust/ZeroTrustPoliciesImport.md). |
| `imports.gatewayRuleNamePrefix` | `string` | — | Put in front of every imported rule name, e.g. `[pulumi]`. |

### Defaults

| Block | Defaults (each can be overridden unless noted) |
|---|---|
| Organization | `allowAuthenticateViaWarp: true`, `autoRedirectToIdentity: true`, `isUiReadOnly: false`, `sessionDuration: '8h'`, `warpAuthSessionDuration: '24h'`, `userSeatExpirationInactiveTime: '730h'`; `authDomain` is always `<name>.cloudflareaccess.com` |
| Gateway settings | activity log on, the created Gateway certificate, antivirus on upload and download (fail open, notifications on), shallow body scanning, dynamic TLS inspection, protocol detection on |
| Gateway certificate | activated, valid 1825 days (not overridable) |
| Gateway logging | PII redacted; DNS and HTTP log blocks only; L4 logs everything (not overridable) |
| Connectivity settings | ICMP proxy on (not overridable) |
| Device settings | `disableForTime: 3600`, `gatewayProxyEnabled: true`, `gatewayUdpProxyEnabled: true`, `rootCertificateInstallationEnabled: true`, `useZtVirtualIp: false` |
| Default device profile | `allowedToLeave: false`, `allowModeSwitch: false`, `allowUpdates: true`, `autoConnect: 900`, `captivePortal: 180`, `excludeOfficeIps: true`, `switchLocked: true`, `tunnelProtocol: 'masque'`, `disableAutoFallback: true`, `registerInterfaceIpWithDns: true`, `serviceModeV2: { mode: 'warp' }` |
| Device profile excludes | `10.0.0.0/8`, `172.16.0.0/12`, `192.168.0.0/16` (minus `localIncludesIpAddressSpaces`), `100.64.0.0/10` (unless `enablePrivateHostNameRoute`), `169.254.0.0/16`, `192.0.0.0/24`, `224.0.0.0/24`, `240.0.0.0/4`, `255.255.255.255/32`, `fe80::/10`, `fd00::/8`, `ff01::/16` to `ff05::/16` |

## 📤 Outputs

Public properties hold the created Pulumi resources (`organization`, `identityProvider`, `onboardingGroup`, `devicesPostureRules`, `ssoPolicy`, `deviceEnrollmentPolicy`, `devicePosturePolicy`, `defaultTunnelNetwork`, `tunnels`), each `undefined` when not created. `getOutputs()` returns:

| Property | Type | Notes |
|---|---|---|
| `organization` | `{ id, resourceName }` | when `organization` is set |
| `identityProvider` | `{ id, resourceName }` | when `enableAzIdentity` |
| `onboardingGroup` | `{ objectId, displayName }` | the Entra ID onboarding group, when `enableAzIdentity` |
| `deviceEnrollmentPolicy` | `{ id, resourceName }` | when `enableAzIdentity` |
| `defaultTunnelNetwork` | `{ id, resourceName }` | when `tunnels` is set |
| `tunnels` | `Record<string, { id, vaultSecretName }>` | keyed by tunnel name; `vaultSecretName` is `<name>-<tunnel>-token` |

## 🧱 What it creates

| Resource | Cloudflare type | Created when |
|---|---|---|
| `<name>-gateway-cert` | `cloudflare.ZeroTrustGatewayCertificate` | always |
| `<name>-gateway-cert-activation` | dynamic ([ZeroTrustGatewayCertificateActivation](zeroTrust/ZeroTrustGatewayCertificateActivation.md)) | always |
| `<name>-gateway-settings` | `cloudflare.ZeroTrustGatewaySettings` | always |
| `<name>-connectivity-settings` | dynamic ([ZeroTrustConnectivitySettings](zeroTrust/ZeroTrustConnectivitySettings.md)) | always |
| `<name>-gateway-logging` | `cloudflare.ZeroTrustGatewayLogging` | always |
| `<name>-devices-settings` | dynamic ([ZeroTrustDeviceSettings](zeroTrust/ZeroTrustDeviceSettings.md)) | always |
| `<name>-devices-default-profile` | `cloudflare.ZeroTrustDeviceDefaultProfile` | always |
| `<name>-org` | `cloudflare.ZeroTrustOrganization` | `organization` |
| `<org name>-cloudflare-idp` | Entra ID app registration (`@drunk-pulumi/azure-components`), redirect URI `https://<org name>.cloudflareaccess.com/cdn-cgi/access/callback` | `organization` + `enableAzIdentity` |
| `<name>-entraID-idp` | `cloudflare.ZeroTrustAccessIdentityProvider` (`azureAD`, PKCE, groups, SCIM with automatic updates and deprovisioning) | same |
| `<name>-sso-policy` | `cloudflare.ZeroTrustAccessPolicy` "Require SSO Policy" | same |
| `<name>-device-gateway-posture`, `<name>-device-warp-posture` | `cloudflare.ZeroTrustDevicePostureRule` | same |
| `<name>-intune-integration` | `cloudflare.ZeroTrustDevicePostureIntegration` (every 8h) | same + `enableDeviceIntuneIntegration` |
| `<name>-device-intune-posture` | `cloudflare.ZeroTrustDevicePostureRule` (compliant, checked every 60m) | same + `enableDeviceIntuneIntegration` |
| `<name>-device-posture-policy` | `cloudflare.ZeroTrustAccessPolicy` "Device Posture Policy" | `organization` + `enableAzIdentity` |
| `<name>-onboarding` | Entra ID group (`AzRole`) | same |
| `<name>-device-enrollment-policy` | `cloudflare.ZeroTrustAccessPolicy` "Device Enrollment Policy" | same |
| `<name>-access-warp` | dynamic ([ZeroTrustAccessWarp](zeroTrust/ZeroTrustAccessWarp.md)) | same |
| `<name>-default-network` | `cloudflare.ZeroTrustTunnelCloudflaredVirtualNetwork` (default network) | `tunnels` |
| `<name>-<tunnel>-tunnel-secret` | random password, 100 characters | each tunnel |
| `<name>-<tunnel>-tunnel` | `cloudflare.ZeroTrustTunnelCloudflared` | each tunnel |
| `<name>-<app>-private-app` | [ZeroTrustApplication](zeroTrust/ZeroTrustApplication.md) | each tunnel application |
| `<name>-<app>-group-policy` | `cloudflare.ZeroTrustAccessPolicy` | each application with `policies.groupIds` + `enableAzIdentity` |
| `<name>-<tunnel>-token` | Key Vault secret holding the tunnel token | each tunnel, when `vaultInfo` is set |
| `<name>-policies-import` | dynamic ([ZeroTrustPoliciesImport](zeroTrust/ZeroTrustPoliciesImport.md)) | `imports.gatewayRulesDirectory` |

`<app>` is the application name with spaces removed, in lower case.

## 🔐 Security and access

- **Tokens:** creates no Cloudflare API token. Each tunnel's run token is read from the Cloudflare API and stored in Key Vault when `vaultInfo` is set.
- **Secrets:** the tunnel secret is a generated 100-character password. The Entra ID app registration gets a client secret, passed to the identity provider and the Intune integration, and handed to `@drunk-pulumi/azure-components` with `vaultInfo`.
- **Access:** with `enableAzIdentity` it creates these `allow` policies, all for users who log in through the Entra ID identity provider:
  - **Require SSO Policy** — login through the Entra ID provider.
  - **Device Posture Policy** — every posture rule passes: Gateway, WARP, and Intune compliance when enabled.
  - **Device Enrollment Policy** — membership of the `<name>-onboarding` Entra ID group. It is the policy the WARP login settings use, with the Entra ID provider as the only allowed identity provider, so only that group can enroll devices.
  - **`<app>` Group Access Policy** — membership of every listed group, per application that sets `groupIds`.

  Applications get only the policies their `policies` block asks for. Without `enableAzIdentity` no policy exists, so `requiredSso`, `requiredDevicePosture` and `groupIds` add nothing.

## ⚠️ Gotchas and limits

- Gateway certificate, Gateway settings and logging, connectivity settings, device settings and the default device profile are created on every deployment, whatever options you pass. They are account-wide settings, so create one instance per account.
- `enableAzIdentity` without `organization` does nothing. `enableDeviceIntuneIntegration` without `enableAzIdentity` does nothing. No error is raised.
- `gatewaySettings` is spread inside the `settings` block, so `{ settings: {…} }` ends up as a nested `settings.settings` field instead of replacing the defaults.
- `localIncludesIpAddressSpaces` only acts on entries starting with `10.`, `172.` or `192.`; any other entry is ignored.
- The tunnel is replaced (deleted first) when its secret changes.
- Rule files in `gatewayRulesDirectory`: only `.json` files are read; a file without `name` is logged and skipped, and a missing folder logs a warning and imports nothing.
- The `tunnels[].vaultSecretName` output is built from the Pulumi names; it is also returned when no `vaultInfo` is set, and then no secret exists.

## 🔗 Reference

- Source: `src/CloudflareZeroTrustAccount.ts`
- Related: [CloudflareSetup](CloudflareSetup.md), [ZeroTrustApplication](zeroTrust/ZeroTrustApplication.md), [ZeroTrustPoliciesImport](zeroTrust/ZeroTrustPoliciesImport.md), [Common inputs](types.md)
