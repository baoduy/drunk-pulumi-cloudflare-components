# CloudflareZone

`CloudflareZone` manages one Cloudflare zone (domain): its DNS records, a Turnstile widget, account IP Lists and the zone's Ruleset Engine rules (WAF custom rules, transforms, rate limits).

Every block is optional. Leave a block out and nothing is created for it. The component adds **no defaults of its own** today: a zone gets only the rules you write.

Source: [`src/CloudflareZone.ts`](../src/CloudflareZone.ts)

---

## 1. Prerequisites

The zone and account come from environment variables, not from the args:

| Variable | Used for |
|---|---|
| `CLOUDFLARE_API_TOKEN` | Every API call |
| `CLOUDFLARE_ACCOUNT_ID` | IP Lists, Turnstile |
| `CLOUDFLARE_ZONE_ID` | DNS records, rulesets |

Because the zone id is read from `CLOUDFLARE_ZONE_ID`, **a single Pulumi program manages one zone**. Two `CloudflareZone` instances in one program both act on that same zone.

The API token needs these permissions: Zone › DNS › Edit, Zone › Zone WAF › Edit, Zone › Config Rules / Transform Rules › Edit (for the transform phases), Account › Account Filter Lists › Edit, and Account › Turnstile › Edit.

---

## 2. Args at a glance

```ts
interface CloudflareZoneArgs {
  ipLists?: IpListArgs[];                 // account IP Lists the rules reference as $name
  dns?: { records: DnsRecordInput[] };    // DNS records to upsert
  turnstile?: { name: string; config: WidgetCreateParams };
  firewallRules?: Array<{                 // one entry per Ruleset Engine phase
    phase: Phase;                         // e.g. 'http_request_firewall_custom'
    rules: Rule[];                        // values may be pulumi.Input / Output
    description?: string;
  }>;
}
```

Resources created, by Pulumi name:

| Block | Resource | Name |
|---|---|---|
| `dns` | `DnsRecordsResource` (dynamic) | `<name>-dns` |
| `turnstile` | `TurnstileResource` (dynamic) | `<name>-turnstile` |
| `ipLists[i]` | `cloudflare.List` | `<name>-list-<list name>` |
| `firewallRules[i]` | `FirewallRulesetResource` (dynamic) | `<name>-rule-<phase>` |

`getOutputs()` returns `{}`, so the component exposes no outputs today, including the Turnstile site key and secret.

---

## 3. Minimal example

```ts
import { CloudflareZone } from '@drunk-pulumi/cloudflare-components';

export const zone = new CloudflareZone('example', {
  dns: {
    records: [
      { type: 'A', name: 'www', content: '203.0.113.10', proxied: true },
    ],
  },
});
```

---

## 4. DNS records

```ts
new CloudflareZone('example', {
  dns: {
    records: [
      // Wildcard to a private IP: not proxied, so it resolves to the IP itself.
      { type: 'A', name: '*', ttl: 1000, proxied: false, content: '10.0.0.4' },
      // Proxied: traffic goes through Cloudflare, so the WAF rules below apply.
      { type: 'A', name: 'api', proxied: true, content: '203.0.113.10' },
      // Apex record: use '@'. TXT content keeps its quotes.
      { type: 'TXT', name: '@', content: '"verification-token"', comment: 'Domain verification' },
      { type: 'MX', name: '@', content: 'mail.example.com', priority: 10 },
    ],
  },
});
```

| Field | Default | Note |
|---|---|---|
| `type` | — | `A`, `AAAA`, `CNAME`, `TXT`, `MX`, `NS`, `SRV`, `CAA` |
| `name` | — | Sub-domain label only (`api`, `*`), or `@` for the apex |
| `content` | — | Anything after a `/` is stripped, so a CIDR such as `10.0.0.4/32` becomes `10.0.0.4` |
| `ttl` | `100` | Ignored by Cloudflare when `proxied: true` |
| `proxied` | `false` | **WAF rules only apply to proxied records** |
| `priority` | — | MX / SRV |
| `comment` | — | Shown in the dashboard |

**How it behaves**

- **Upsert:** an existing record with the same name and type is updated instead of duplicated.
- **Removal:** a record you delete from `records` is deleted from Cloudflare on the next `up`. Only records this resource created or adopted are touched; records made by hand stay.
- **Name matching** compares only the first label (`api.example.com` → `api`). Multi-level names such as `a.b` are not matched, so they get created again instead of updated.
- **Failed upserts are logged with `console.warn` and do not fail the deployment.** Check the `up` output.

---

## 5. Turnstile

```ts
new CloudflareZone('example', {
  turnstile: {
    name: 'example-turnstile',
    config: {
      domains: ['example.com'],
      mode: 'managed',            // 'managed' | 'non-interactive' | 'invisible'
    },
  },
});
```

`config` is Cloudflare's `WidgetCreateParams` without `account_id` and `name`.

---

## 6. IP Lists

An IP List is an account-level set of IPs that rules reference as `ip.src in $name`. Use one instead of a literal `{1.1.1.1 2.2.2.2}` set, because each IP can carry a comment naming its owner, and the dashboard shows it.

```ts
new CloudflareZone('example', {
  ipLists: [
    {
      name: 'office_egress',                 // ^[a-z0-9_]{1,50}$ only
      description: 'Office egress IPs',
      items: [
        { ip: '198.51.100.7', comment: 'HQ (primary ISP)' },
        { ip: '198.51.100.0/28', comment: 'HQ (backup range)' },
      ],
    },
  ],
});
```

- **Pulumi overwrites the items on every deploy:** edit them in code, never in the dashboard.
- Lists are account-wide. Two zones in the same account cannot both create a list with the same name.
- The ruleset resources wait for the lists (`dependsOn`). Pulumi cannot see the dependency on its own, because `$name` is just text inside an expression.

---

## 7. Firewall rules (Ruleset Engine)

Each `firewallRules` entry manages **one phase** of the zone. Rules are Cloudflare's raw `RulesetCreateParams['rules']` shape (snake_case, exactly as the API takes them).

### 7.1 How a phase is owned (read this first)

`FirewallRulesetResource` **replaces every rule in its phase** on each deploy (`PUT /rulesets/phases/<phase>/entrypoint`). As a result:

- Rules added to that phase in the dashboard are erased on the next `up`.
- **Two entries for the same phase overwrite each other**, and both would get the same Pulumi name (`<name>-rule-<phase>`). Put every rule for a phase in a single entry.
- Deleting the entry (or the stack) empties the phase (`rules: []`). It does not delete the ruleset.
- Rules run **top to bottom**. A `block` stops evaluation, and a `skip` only affects rules after it.

### 7.2 Phases you will use

| Phase | Purpose | Typical actions |
|---|---|---|
| `http_request_firewall_custom` | WAF custom rules | `block`, `managed_challenge`, `js_challenge`, `skip`, `log` |
| `http_ratelimit` | Rate limiting | `block`, `managed_challenge` (+ `ratelimit`) |
| `http_request_late_transform` | Modify request headers after the WAF | `rewrite` |
| `http_request_transform` | Rewrite URL / query before the WAF | `rewrite` |
| `http_response_headers_transform` | Modify response headers | `rewrite` |

### 7.3 Custom WAF rules

```ts
import { CloudflareZone, ruleHelpers } from '@drunk-pulumi/cloudflare-components';

new CloudflareZone('example', {
  ipLists: [{ name: 'office_egress', items: [{ ip: '198.51.100.7', comment: 'HQ' }] }],
  firewallRules: [
    {
      phase: 'http_request_firewall_custom',
      rules: [
        // Block Tor and unknown networks (country T1 = Tor, XX = unknown).
        {
          action: 'block',
          enabled: true,
          description: 'Block Tor and unknown networks',
          expression: '(ip.src.country in {"T1" "XX"}) or (ip.src.continent eq "T1")',
        },
        // admin.example.com: only the office IP List may reach it.
        {
          action: 'block',
          enabled: true,
          description: 'Allow admin - IP list: office_egress',
          ...ruleHelpers.allowsIpListsRule('admin.example.com', ['office_egress']),
        },
        // api.example.com/internal/*: office only, but keep /internal/health open for probes.
        {
          action: 'block',
          enabled: true,
          description: 'Allow /internal - IP list: office_egress',
          ...ruleHelpers.allowsIpListsRule('api.example.com', ['office_egress'], {
            pathCondition: `${ruleHelpers.pathStartsWith('/internal/')} and http.request.uri.path ne "/internal/health"`,
          }),
        },
        // Challenge instead of block for a whole country.
        {
          action: 'managed_challenge',
          enabled: true,
          description: 'Challenge traffic from XY',
          expression: '(ip.src.country eq "XY")',
        },
      ],
    },
  ],
});
```

### 7.4 Rate limiting

```ts
firewallRules: [
  {
    phase: 'http_ratelimit',
    rules: [
      {
        description: 'API - 100/min per client IP',
        action: 'block',
        enabled: true,
        ...ruleHelpers.rateLimitRule({ host: 'api.example.com', requests: 100, period: 60 }),
      },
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
```

The allowed `period` values and the number of rate-limit rules depend on the zone's plan.

### 7.5 Request header transform (with a secret)

Rule values accept `pulumi.Input`, so an `Output` such as a generated secret can go straight in:

```ts
import * as random from '@pulumi/random';

const edgeSecret = new random.RandomPassword('edge-secret', { length: 48, special: false });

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
          headers: {
            // 'set' overwrites, so a client cannot send its own copy.
            'X-Edge-Secret': { operation: 'set', value: edgeSecret.result },
          },
        },
      },
    ],
  },
],
```

### 7.6 `ruleHelpers` reference

| Helper | Returns | Behaviour |
|---|---|---|
| `allowsIpListsRule(host, listNames, { pathCondition? })` | `{ expression }` | Matches requests to `host` (optionally only `pathCondition`) **not** in any of the lists. Use with `action: 'block'`. No lists + no path → **throws** (it would block the whole host). No lists + path → blocks that path for everyone. |
| `allowsSpecificIPsRule(host, ips, { pathCondition? })` | `{ expression }` | Same, with a literal IP set instead of lists. |
| `rateLimitRule({ host?, condition?, requests, period, mitigationTimeout? })` | `{ expression, ratelimit }` | Counts per `ip.src` + `cf.colo.id`. Needs a host or a condition. |
| `rateLimitsRule(pathWildcard, rps = 10)` | `{ expression, ratelimit }` | Zone-wide, 10 s window. Kept for older callers. |
| `defaultRateLimitsRule(rps = 10)` | `{ expression, ratelimit }` | `rateLimitsRule('/*', rps)`. |
| `pathStartsWith(prefix)` | `string` | `starts_with(http.request.uri.path, "<prefix>")`, for `pathCondition`. |

> Cloudflare compares deployed rules by their expression text. Changing a helper's output, even only its clause order, rewrites every live ruleset that uses it. `src/services/__tests__/ruleHelpers.check.ts` pins the current strings.

---

## 8. Full example

```ts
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
      { type: 'A', name: 'api', proxied: true, content: '203.0.113.10' },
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
          action: 'block',
          enabled: true,
          description: 'Allow admin - IP list: office_egress',
          ...ruleHelpers.allowsIpListsRule(`admin.${domain}`, ['office_egress']),
        },
        {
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

---

## 9. Proposed: default security rules (for review)

Today every zone has to repeat the same baseline rules. The proposal is a set of default rules that `CloudflareZone` puts **at the top** of the `http_request_firewall_custom` phase.

Why it cannot be a separate component: the defaults must live in the same phase as the caller's custom rules, and that phase has a single owner (see 7.1). A second resource writing to it would erase the other's rules on every deploy. The defaults therefore have to be merged into the same rule list.

### 9.1 Proposed API (draft)

```ts
new CloudflareZone('example', {
  // Omit (or true) = all defaults on; false = off; object = toggle individual rules.
  defaultSecurityRules: { blockTorAndUnknown: true },
  firewallRules: [
    { phase: 'http_request_firewall_custom', rules: [/* your rules, run after the defaults */] },
  ],
});
```

If the caller passes no `http_request_firewall_custom` entry, the component creates one that holds only the defaults.

### 9.2 Default rules

| # | Key | Action | Expression | Why |
|---|---|---|---|---|
| 1 | `blockTorAndUnknown` | `block` | `(ip.src.country in {"T1" "XX"}) or (ip.src.continent eq "T1")` | Tor exit nodes (`T1`) and unknown networks (`XX`) carry no legitimate traffic for this platform. |
| 2 | _to be added_ | | | |

### 9.3 Open questions

- **On by default or opt-in?** On by default follows the library's "secure by default" rule, but the next deploy of every existing zone changes its live ruleset.
- **Per-host exceptions:** should a default rule be able to skip some hosts (for example a public status page)?
- **Action per rule:** fixed `block`, or overridable (`managed_challenge`, `log`) so a new rule can be tried in `log` first?
