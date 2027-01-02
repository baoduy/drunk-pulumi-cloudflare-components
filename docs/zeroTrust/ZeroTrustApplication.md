# ZeroTrustApplication

Creates a self-hosted Zero Trust Access application and everything that routes traffic to it through one Cloudflare Tunnel: tunnel ingress and DNS for public hostnames, tunnel routes for private IP ranges and hostname routes for private hostnames. Its destinations are built from your host lists, so you never write them by hand.

```typescript
import { zeroTrust } from '@drunk-pulumi/cloudflare-components'; // zeroTrust.ZeroTrustApplication
```

> **Status:** stable
> **Also created by:** `CloudflareZeroTrustAccount` (`tunnels[].applications[]`)

## 🚀 Quick start

One public hostname behind Cloudflare Access, served by an existing tunnel.

```typescript
import { zeroTrust } from '@drunk-pulumi/cloudflare-components';

const app = new zeroTrust.ZeroTrustApplication('grafana', {
  name: 'Grafana',
  tunnelId: 'tunnel-id',
  publicHostNames: [{ fqdn: 'grafana.example.com', protocol: 'http', ipAddress: '10.0.1.10', port: 3000 }],
  policies: ['access-policy-id'],
});
```

## 🏭 Full example

```typescript
import * as pulumi from '@pulumi/pulumi';
import { zeroTrust } from '@drunk-pulumi/cloudflare-components';

const config = new pulumi.Config();

const app = new zeroTrust.ZeroTrustApplication('internal-tools', {
  name: 'Internal tools',
  tunnelId: config.require('tunnelId'),
  virtualNetworkId: config.require('virtualNetworkId'), // the private IP route lands in this network
  policies: [config.require('ssoPolicyId')], // every Access destination is gated by this policy
  info: {
    sessionDuration: '8h',
    appLauncherVisible: true,
  },
  publicHostNames: [
    { fqdn: 'grafana.example.com', protocol: 'https', ipAddress: '10.0.1.10', port: 3000, ignoreSslValidation: true },
  ],
  // reachable by anyone on the internet: no Access policy applies
  anonymousHostNames: [{ fqdn: 'status.example.com', protocol: 'http', ipAddress: '10.0.1.20' }],
  privateHostNames: [{ fqdn: 'db.internal.example.com', port: 5432 }],
  privateIpAddresses: [{ cidr: '10.0.2.0/24', port: 22, protocol: 'tcp' }],
});

export const appId = app.appId;
```

## 🧩 Through CloudflareZeroTrustAccount

Each entry of a tunnel's `applications` becomes one `ZeroTrustApplication`. The account fills in `tunnelId` (the tunnel it creates), `virtualNetworkId` (the account's default tunnel network) and `policies`, which it builds from the `policies` flags below instead of taking policy ids.

```typescript
import { CloudflareZeroTrustAccount } from '@drunk-pulumi/cloudflare-components';

new CloudflareZeroTrustAccount('corp', {
  organization: { name: 'corp' },
  enableAzIdentity: true,
  tunnels: [
    {
      name: 'office',
      applications: [
        {
          name: 'Internal tools',
          publicHostNames: [{ fqdn: 'grafana.example.com', protocol: 'http', ipAddress: '10.0.1.10', port: 3000 }],
          policies: { requiredSso: true, requiredDevicePosture: true, groupIds: ['entra-group-object-id'] },
        },
      ],
    },
  ],
});
```

| `policies` flag | Adds to the application |
|---|---|
| `requiredSso` | the account's SSO policy, when the account created one |
| `requiredDevicePosture` | the account's device posture policy, when the account created one |
| `groupIds` | a new `<name> Group Access Policy` (allow) that requires membership of each Azure AD group, when the account has an identity provider |

The application's Pulumi name is `<account name>-<application name without spaces, lower case>-private-app`.

## 🔑 Prerequisites

| Needs | Value | Why |
|---|---|---|
| `CLOUDFLARE_API_TOKEN` | API token | every API call |
| `CLOUDFLARE_ACCOUNT_ID` | account id | the Access application and the tunnel routes are created in this account |
| `CLOUDFLARE_ZONE_ID` | zone id | the DNS records of public and anonymous hostnames are written in this zone |
| Token permission | `Account · Access: Apps and Policies · Edit` | the Access application |
| Token permission | `Account · Cloudflare Tunnel · Edit` | tunnel configuration, IP routes and hostname routes |
| Token permission | `Zone · DNS · Edit` | the CNAME record of each public and anonymous hostname |

The package reads all three environment variables when it is imported and throws `Missing required Cloudflare environment variables.` when any of them is empty.

## ⚙️ Inputs

Only the inputs this component adds. Shared inputs are on the [Common inputs](../types.md) page.

| Input | Type | Default | What it does |
|---|---|---|---|
| `name` | `string` | — | Name of the Access application in Cloudflare. |
| `tunnelId` | `Input<string>` | — | Tunnel that serves every host and route of this application. |
| `publicHostNames` | [`PublicHostNameArgs`](ZeroTunnelRouteConfig.md#publichostnameargs)`[]` | — | Internet hostnames that require Cloudflare Access. Each gets a tunnel ingress entry, a proxied CNAME and a `public` Access destination. |
| `anonymousHostNames` | [`PublicHostNameArgs`](ZeroTunnelRouteConfig.md#publichostnameargs)`[]` | — | Internet hostnames with **no** authentication. Each gets a tunnel ingress entry and a proxied CNAME, but no Access destination. |
| `privateHostNames` | `{ fqdn: string; port: number }[]` | — | Hostnames reached only through WARP. Each gets a tunnel hostname route and a `private` Access destination on that port. |
| `privateIpAddresses` | `{ cidr: string; port: number; protocol?: 'tcp' \| 'udp' }[]` | `protocol: 'tcp'` | IP ranges reached only through WARP. Each gets a tunnel route for the CIDR and a `private` Access destination on that port and protocol. |
| `virtualNetworkId` | `Input<string>` | — | Virtual network of the private IP routes. Not used by hostname routes. |
| `policies` | `Input<string>[]` | — | Ids of the Access policies attached to the application. |
| `info` | `Partial<cloudflare.ZeroTrustAccessApplicationArgs>` | see below | Any other application setting, except `accountId`, `name`, `destinations`, `policies`, `saasApp`, `scimConfig`, `zoneId` and `type`. |

Defaults the component sets on the application, which `info` can override:

| Setting | Default |
|---|---|
| `allowAuthenticateViaWarp` | `true` when `policies` has at least one id, else `false` |
| `autoRedirectToIdentity` | `true` when `policies` has at least one id, else `false` |
| `allowIframe` | `false` |

`type` is always `self_hosted`.

## 📤 Outputs

| Property | Type | Notes |
|---|---|---|
| `appId` | `Output<string> \| undefined` | Id of the Access application. `undefined` when only `anonymousHostNames` are given, because no application is created then. |

`getOutputs()` returns `{ appId }`.

## 🧱 What it creates

| Resource | Cloudflare type | Created when |
|---|---|---|
| `<name>` | `cloudflare.ZeroTrustAccessApplication` | at least one public hostname, private hostname or private IP range is given |
| `<name>-public-routes` | [`ZeroTunnelRouteConfig`](ZeroTunnelRouteConfig.md) | at least one public or anonymous hostname is given; it holds both lists |
| `<name>-private-route-<cidr>` | `cloudflare.ZeroTrustTunnelCloudflaredRoute` | once per `privateIpAddresses` entry |
| `<name>-private-host-<fqdn>` | `cloudflare.ZeroTrustNetworkHostnameRoute` | once per `privateHostNames` entry |

The routes depend on the application, so they are created after it.

The constructor throws `At least one publicHostNames, anonymousHostNames, privateHostNames, or privateIpAddresses must be provided.` when all four lists are empty or missing.

## 🔐 Security and access

- **Tokens:** none — this component creates no API token.
- **Secrets:** none of its outputs is a secret. The account id it reads from `CLOUDFLARE_ACCOUNT_ID` is wrapped as a Pulumi secret.
- **Access:** the application is gated only by the policies in `policies`. With no policy id, the application is created with no policy. Hosts in `anonymousHostNames` are open to anyone on the internet.

## ⚠️ Gotchas and limits

- **One application per tunnel for public hosts.** A tunnel holds a single configuration document, and the `ZeroTunnelRouteConfig` of each application replaces it whole. Two applications with public or anonymous hosts on the same tunnel overwrite each other's ingress: the last one deployed wins. This is why public and anonymous hosts of one application share one route config.
- **DNS goes to one zone.** Every CNAME is written in the `CLOUDFLARE_ZONE_ID` zone, named after the first label of the hostname only. See [ZeroTunnelRouteConfig](ZeroTunnelRouteConfig.md).
- **The hostname route ignores the port.** The `port` of a `privateHostNames` entry only sets the Access destination; the tunnel hostname route has no port.
- **Only anonymous hosts → no application.** `appId` is `undefined`, and no Access policy protects those hosts.

## 🔗 Reference

- Source: `src/zeroTrust/ZeroTrustApplication.ts`
- Related: [ZeroTunnelRouteConfig](ZeroTunnelRouteConfig.md), [CloudflareZeroTrustAccount](../CloudflareZeroTrustAccount.md)
