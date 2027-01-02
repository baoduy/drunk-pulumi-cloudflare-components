# ZeroTrustPoliciesImport

Dynamic resource that creates or updates Zero Trust Gateway rules. It splits each rule into one Gateway rule per filter (`DNS Block Games`, `HTTP Block Games`), matches existing rules by name so a second run updates instead of duplicating, and numbers their precedence in list order.

```typescript
import { zeroTrust } from '@drunk-pulumi/cloudflare-components'; // zeroTrust.ZeroTrustPoliciesImportResource
```

> **Status:** stable
> **Also created by:** `CloudflareZeroTrustAccount` (`imports.gatewayRulesDirectory`)

## 🚀 Quick start

```typescript
import { zeroTrust } from '@drunk-pulumi/cloudflare-components';

new zeroTrust.ZeroTrustPoliciesImportResource('gateway-rules', {
  accountId: process.env.CLOUDFLARE_ACCOUNT_ID!,
  gatewayRules: [
    { name: 'Block Games', action: 'block', filters: ['dns'], traffic: 'any(dns.content_category[*] in {9})', enabled: true },
  ],
});
```

This creates one Gateway rule named `DNS Block Games`.

## 🏭 Full example

```typescript
import { zeroTrust } from '@drunk-pulumi/cloudflare-components';

new zeroTrust.ZeroTrustPoliciesImportResource('gateway-rules', {
  accountId: process.env.CLOUDFLARE_ACCOUNT_ID!,
  startPrecedence: 10000,
  namePrefix: '[pulumi]', // marks the rules this stack manages in the dashboard
  gatewayRules: [
    {
      name: 'Block Games',
      action: 'block',
      filters: ['dns', 'http'], // two rules: "[pulumi] DNS Block Games" and "[pulumi] HTTP Block Games"
      traffic: 'any(dns.content_category[*] in {9})',
      enabled: true,
    },
    {
      name: 'Allow Company Apps',
      action: 'allow',
      filters: ['http'],
      traffic: 'http.request.host in {"app.example.com"}',
      enabled: true,
    },
  ],
});
```

The three rules get precedence `10000`, `10001` and `10002`.

## 🧩 Through CloudflareZeroTrustAccount

Set `imports.gatewayRulesDirectory` and the account creates `<name>-policies-import` from the JSON files in that folder; `imports.gatewayRuleNamePrefix` becomes `namePrefix`. `startPrecedence` is left at its default.

```typescript
import { CloudflareZeroTrustAccount } from '@drunk-pulumi/cloudflare-components';

new CloudflareZeroTrustAccount('corp', {
  imports: {
    gatewayRulesDirectory: './gateway-rules',
    gatewayRuleNamePrefix: '[pulumi]',
  },
});
```

How the account reads the folder:

- Every `.json` file is one rule; other files are skipped. A missing folder logs a warning and imports no rule.
- A file that holds a Cloudflare API response is unwrapped: its `result` is the rule. So a rule saved from the API works as is.
- `id` is removed. When the rule has `traffic`, `conditions` is removed too.
- A file that is not valid JSON or has no `name` logs an error and is skipped; the deployment goes on.

## 🔑 Prerequisites

| Needs | Value | Why |
|---|---|---|
| `CLOUDFLARE_API_TOKEN` | API token | the Cloudflare SDK client is built with this token |
| `CLOUDFLARE_ACCOUNT_ID` | account id | used when `accountId` is empty |
| `CLOUDFLARE_ZONE_ID` | id | not read by this resource, but the package throws at import when it is empty |
| Token permission | `Account · Zero Trust · Edit` | `zeroTrust.gateway.rules.list`, `.create`, `.update` and `.delete` |

## ⚙️ Inputs

Only the inputs this component adds. Shared inputs are on the [Common inputs](../types.md) page.

| Input | Type | Default | What it does |
|---|---|---|---|
| `accountId` | `string` | `CLOUDFLARE_ACCOUNT_ID` | Account that holds the Gateway rules. |
| `gatewayRules` | `Omit<Cloudflare.ZeroTrust.Gateway.RuleCreateParams, 'account_id'>[]` | — | Rules in the Cloudflare SDK's create shape. Each filter of a rule becomes its own Gateway rule. An empty list creates nothing. |
| `startPrecedence` | `number` | `5000000` | Precedence of the first Gateway rule; each next one gets one more. |
| `namePrefix` | `string` | — | Put in front of every rule name, e.g. `[pulumi]` → `[pulumi] DNS Block Games`. |

Each Gateway rule is named `<FILTER> <rule name>`, the filter in upper case, with `namePrefix` and a space in front when set.

## 📤 Outputs

| Property | Type | Notes |
|---|---|---|
| `accountId` | `Output<string>` | the account used |
| `recordIds` | `Output<string[]>` | ids of the Gateway rules created or updated by the last run |

## 🧱 What it creates

| Resource | Cloudflare type | Created when |
|---|---|---|
| `<name>` | dynamic resource `drunk:cloudflare:ZeroTrustPoliciesImport:<name>` | always |
| Gateway rule `<FILTER> <rule name>` | Zero Trust Gateway rule, through the Cloudflare SDK | once per filter of each rule, when no rule of that name exists |

On every create and update, the resource lists the account's Gateway rules once, then for each rule and filter:

1. It looks for an existing rule with the full name, then with the name without `namePrefix`, ignoring case.
2. Found: it updates that rule with your values, the full name and the next precedence, but keeps the rule's current filters.
3. Not found: it creates the rule with that one filter.

An error while creating or updating a rule stops the run with `Error processing policy "<rule name>": <error>`.

On destroy, it deletes every rule in `recordIds`.

## 🔐 Security and access

- **Tokens:** none — this resource creates no API token.
- **Secrets:** none.
- **Access:** the Gateway rules allow, block or inspect your users' traffic, as their `action` says.

## ⚠️ Gotchas and limits

- **It adopts rules by name.** An existing rule whose name matches is taken over and overwritten, even one made in the dashboard, and it is deleted on destroy.
- **Filters of an existing rule never change.** Cloudflare does not allow it, so the resource keeps the current filters when it updates.
- **A rule with no `filters` creates nothing.**
- **Removed rules stay in Cloudflare.** An update runs the create steps with the new list only: a rule you remove from `gatewayRules` is not deleted, and its id drops out of `recordIds`, so destroy does not delete it either.
- **A failed delete stops the destroy.** The first rule that cannot be deleted fails the destroy, and the rules after it are not tried.
- **Adding `namePrefix` renames.** Because the unprefixed name also matches, adding a prefix renames the existing rules instead of creating copies.

## 🔗 Reference

- Source: `src/zeroTrust/ZeroTrustPoliciesImport.ts`
- Related: [CloudflareZeroTrustAccount](../CloudflareZeroTrustAccount.md)
