# OriginCert

Dynamic resource that reads the Origin CA certificates of a domain's zone and exposes the first one as outputs. It creates, renews and deletes nothing.

```typescript
import { domain } from '@drunk-pulumi/cloudflare-components'; // domain.OriginCertResource
```

> **Status:** stable
> **Also created by:** standalone only

## 🚀 Quick start

```typescript
import { domain } from '@drunk-pulumi/cloudflare-components';

const cert = new domain.OriginCertResource('example-origin-cert', { domain: 'example.com' });

export const originCert = cert.certificate;
```

## 🏭 Full example

`domain` is the only input, so the full example only adds the other outputs.

```typescript
import { domain } from '@drunk-pulumi/cloudflare-components';

const cert = new domain.OriginCertResource('example-origin-cert', { domain: 'example.com' });

export const originCert = cert.certificate;   // PEM certificate, no private key
export const originExpiry = cert.expires_on;
export const originHosts = cert.hostnames;
```

## 🔑 Prerequisites

| Needs | Value | Why |
|---|---|---|
| `CLOUDFLARE_API_TOKEN` | API token | every API call |
| `CLOUDFLARE_ACCOUNT_ID` / `CLOUDFLARE_ZONE_ID` | id | not used here, but the package throws `Missing required Cloudflare environment variables.` on import when any of the three variables is missing |
| Token permission | `Zone · Zone · Read` | find the zone by the `domain` name |
| Token permission | `Zone · SSL and Certificates · Read` | list the zone's Origin CA certificates |
| An Origin CA certificate | created outside Pulumi | this resource only reads it |

## ⚙️ Inputs

| Input | Type | Default | What it does |
|---|---|---|---|
| `domain` | `string` | — (required) | Zone name to look up, such as `example.com`. |

## 📤 Outputs

| Property | Type | Notes |
|---|---|---|
| `certificate` | `Output<string \| undefined>` | PEM certificate; `undefined` when the zone has none |
| `expires_on` | `Output<string \| undefined>` | Expiry date as Cloudflare returns it |
| `hostnames` | `Output<string[]>` | Hostnames the certificate covers |

The outputs hold the certificate only, never a private key: keep the key from when the certificate was issued.

## 🧱 What it creates

| Resource | Cloudflare type | Created when |
|---|---|---|
| `<name>` | dynamic resource `drunk:cloudflare:OriginCertProvider:<name>` | always |

No Cloudflare object is created. On create and on every update it:

1. finds the zone whose name matches `domain`, and throws `No zone found for domain <domain>` when there is none;
2. lists the zone's Origin CA certificates;
3. returns the first certificate, or empty outputs when the list is empty.

The resource id is a hash of the Pulumi resource name, so it stays the same across deploys.

## 🔐 Security and access

- **Tokens:** none created.
- **Secrets:** none. `certificate` is stored in plain text in the state; wrap it with `pulumi.secret()` if you pass it on.
- **Access:** None — this component grants no access.

## ⚠️ Gotchas and limits

- **Nothing is created.** When the zone has no Origin CA certificate the log says `No origin cert found for domain <domain>, creating one...`, but nothing is created: the outputs are empty.
- **First certificate wins.** The certificates are not filtered by hostname: with several Origin CA certificates in the zone, the first one Cloudflare lists is returned, whatever its hostnames.
- **Read on change only.** There is no `read` or `diff`: the certificate is fetched again only when the inputs change, so a renewed certificate shows up after the next update, not on `pulumi refresh`.
- **Destroy is a no-op** in Cloudflare: removing the resource only drops it from the state.

## 🔗 Reference

- Source: `src/domain/certificates/OriginCert.ts`; the Cloudflare calls go through `CfDomainClient` in `src/domain/CloudflareClient.ts`
- Related: [DnsRecords](../DnsRecords.md), [Common inputs](../../types.md)
