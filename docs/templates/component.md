# <ComponentName>

<One sentence: the Cloudflare resource(s) it creates, and what it adds on top of the raw `@pulumi/cloudflare` provider or the Cloudflare API (defaults, imports, guards…).>

```typescript
import { <ComponentName> } from '@drunk-pulumi/cloudflare-components';
// or, for a namespaced export: import { zeroTrust } from '@drunk-pulumi/cloudflare-components';
```

> **Status:** stable | deprecated — use [<Replacement>](../<folder>/<Replacement>.md) instead
> **Also created by:** `CloudflareSetup` (`<input>`) | `CloudflareZone` (`<input>`) | `CloudflareZeroTrustAccount` (`<input>`) | standalone only

## 🚀 Quick start

The smallest set of inputs that works against a real account or zone.

```typescript
import { <ComponentName> } from '@drunk-pulumi/cloudflare-components';

const x = new <ComponentName>('<name>', {
  // only the inputs that are required
});
```

## 🏭 Full example

A realistic configuration with every block that is worth setting. Add a comment on each line that exists for safety (locked-down access, protected resources, expiry).

```typescript
const x = new <ComponentName>('<name>', {
  // …
});
```

## 🧩 Through CloudflareSetup / CloudflareZone / CloudflareZeroTrustAccount

_Omit this section when the component is standalone only._

```typescript
new CloudflareZone('my-zone', {
  <input>: { /* same inputs as above */ },
});
```

## 🔑 Prerequisites

| Needs | Value | Why |
|---|---|---|
| `CLOUDFLARE_API_TOKEN` | API token | every API call |
| `CLOUDFLARE_ACCOUNT_ID` / `CLOUDFLARE_ZONE_ID` | id | only the ones this component reads |
| Token permission | `<Account or Zone> · <Permission> · <Read or Edit>` | what the component calls |

## ⚙️ Inputs

Only the inputs this component adds. Shared inputs are on the [Common inputs](../types.md) page.

| Input | Type | Default | What it does |
|---|---|---|---|
| `…` | `string` | — | … |

## 📤 Outputs

What the component exposes (`getOutputs()` or its public properties).

| Property | Type | Notes |
|---|---|---|
| `id` | `Output<string>` | Cloudflare id |

## 🧱 What it creates

| Resource | Cloudflare type | Created when |
|---|---|---|
| `<name>` | `cloudflare:<Type>` or dynamic resource | always |

## 🔐 Security and access

- **Tokens:** which API tokens it creates, their permissions and expiry.
- **Secrets:** which outputs are Pulumi secrets.
- **Access:** which Zero Trust policies, groups or rules it grants or enforces. Otherwise write "None — this component grants no access".

## ⚠️ Gotchas and limits

- Behaviour that surprises a reader: silent no-ops, ignored inputs, things not deleted on destroy, imports of existing objects, Cloudflare plan limits.

## 🔗 Reference

- Source: `src/<folder>/<File>.ts`
- Related: [<Other>](../<folder>/<Other>.md)
