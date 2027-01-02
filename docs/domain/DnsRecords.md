# DnsRecords

Dynamic resource that upserts a list of DNS records in a zone through the Cloudflare REST API. Where the `@pulumi/cloudflare` `DnsRecord` resource fails on a record that already exists, this one takes the existing record over and updates it.

```typescript
import { domain } from '@drunk-pulumi/cloudflare-components'; // domain.DnsRecordsResource
```

> **Status:** stable
> **Also created by:** `CloudflareZone` (`dns`) | `ZeroTunnelRouteConfig` (one CNAME per host)

## 🚀 Quick start

```typescript
import { domain } from '@drunk-pulumi/cloudflare-components';

const dns = new domain.DnsRecordsResource('app-dns', {
  zoneId: process.env.CLOUDFLARE_ZONE_ID!,
  records: [{ type: 'A', name: 'app', content: '203.0.113.10' }],
});
```

## 🏭 Full example

```typescript
import { domain } from '@drunk-pulumi/cloudflare-components';

const dns = new domain.DnsRecordsResource('example-dns', {
  zoneId: process.env.CLOUDFLARE_ZONE_ID!,
  records: [
    { type: 'A', name: '@', content: '203.0.113.10', proxied: true, ttl: 1 },  // proxied: hides the origin IP
    { type: 'CNAME', name: 'www', content: 'example.com', proxied: true, ttl: 1 },
    { type: 'MX', name: '@', content: 'mail.example.com', priority: 10, ttl: 3600 },
    { type: 'TXT', name: '@', content: 'v=spf1 include:_spf.example.net -all', comment: 'SPF, owned by IT' },
  ],
});

export const recordIds = dns.recordIds;
```

## 🧩 Through CloudflareZone

`CloudflareZone` creates one `DnsRecordsResource` named `<name>-dns` and fills `zoneId` itself.

```typescript
import { CloudflareZone } from '@drunk-pulumi/cloudflare-components';

new CloudflareZone('example', {
  dns: {
    records: [{ type: 'A', name: 'app', content: '203.0.113.10', proxied: true }],
  },
});
```

[ZeroTunnelRouteConfig](../zeroTrust/ZeroTunnelRouteConfig.md) also creates one `DnsRecordsResource` per host: a proxied CNAME to `<tunnelId>.cfargotunnel.com`.

## 🔑 Prerequisites

| Needs | Value | Why |
|---|---|---|
| `CLOUDFLARE_API_TOKEN` | API token | every API call |
| `CLOUDFLARE_ZONE_ID` | zone id | the zone every request goes to (see Gotchas) |
| `CLOUDFLARE_ACCOUNT_ID` | account id | not used here, but the package throws `Missing required Cloudflare environment variables.` on import when any of the three variables is missing |
| `CLOUDFLARE_API_BASE_URL` | URL, optional | API base, `https://api.cloudflare.com/client/v4` by default |
| Token permission | `Zone · DNS · Edit` | list, create, update and delete DNS records |

## ⚙️ Inputs

| Input | Type | Default | What it does |
|---|---|---|---|
| `zoneId` | `string` | — (required) | Becomes the resource id. API calls use `CLOUDFLARE_ZONE_ID`, not this value. |
| `records` | `DnsRecordInput[]` | — (required) | The records this resource manages. |

`DnsRecordInput`:

| Field | Type | Default | What it does |
|---|---|---|---|
| `type` | `'A' \| 'AAAA' \| 'CNAME' \| 'TXT' \| 'MX' \| 'NS' \| 'SRV' \| 'CAA'` | — (required) | Record type. |
| `name` | `string` | — (required) | The first label of the record (`app` for `app.example.com`), or `@` for the zone apex. See Gotchas. |
| `content` | `string` | — (required) | Record value. Everything from the first `/` on is cut off, so `10.0.0.5/32` is sent as `10.0.0.5`. |
| `ttl` | `number` | `100` | TTL in seconds; `1` means automatic. `0` is treated as not set. |
| `proxied` | `boolean` | `false` | Route traffic through the Cloudflare proxy. |
| `priority` | `number` | — | Priority, for `MX` and `SRV`. |
| `comment` | `string` | — | Comment shown next to the record in the dashboard. |

## 📤 Outputs

| Property | Type | Notes |
|---|---|---|
| `id` | `Output<string>` | The `zoneId` input |
| `recordIds` | `Output<string[]>` | Cloudflare ids of the records that were written. A record whose write failed is missing from the list. |

## 🧱 What it creates

| Resource | Cloudflare type | Created when |
|---|---|---|
| `<name>` | dynamic resource `drunk:cloudflare:DnsRecords:<name>` | always |
| one DNS record per entry in `records` | DNS record (REST API) | always; an existing record with the same name and type is updated instead |

How a deploy runs:

1. **Create:** lists the zone's DNS records, then for each input record updates the existing record with the same first label and type, or creates a new one. When Cloudflare answers "identical record already exists", it lists the records again and updates the match.
2. **Update:** runs the same upsert with the new records, then deletes every record id from the previous deploy that is not in the new `recordIds`.
3. **Delete:** deletes every record in `recordIds`.

## 🔐 Security and access

- **Tokens:** none created.
- **Secrets:** none. `recordIds` and the inputs are stored in plain text in the state.
- **Access:** None — this component grants no access.

## ⚠️ Gotchas and limits

- **One zone per program.** The `zoneId` input is ignored for API calls: every request goes to the zone in `CLOUDFLARE_ZONE_ID`.
- **Taking over existing records.** A record that already exists in the zone with the same first label and type is updated and added to `recordIds`, so `pulumi destroy` deletes it too, even though Pulumi did not create it.
- **Name matching uses the first label only.** An existing `a.b.example.com` is matched as `a`, and a full name such as `app.example.com` in `name` never matches an existing record, so a new record is created, or Cloudflare refuses the duplicate.
- **Two records with the same name and type.** Several `A` or `TXT` records on one name all match the first existing record of that name and type, so each entry overwrites the one before it instead of adding a record.
- **`/` in `content` is cut.** A `TXT` value that contains `/` (a DKIM key, for example) is truncated at the first `/`.
- **Write errors are swallowed.** A failed create or update is logged with `console.warn` and the deploy goes on; the record is left out of `recordIds`. Failed deletes on update and destroy are logged the same way and never fail the deploy. A failed listing of records is ignored too: the zone is treated as empty.
- **No drift detection.** There is no `read` or `diff`: a record changed in the dashboard is only corrected on the next deploy that changes this resource's inputs.

## 🔗 Reference

- Source: `src/domain/DnsRecords.ts`; the REST calls go through `src/helpers/domainHelper.ts`
- Related: [CloudflareZone](../CloudflareZone.md), [ZeroTunnelRouteConfig](../zeroTrust/ZeroTunnelRouteConfig.md), [Common inputs](../types.md)
