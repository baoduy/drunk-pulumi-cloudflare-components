# FirewallRuleset

Dynamic resource that writes the full rule list of one zone Ruleset Engine phase, such as WAF custom rules or rate limiting rules. Unlike the `@pulumi/cloudflare` `Ruleset` resource, it adopts the phase ruleset that already exists in the zone, and creates it only when it is missing.

```typescript
import { FirewallRulesetResource, ruleHelpers } from '@drunk-pulumi/cloudflare-components';
```

> **Status:** stable
> **Also created by:** `CloudflareZone` (`firewallRules`)

## 🚀 Quick start

```typescript
import { FirewallRulesetResource } from '@drunk-pulumi/cloudflare-components';

new FirewallRulesetResource('waf-custom', {
  zoneId: process.env.CLOUDFLARE_ZONE_ID!,
  phase: 'http_request_firewall_custom',
  rules: [
    { action: 'block', expression: '(http.request.uri.path contains "/wp-admin")', description: 'Block WordPress probes' },
  ],
});
```

## 🏭 Full example

The rule helpers build the `expression` (and `ratelimit`) of a rule; you add `action` and the rest.

```typescript
import { FirewallRulesetResource, ruleHelpers } from '@drunk-pulumi/cloudflare-components';

new FirewallRulesetResource('waf-custom', {
  zoneId: process.env.CLOUDFLARE_ZONE_ID!,
  phase: 'http_request_firewall_custom',
  description: 'WAF custom rules managed by Pulumi', // used only if the phase ruleset has to be created
  rules: [
    {
      // admin host: office IPs only
      ...ruleHelpers.allowsSpecificIPsRule('admin.example.com', ['203.0.113.10', '198.51.100.0/24']),
      action: 'block',
      description: 'admin: office IPs only',
    },
    {
      // webhooks: only the IPs in the account IP List "partner_ips"
      ...ruleHelpers.allowsIpListsRule('api.example.com', ['partner_ips'], {
        pathCondition: ruleHelpers.pathStartsWith('/hooks/'),
      }),
      action: 'block',
      description: 'webhooks: partner IPs only',
    },
  ],
});

new FirewallRulesetResource('rate-limits', {
  zoneId: process.env.CLOUDFLARE_ZONE_ID!,
  phase: 'http_ratelimit',
  rules: [
    {
      // brute-force guard: 20 login requests per minute per client IP
      ...ruleHelpers.rateLimitRule({ host: 'api.example.com', condition: ruleHelpers.pathStartsWith('/login'), requests: 20, period: 60 }),
      action: 'block',
      description: 'login: 20 req/min per IP',
    },
  ],
});
```

## 🧩 Through CloudflareZone

`CloudflareZone` creates one `FirewallRulesetResource` per `firewallRules` entry, named `<name>-rule-<phase>`, and fills `zoneId` itself. The rulesets wait for the zone's `ipLists`, so a rule can reference a list created in the same deploy.

```typescript
import { CloudflareZone, ruleHelpers } from '@drunk-pulumi/cloudflare-components';

new CloudflareZone('example', {
  ipLists: [{ name: 'partner_ips', items: [{ ip: '192.0.2.15', comment: 'Partner A' }] }],
  firewallRules: [{
    phase: 'http_request_firewall_custom',
    rules: [{
      ...ruleHelpers.allowsIpListsRule('api.example.com', ['partner_ips'], { pathCondition: ruleHelpers.pathStartsWith('/hooks/') }),
      action: 'block',
    }],
  }],
});
```

## 🔑 Prerequisites

| Needs | Value | Why |
|---|---|---|
| `CLOUDFLARE_API_TOKEN` | API token | every API call |
| `CLOUDFLARE_ZONE_ID` | zone id | the zone `CloudflareZone` passes as `zoneId` |
| `CLOUDFLARE_ACCOUNT_ID` | account id | not used here, but the package throws `Missing required Cloudflare environment variables.` on import when any of the three variables is missing |
| Token permission | `Zone · Zone WAF · Edit` | read, create and update the `http_request_firewall_custom` and `http_ratelimit` phase rulesets; other phases need the permission of their own product |

## ⚙️ Inputs

| Input | Type | Default | What it does |
|---|---|---|---|
| `phase` | Cloudflare ruleset phase, such as `'http_request_firewall_custom'` | — (required) | The zone phase whose rules this resource owns. |
| `rules` | Cloudflare ruleset rules (`RulesetCreateParams['rules']` of the `cloudflare` SDK) | — (required) | The complete rule list of the phase. |
| `zoneId` | `string` | — (needed, see Gotchas) | Zone of the ruleset. |
| `description` | `string` | — | Description given to the phase ruleset when this resource creates it. |

### Rule helpers (`ruleHelpers`)

Functions that return the matching part of a rule. Each result is spread into a rule next to `action`. The expressions below are printed by running the helpers.

| Helper | Returns |
|---|---|
| `allowsSpecificIPsRule(domain, ipAddresses, options?)` | An expression that matches requests to `domain` from any IP not in `ipAddresses`. With `options.pathCondition`, only requests that also match that condition. |
| `allowsIpListsRule(domain, listNames, options?)` | The same, with the allowed IPs taken from account IP Lists (`ip.src in $<name>`). |
| `rateLimitRule({ host?, condition?, requests, period, mitigationTimeout? })` | An expression plus a `ratelimit` block counted per client IP and Cloudflare colo. `mitigationTimeout` defaults to `period`. |
| `rateLimitsRule(path, allowsRequestPerSecond = 10)` | A zone-wide `rateLimitRule` on `path` (a `*` is appended when missing), over a 10-second window: `allowsRequestPerSecond × 10` requests. |
| `defaultRateLimitsRule(allowsRequestPerSecond = 10)` | `rateLimitsRule('/*', allowsRequestPerSecond)`. |
| `pathStartsWith(prefix)` | `starts_with(http.request.uri.path, "<prefix>")`, for `pathCondition` or `condition`. |

Examples:

```text
allowsSpecificIPsRule('api.example.com', ['203.0.113.10', '198.51.100.0/24'])
→ {"expression":"(not ip.src in {203.0.113.10 198.51.100.0/24} and http.host eq \"api.example.com\")"}

allowsSpecificIPsRule('api.example.com', ['203.0.113.10'], {pathCondition: pathStartsWith('/hooks/')})
→ {"expression":"(http.host eq \"api.example.com\" and starts_with(http.request.uri.path, \"/hooks/\") and not ip.src in {203.0.113.10})"}

allowsIpListsRule('api.example.com', ['office_ips', 'partner_ips'])
→ {"expression":"(not (ip.src in $office_ips or ip.src in $partner_ips) and http.host eq \"api.example.com\")"}

rateLimitRule({host: 'api.example.com', condition: pathStartsWith('/login'), requests: 20, period: 60})
→ {"expression":"(http.host eq \"api.example.com\" and starts_with(http.request.uri.path, \"/login\"))","ratelimit":{"characteristics":["ip.src","cf.colo.id"],"requests_to_origin":false,"requests_per_period":20,"period":60,"mitigation_timeout":60}}

rateLimitsRule('/api', 5)
→ {"expression":"(http.request.uri.path wildcard \"/api*\")","ratelimit":{"characteristics":["ip.src","cf.colo.id"],"requests_to_origin":false,"requests_per_period":50,"period":10,"mitigation_timeout":10}}
```

What the helpers throw, at preview time:

| Call | Result |
|---|---|
| `allowsSpecificIPsRule(domain, [])` | throws `allowsSpecificIPsRule("<domain>"): empty IP list would block every request to the host.` |
| `allowsIpListsRule(domain, [])` | throws `allowsIpListsRule("<domain>"): no IP list would block every request to the host.` |
| `allowsSpecificIPsRule` / `allowsIpListsRule` with an empty list and a `pathCondition` | no error: the IP clause is dropped, so the rule blocks that path for everyone |
| `rateLimitRule` with neither `host` nor `condition` | throws `rateLimitRule: needs a host or a condition; an empty expression matches nothing.` |

## 📤 Outputs

| Property | Type | Notes |
|---|---|---|
| `id` | `Output<string>` | Id of the phase ruleset |

The class declares no other output properties.

## 🧱 What it creates

| Resource | Cloudflare type | Created when |
|---|---|---|
| `<name>` | dynamic resource `drunk:cloudflare:FirewallRuleset:<name>` | always |
| phase ruleset (`kind: zone`, name `default`) | zone ruleset (Cloudflare SDK) | only when the zone has no ruleset for `phase` yet |

On create and on every update it fetches the phase ruleset (creating it when missing), then replaces the phase's rules with `rules`. On delete it writes an empty rule list.

## 🔐 Security and access

- **Tokens:** none created.
- **Secrets:** none of its own. A rule value you pass as a Pulumi secret stays a secret in the state.
- **Access:** enforces the `rules` you pass on every request to the zone. The helpers build block rules that leave only the listed IPs through; a wrong IP list locks those callers out.

## ⚠️ Gotchas and limits

- **The phase is owned whole.** Every deploy replaces the phase's full rule list: rules added in the dashboard are removed, and two `FirewallRulesetResource` on the same zone and phase overwrite each other.
- **Set `zoneId` when you use it standalone.** The ruleset lookup and creation use the `zoneId` input as given; only the final rules update falls back to `CLOUDFLARE_ZONE_ID`. Without `zoneId` the deploy fails with `You must provide either account_id or zone_id.` `CloudflareZone` always sets it.
- **Destroy keeps the ruleset.** It is emptied, not deleted.
- **`description` is written once.** It is used only when the ruleset is created; later changes to `description` never reach Cloudflare.
- **IP List names are plain strings.** `allowsIpListsRule` does not check that the lists exist; Cloudflare resolves `$name` at the edge. Create the lists in the same deploy, as `CloudflareZone` `ipLists` does.
- **No drift detection.** There is no `read` or `diff`: dashboard changes are only overwritten on the next deploy that changes this resource's inputs.

## 🔗 Reference

- Source: `src/services/FirewallRuleset.ts`, `src/services/ruleHelpers.ts`
- Related: [CloudflareZone](../CloudflareZone.md), [TurnstileComponent](TurnstileComponent.md), [Common inputs](../types.md)
