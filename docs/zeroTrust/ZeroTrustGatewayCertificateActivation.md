# ZeroTrustGatewayCertificateActivation

Dynamic resource that activates a Zero Trust Gateway certificate and reports its binding status. It reads the certificate first and skips the activation call when the certificate is already `available`.

```typescript
import { zeroTrust } from '@drunk-pulumi/cloudflare-components'; // zeroTrust.ZeroTrustGatewayCertificateActivationResource
```

> **Status:** stable
> **Also created by:** `CloudflareZeroTrustAccount` (always)

## 🚀 Quick start

```typescript
import { zeroTrust } from '@drunk-pulumi/cloudflare-components';

new zeroTrust.ZeroTrustGatewayCertificateActivationResource('gateway-cert', {
  accountId: process.env.CLOUDFLARE_ACCOUNT_ID!,
  certificateId: 'certificate-id',
});
```

## 🏭 Full example

A Cloudflare-managed Gateway certificate and its activation, as `CloudflareZeroTrustAccount` creates them.

```typescript
import * as cf from '@pulumi/cloudflare';
import { zeroTrust } from '@drunk-pulumi/cloudflare-components';

const cert = new cf.ZeroTrustGatewayCertificate('gateway-cert', {
  accountId: process.env.CLOUDFLARE_ACCOUNT_ID!,
  activate: true,
  validityPeriodDays: 1825,
});

const activation = new zeroTrust.ZeroTrustGatewayCertificateActivationResource(
  'gateway-cert-activation',
  { accountId: process.env.CLOUDFLARE_ACCOUNT_ID!, certificateId: cert.id },
  { dependsOn: cert },
);

export const certificateStatus = activation.status;
```

## 🧩 Through CloudflareZeroTrustAccount

Every `CloudflareZeroTrustAccount` creates a `cloudflare.ZeroTrustGatewayCertificate` named `<name>-gateway-cert` (`activate: true`, valid 1825 days), then `<name>-gateway-cert-activation` for it, and sets that certificate in the Gateway settings. The account has no input to change the certificate.

```typescript
import { CloudflareZeroTrustAccount } from '@drunk-pulumi/cloudflare-components';

new CloudflareZeroTrustAccount('corp', {});
```

## 🔑 Prerequisites

| Needs | Value | Why |
|---|---|---|
| `CLOUDFLARE_API_TOKEN` | API token | the Cloudflare SDK client is built with this token |
| `CLOUDFLARE_ACCOUNT_ID` / `CLOUDFLARE_ZONE_ID` | id | not read by this resource, but the package throws at import when either is empty |
| Token permission | `Account · Zero Trust · Edit` | `zeroTrust.gateway.certificates.get` and `.activate` |

## ⚙️ Inputs

Only the inputs this component adds. Shared inputs are on the [Common inputs](../types.md) page.

| Input | Type | Default | What it does |
|---|---|---|---|
| `accountId` | `string` | — | Account that holds the certificate. |
| `certificateId` | `string` | — | Id of the Gateway certificate to activate. |

## 📤 Outputs

| Property | Type | Notes |
|---|---|---|
| `certificateId` | `Output<string>` | the input, echoed |
| `status` | `Output` | binding status at create time: `pending_deployment`, `available`, `pending_deletion` or `inactive` |

The resource id is `<name>-<certificateId>` when the certificate was already `available`, and `<name>` when the resource activated it.

## 🧱 What it creates

| Resource | Cloudflare type | Created when |
|---|---|---|
| `<name>` | dynamic resource `drunk:cloudflare:ZeroTrustGatewayCertificateActivation:<name>` | always; it activates an existing certificate, it creates no Cloudflare object |

## 🔐 Security and access

- **Tokens:** none — this resource creates no API token.
- **Secrets:** none.
- **Access:** None — this component grants no access.

## ⚠️ Gotchas and limits

- **Applied once, at create.** A change of `accountId` or `certificateId` is detected, but the resource has no update step: the new certificate is recorded in the Pulumi state and is not activated. Replace the resource (for example with `pulumi up --replace <urn>`) to activate another certificate.
- **`status` is not refreshed.** It is the status read or returned at create time and stays so in the state.
- **Not undone on destroy.** The resource has no delete step: destroying it leaves the certificate active.

## 🔗 Reference

- Source: `src/zeroTrust/ZeroTrustGatewayCertificateActivation.ts`
- Related: [CloudflareZeroTrustAccount](../CloudflareZeroTrustAccount.md)
