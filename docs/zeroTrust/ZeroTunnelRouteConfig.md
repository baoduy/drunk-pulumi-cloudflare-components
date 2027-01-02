# ZeroTunnelRouteConfig

Routes public hostnames through a Cloudflare Tunnel: for each host it writes a proxied CNAME to the tunnel, and it writes the tunnel's whole ingress configuration in one `cloudflare.ZeroTrustTunnelCloudflaredConfig`, ending with a catch-all `404`. It builds each ingress service URL from the protocol, address and port, filling in a default port per protocol.

```typescript
import { zeroTrust } from '@drunk-pulumi/cloudflare-components'; // zeroTrust.ZeroTunnelRouteConfig
```

> **Status:** stable
> **Also created by:** `ZeroTrustApplication` (`publicHostNames`, `anonymousHostNames`), and so by `CloudflareZeroTrustAccount` (`tunnels[].applications[]`)

## 🚀 Quick start

```typescript
import { zeroTrust } from '@drunk-pulumi/cloudflare-components';

new zeroTrust.ZeroTunnelRouteConfig('web', {
  tunnelId: 'tunnel-id',
  hosts: [{ fqdn: 'www.example.com', protocol: 'http', ipAddress: '10.0.1.30' }],
});
```

## 🏭 Full example

```typescript
import * as pulumi from '@pulumi/pulumi';
import { zeroTrust } from '@drunk-pulumi/cloudflare-components';

const config = new pulumi.Config();

// This component replaces the tunnel's whole ingress configuration:
// list every public host of the tunnel here, not only the new one.
new zeroTrust.ZeroTunnelRouteConfig('edge', {
  tunnelId: config.require('tunnelId'),
  hosts: [
    {
      fqdn: 'www.example.com',
      protocol: 'https',
      ipAddress: '10.0.1.30',
      port: 8443,
      passThroughHostHeader: true, // the origin's TLS certificate is checked against www.example.com
      ignoreSslValidation: true, // origin uses a self-signed certificate
    },
    { fqdn: 'docs.example.com', protocol: 'http', ipAddress: '10.0.1.31', path: '^/public/' },
  ],
});
```

These hosts carry no authentication. To put Cloudflare Access in front of them, use [ZeroTrustApplication](ZeroTrustApplication.md) `publicHostNames` instead, which creates this component for you.

## 🧩 Through ZeroTrustApplication

`ZeroTrustApplication` creates one `ZeroTunnelRouteConfig` named `<application name>-public-routes`, with its `publicHostNames` and `anonymousHostNames` in one `hosts` list and its own `tunnelId`.

```typescript
import { zeroTrust } from '@drunk-pulumi/cloudflare-components';

new zeroTrust.ZeroTrustApplication('grafana', {
  name: 'Grafana',
  tunnelId: 'tunnel-id',
  publicHostNames: [{ fqdn: 'grafana.example.com', protocol: 'http', ipAddress: '10.0.1.10', port: 3000 }],
  anonymousHostNames: [{ fqdn: 'status.example.com', protocol: 'http', ipAddress: '10.0.1.20' }],
  policies: ['access-policy-id'],
});
```

## 🔑 Prerequisites

| Needs | Value | Why |
|---|---|---|
| `CLOUDFLARE_API_TOKEN` | API token | every API call |
| `CLOUDFLARE_ACCOUNT_ID` | account id | the tunnel configuration is written in this account |
| `CLOUDFLARE_ZONE_ID` | zone id | every CNAME record is written in this zone |
| Token permission | `Account · Cloudflare Tunnel · Edit` | the tunnel configuration |
| Token permission | `Zone · DNS · Edit` | the CNAME records |

## ⚙️ Inputs

Only the inputs this component adds. Shared inputs are on the [Common inputs](../types.md) page.

| Input | Type | Default | What it does |
|---|---|---|---|
| `hosts` | [`PublicHostNameArgs`](#publichostnameargs)`[]` | — | Every hostname the tunnel serves. An empty list creates nothing. |
| `tunnelId` | `Input<string>` | — | Tunnel that receives the ingress configuration and that each CNAME points to. |

### `PublicHostNameArgs`

One public hostname. Also used by `ZeroTrustApplication` `publicHostNames` and `anonymousHostNames`.

| Field | Type | Default | What it does |
|---|---|---|---|
| `fqdn` | `string` | — | Hostname of the ingress rule. Its first label is the name of the CNAME record. |
| `protocol` | `'http' \| 'https' \| 'tcp' \| 'udp'` | — | Scheme of the origin service URL. |
| `ipAddress` | `string` | — | Origin address. Anything after a `/` is dropped, so `10.0.1.30/32` becomes `10.0.1.30`. |
| `port` | `number` | `80` for `http`, `443` for `https`, `22` for `tcp`, `53` for `udp` | Origin port. |
| `path` | `string` | — | Path of the ingress rule. |
| `passThroughHostHeader` | `boolean` | — | When `true`, sets the origin server name to `fqdn`. |
| `ignoreSslValidation` | `boolean` | `false` | Turns off TLS verification of the origin (`noTlsVerify`). |

The origin service URL is `<protocol>://<ipAddress>:<port>`.

## 📤 Outputs

None — `getOutputs()` returns `{}`.

## 🧱 What it creates

| Resource | Cloudflare type | Created when |
|---|---|---|
| `<name>-dns-<fqdn>` | `DnsRecordsResource` (dynamic resource) | once per host: a proxied `CNAME` named after the first label of `fqdn`, pointing to `<tunnelId>.cfargotunnel.com` |
| `<name>-public-routes` | `cloudflare.ZeroTrustTunnelCloudflaredConfig` | `hosts` is not empty: one ingress rule per host, in list order, then `http_status:404` for everything else |

The DNS records use the [DnsRecords](../domain/DnsRecords.md) dynamic resource. When a record with the same first label and type already exists in the zone, it is updated instead of created, and it is deleted with the component.

## 🔐 Security and access

- **Tokens:** none — this component creates no API token.
- **Secrets:** none.
- **Access:** None — this component grants no access. It enforces no authentication either: every host is reachable from the internet unless an Access application covers it.

## ⚠️ Gotchas and limits

- **It owns the whole tunnel configuration.** Cloudflare keeps one configuration document per tunnel and this component replaces it. Ingress rules added in the dashboard, or by a second `ZeroTunnelRouteConfig` on the same tunnel, are overwritten on the next deployment.
- **The CNAME uses the first label only, in one zone.** The record goes to the `CLOUDFLARE_ZONE_ID` zone whatever the domain of `fqdn`. `app.dev.example.com` creates a record named `app`, not `app.dev`.
- **A failed DNS write does not fail the deployment.** The DNS resource logs a warning and carries on, so check the record when a hostname does not resolve.

## 🔗 Reference

- Source: `src/zeroTrust/ZeroTunnelRouteConfig.ts`
- Related: [ZeroTrustApplication](ZeroTrustApplication.md), [DnsRecords](../domain/DnsRecords.md)
