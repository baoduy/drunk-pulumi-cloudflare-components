# Common inputs

The inputs and environment variables several components share. Component pages link here instead of repeating them.

```typescript
// Not exported on their own: they come in through each component's Args type.
import { CloudflareSetup } from '@drunk-pulumi/cloudflare-components';
```

## 🌍 Environment variables

The package reads these when it is first imported. It throws `Missing required Cloudflare environment variables.` when any of the first three is missing, whichever components you use.

| Variable | Required | Used for |
|---|---|---|
| `CLOUDFLARE_API_TOKEN` | yes | Authenticates every Cloudflare API call the package makes itself (dynamic resources). |
| `CLOUDFLARE_ACCOUNT_ID` | yes | The account of every account-level resource: Zero Trust, tunnels, Turnstile, IP Lists, API tokens. |
| `CLOUDFLARE_ZONE_ID` | yes | The zone of every zone-level resource: DNS records, rulesets. One program manages one zone. |
| `CLOUDFLARE_API_BASE_URL` | no | Base URL for the package's direct REST calls (DNS records, WARP login settings, tunnel tokens). Default `https://api.cloudflare.com/client/v4`. The Cloudflare SDK client and the `@pulumi/cloudflare` provider do not use it. |

Components built on the package's base class take the account and zone from these variables, not from their inputs, and hold them as Pulumi secrets. The resources of `@pulumi/cloudflare` the components create use the provider configuration of your stack as usual.

## 🏗️ Constructor arguments

Every component is created as `new <Component>(name, args, opts?)`:

| Argument | Type | What it does |
|---|---|---|
| `name` | `string` | Pulumi name of the component. Child resources are named `<name>-<part>`, so keep it unique in the stack. |
| `args` | the component's `Args` type | Its inputs, described on its page. |
| `opts` | `pulumi.ComponentResourceOptions` (components) or `pulumi.CustomResourceOptions` (dynamic resources) | Standard Pulumi options; components pass them on to most of their children. |

Component types are registered as `drunk:cloudflare:<Type>`.

## ⚙️ Shared inputs

| Input | Type | Default | Used by | What it does |
|---|---|---|---|---|
| `vaultInfo` | `{ resourceName: Input<string>; resourceGroupName: Input<string>; id: Input<string> }` | — | [CloudflareSetup](CloudflareSetup.md), [CloudflareZeroTrustAccount](CloudflareZeroTrustAccount.md) | The Azure Key Vault that receives the secrets a component produces (read-only token, tunnel tokens, Entra ID app secret). Secrets are written with `VaultSecret` from `@drunk-pulumi/azure-components`. Without it those secrets are not stored, and `CloudflareSetup` refuses a read-only token. |
| `accountId` | `string` | `CLOUDFLARE_ACCOUNT_ID` for Turnstile; required elsewhere | the dynamic resources under [zeroTrust](index.md#zerotrust), [TurnstileComponent](services/TurnstileComponent.md) | Cloudflare account id. The entry points fill it in from the environment. |
| `zoneId` | `string` | required for DNS; `CLOUDFLARE_ZONE_ID` for rulesets | [DnsRecords](domain/DnsRecords.md), [FirewallRuleset](services/FirewallRuleset.md) | Cloudflare zone id. `CloudflareZone` fills it in from the environment. |
| `tunnelId` | `Input<string>` | — | [ZeroTrustApplication](zeroTrust/ZeroTrustApplication.md), [ZeroTunnelRouteConfig](zeroTrust/ZeroTunnelRouteConfig.md) | The Cloudflare tunnel the routes go through. `CloudflareZeroTrustAccount` fills it in for its tunnels' applications. |

### Inputs and Outputs

The dynamic resources (`DnsRecords`, `FirewallRuleset`, `TurnstileComponent` and the `zeroTrust` resources) accept a `pulumi.Input` at every level of their args, so any value can be an `Output` of another resource. `CloudflareZone` passes that through for `firewallRules` (except `phase`, which must be a plain value).

## 🔗 Reference

- Source: `src/types.ts`, `src/base/BaseComponent.ts`, `src/base/BaseProvider.ts`, `src/base/helpers.ts`
- Related: [Documentation Index](index.md)
