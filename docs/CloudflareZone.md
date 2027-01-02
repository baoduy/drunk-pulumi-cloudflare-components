# CloudflareZone

Manages one Cloudflare zone (domain): its DNS records, a Turnstile widget, account IP Lists and the zone's Ruleset Engine rules (WAF custom rules, transforms, rate limits). Every block is optional and the component adds **no defaults of its own**: a zone gets only the records and rules you write.

```typescript
import { CloudflareZone } from '@drunk-pulumi/cloudflare-components';
```

> **Status:** stable
> **Also created by:** `CloudflareSetup` (`zone`)

## 🚀 Quick start

```typescript
import { CloudflareZone } from '@drunk-pulumi/cloudflare-components';

export const zone = new CloudflareZone('example', {
  dns: {
    records: [{ type: 'A', name: 'www', content: '203.0.113.10', proxied: true }],
  },
});
```

## 🏭 Full example

```typescript
import { CloudflareZone, ruleHelpers } from '@drunk-pulumi/cloudflare-components';

const domain = 'example.com';
const apiHost = `api.${domain}`;

export const zone = new CloudflareZone('example', {
  ipLists: [
    { name: 'office_egress', description: 'Office egress', items: [{ ip: '198.51.100.7', comment: 'HQ' }] },
    { name: 'partner_acme', description: 'ACME webhooks', items: [{ ip: '192.0.2.50', comment: 'ACME' }] },
  ],
  dns: {
    records: [
      { type: 'A', name: 'api', proxied: true, content: '203.0.113.10' }, // proxied: the WAF rules below apply
      { type: 'A', name: 'admin', proxied: true, content: '203.0.113.11' },
    ],
  },
  turnstile: { name: 'example-turnstile', config: { domains: [domain], mode: 'managed' } },
  firewallRules: [
    {
      phase: 'http_request_firewall_custom',
      rules: [
        {
          action: 'block',
          enabled: true,
          description: 'Block Tor and unknown networks',
          expression: '(ip.src.country in {"T1" "XX"}) or (ip.src.continent eq "T1")',
        },
        {
          // admin host: only the office IP List may reach it
          action: 'block',
          enabled: true,
          description: 'Allow admin - IP list: office_egress',
          ...ruleHelpers.allowsIpListsRule(`admin.${domain}`, ['office_egress']),
        },
        {
          // ACME webhook path: only the partner's IPs
          action: 'block',
          enabled: true,
          description: 'Allow ACME hooks - IP list: partner_acme',
          ...ruleHelpers.allowsIpListsRule(apiHost, ['partner_acme'], {
            pathCondition: ruleHelpers.pathStartsWith('/hooks/acme/'),
          }),
        },
      ],
    },
    {
      phase: 'http_ratelimit',
      rules: [
        {
          description: 'API - 100/min per client IP',
          action: 'block',
          enabled: true,
          ...ruleHelpers.rateLimitRule({ host: apiHost, requests: 100, period: 60 }),
        },
      ],
    },
  ],
});
```

### DNS records

```typescript
import { CloudflareZone } from '@drunk-pulumi/cloudflare-components';

new CloudflareZone('example', {
  dns: {
    records: [
      // Wildcard to a private IP: not proxied, so it resolves to the IP itself.
      { type: 'A', name: '*', ttl: 1000, proxied: false, content: '10.0.0.4' },
      // Apex record: use '@'. TXT content keeps its quotes.
      { type: 'TXT', name: '@', content: '"verification-token"', comment: 'Domain verification' },
      { type: 'MX', name: '@', content: 'mail.example.com', priority: 10 },
    ],
  },
});
```

### Rate limiting

```typescript
import { CloudflareZone, ruleHelpers } from '@drunk-pulumi/cloudflare-components';

new CloudflareZone('example', {
  firewallRules: [
    {
      phase: 'http_ratelimit',
      rules: [
        {
          description: 'Webhooks - 60/min per client IP',
          action: 'block',
          enabled: true,
          ...ruleHelpers.rateLimitRule({
            host: 'api.example.com',
            condition: ruleHelpers.pathStartsWith('/hooks/'),
            requests: 60,
            period: 60,
          }),
        },
      ],
    },
  ],
});
```

The allowed `period` values and the number of rate-limit rules depend on the zone's plan.

### Request header transform with a secret

Rule values accept `pulumi.Input`, so an `Output` such as a generated secret can go straight in:

```typescript
import * as random from '@pulumi/random';
import { CloudflareZone } from '@drunk-pulumi/cloudflare-components';

const edgeSecret = new random.RandomPassword('edge-secret', { length: 48, special: false });

new CloudflareZone('example', {
  firewallRules: [
    {
      // Runs after the WAF: only requests that passed the custom rules get the header.
      phase: 'http_request_late_transform',
      rules: [
        {
          action: 'rewrite',
          enabled: true,
          description: 'Stamp X-Edge-Secret so the origin can verify the request came through Cloudflare',
          expression: '(http.host eq "api.example.com")',
          action_parameters: {
            // 'set' overwrites, so a client cannot send its own copy.
            headers: { 'X-Edge-Secret': { operation: 'set', value: edgeSecret.result } },
          },
        },
      ],
    },
  ],
});
```

## 🧩 Through CloudflareSetup

```typescript
import { CloudflareSetup } from '@drunk-pulumi/cloudflare-components';

new CloudflareSetup('drunk-prod', {
  zone: { dns: { records: [{ type: 'A', name: 'api', content: '203.0.113.10', proxied: true }] } },
});
```

## 🔑 Prerequisites

| Needs | Value | Why |
|---|---|---|
| `CLOUDFLARE_API_TOKEN` | API token | every API call |
| `CLOUDFLARE_ACCOUNT_ID` | id | IP Lists, Turnstile |
| `CLOUDFLARE_ZONE_ID` | id | DNS records, rulesets: this is the zone the component manages |
| Token permission | Zone · DNS · Edit | `dns` |
| Token permission | Zone · Zone WAF · Edit, plus Config Rules / Transform Rules · Edit for the transform phases | `firewallRules` |
| Token permission | Account · Account Filter Lists · Edit | `ipLists` |
| Token permission | Account · Turnstile · Edit | `turnstile` |

Because the zone id comes from `CLOUDFLARE_ZONE_ID`, **one Pulumi program manages one zone**. Two `CloudflareZone` instances in one program both act on that same zone.

## ⚙️ Inputs

| Input | Type | Default | What it does |
|---|---|---|---|
| `dns.records` | `DnsRecordInput[]` | — | DNS records to create or update. See [DnsRecords](domain/DnsRecords.md). |
| `turnstile.name` | `string` | — | Widget name. |
| `turnstile.config` | Cloudflare `WidgetCreateParams` without `account_id` and `name` | — | Widget settings, e.g. `domains`, `mode` (`'managed' \| 'non-interactive' \| 'invisible'`). See [TurnstileComponent](services/TurnstileComponent.md). |
| `ipLists[].name` | `string` | — | List name, referenced in rules as `$name`. Lowercase letters, digits and underscores only. |
| `ipLists[].description` | `string` | — | Shown in the dashboard. |
| `ipLists[].items` | `{ ip: string; comment?: string }[]` | — | IPs or CIDRs; `comment` is the owner note shown next to the IP. |
| `firewallRules[].phase` | Ruleset Engine phase | — | The phase this entry owns, e.g. `http_request_firewall_custom`. A plain value, not an `Output`. |
| `firewallRules[].rules` | Cloudflare `RulesetCreateParams['rules']` | — | The rules, in the API's snake_case shape; values may be `pulumi.Input`. See [FirewallRuleset](services/FirewallRuleset.md). |
| `firewallRules[].description` | `string` | — | Ruleset description, used when the phase ruleset is first created. |

### DNS record fields

| Field | Default | Note |
|---|---|---|
| `type` | — | `A`, `AAAA`, `CNAME`, `TXT`, `MX`, `NS`, `SRV`, `CAA` |
| `name` | — | Sub-domain label only (`api`, `*`), or `@` for the apex |
| `content` | — | Anything after a `/` is stripped, so a CIDR such as `10.0.0.4/32` becomes `10.0.0.4` |
| `ttl` | `100` | Ignored by Cloudflare when `proxied: true` |
| `proxied` | `false` | **WAF rules only apply to proxied records** |
| `priority` | — | MX / SRV |
| `comment` | — | Shown in the dashboard |

### Phases you will use

| Phase | Purpose | Typical actions |
|---|---|---|
| `http_request_firewall_custom` | WAF custom rules | `block`, `managed_challenge`, `js_challenge`, `skip`, `log` |
| `http_ratelimit` | Rate limiting | `block`, `managed_challenge` (+ `ratelimit`) |
| `http_request_late_transform` | Modify request headers after the WAF | `rewrite` |
| `http_request_transform` | Rewrite URL / query before the WAF | `rewrite` |
| `http_response_headers_transform` | Modify response headers | `rewrite` |

### `ruleHelpers`

`ruleHelpers` is exported from the package root and builds the `expression` (and `ratelimit`) part of a rule.

| Helper | Returns | Behaviour |
|---|---|---|
| `allowsIpListsRule(host, listNames, { pathCondition? })` | `{ expression }` | Matches requests to `host` (optionally only `pathCondition`) **not** in any of the lists. Use with `action: 'block'`. No lists and no path → **throws** (it would block the whole host). No lists with a path → blocks that path for everyone. |
| `allowsSpecificIPsRule(host, ips, { pathCondition? })` | `{ expression }` | Same, with a literal IP set instead of lists. |
| `rateLimitRule({ host?, condition?, requests, period, mitigationTimeout? })` | `{ expression, ratelimit }` | Counts per `ip.src` + `cf.colo.id`; `mitigationTimeout` defaults to `period`. Needs a host or a condition, else throws. |
| `rateLimitsRule(pathWildcard, rps = 10)` | `{ expression, ratelimit }` | Zone-wide, 10 s window. Kept for older callers. |
| `defaultRateLimitsRule(rps = 10)` | `{ expression, ratelimit }` | `rateLimitsRule('/*', rps)`. |
| `pathStartsWith(prefix)` | `string` | `starts_with(http.request.uri.path, "<prefix>")`, for `pathCondition`. |

Cloudflare compares deployed rules by their expression text. Changing a helper's output, even only its clause order, rewrites every live ruleset that uses it; `src/services/__tests__/ruleHelpers.check.ts` pins the current strings.

## 📤 Outputs

`getOutputs()` returns `{}`: the component exposes no outputs, including the Turnstile site key and secret.

## 🧱 What it creates

| Resource | Cloudflare type | Created when |
|---|---|---|
| `<name>-dns` | dynamic ([DnsRecords](domain/DnsRecords.md)) | `dns` |
| `<name>-turnstile` | dynamic ([TurnstileComponent](services/TurnstileComponent.md)) | `turnstile` |
| `<name>-list-<list name>` | `cloudflare.List` (`kind: 'ip'`) | each `ipLists` entry |
| `<name>-rule-<phase>` | dynamic ([FirewallRuleset](services/FirewallRuleset.md)) | each `firewallRules` entry; waits for the IP Lists |

## 🔐 Security and access

- **Tokens:** none.
- **Secrets:** the Turnstile site key and secret are stored as Pulumi secrets on the Turnstile resource; the component does not expose them. The account and zone ids are Pulumi secrets.
- **Access:** the firewall rules and IP Lists you declare decide who reaches the zone. The component adds no rule of its own.

## ⚠️ Gotchas and limits

**DNS**

- **Upsert:** an existing record with the same name and type is updated instead of duplicated.
- **Removal:** a record you delete from `records` is deleted from Cloudflare on the next `up`. Only records this resource created or adopted are touched; records made by hand stay.
- **Name matching** compares only the first label (`api.example.com` → `api`). Multi-level names such as `a.b` are not matched, so they are created again instead of updated.
- **Failed upserts are logged with `console.warn` and do not fail the deployment.** Check the `up` output.

**IP Lists**

- **Pulumi overwrites the items on every deploy:** edit them in code, never in the dashboard.
- Lists are account-wide. Two zones in the same account cannot both create a list with the same name.
- The rulesets wait for the lists (`dependsOn`): Pulumi cannot see the dependency on its own, because `$name` is text inside an expression. That `dependsOn` replaces any `dependsOn` passed in the component's options instead of adding to it.

**Firewall rules: one owner per phase**

- Each entry **replaces every rule in its phase** on each deploy, so rules added to that phase in the dashboard are erased on the next `up`.
- Put every rule for a phase in a single entry: two entries for the same phase get the same Pulumi name (`<name>-rule-<phase>`) and would overwrite each other.
- Deleting the entry (or the stack) empties the phase (`rules: []`). It does not delete the ruleset.
- Rules run **top to bottom**. A `block` stops evaluation, and a `skip` only affects rules after it.

## 🔗 Reference

- Source: `src/CloudflareZone.ts`
- Related: [DnsRecords](domain/DnsRecords.md), [FirewallRuleset](services/FirewallRuleset.md), [TurnstileComponent](services/TurnstileComponent.md), [CloudflareSetup](CloudflareSetup.md), [Common inputs](types.md)
