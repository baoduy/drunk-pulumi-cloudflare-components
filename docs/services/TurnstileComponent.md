# TurnstileComponent

Dynamic resource that creates a Cloudflare Turnstile widget and returns its site key and secret as Pulumi secrets, ready to hand to the application that renders and verifies the widget.

```typescript
import { TurnstileResource } from '@drunk-pulumi/cloudflare-components';
```

> **Status:** stable
> **Also created by:** `CloudflareZone` (`turnstile`)

## 🚀 Quick start

```typescript
import { TurnstileResource } from '@drunk-pulumi/cloudflare-components';

const turnstile = new TurnstileResource('signup-turnstile', {
  name: 'signup-form',
  config: { domains: ['example.com'], mode: 'managed' },
});

export const siteKey = turnstile.siteKey;
export const secret = turnstile.secret;
```

## 🏭 Full example

```typescript
import { TurnstileResource } from '@drunk-pulumi/cloudflare-components';

const turnstile = new TurnstileResource('login-turnstile', {
  name: 'login-form',
  accountId: process.env.CLOUDFLARE_ACCOUNT_ID!, // changing it replaces the widget
  config: {
    domains: ['example.com', 'www.example.com'], // the widget only works on these hosts
    mode: 'invisible',
    bot_fight_mode: false,
    region: 'world',
  },
});

export const loginSiteKey = turnstile.siteKey;
export const loginSecret = turnstile.secret; // stored encrypted in the state
```

## 🧩 Through CloudflareZone

`CloudflareZone` creates one `TurnstileResource` named `<name>-turnstile` and fills `accountId` from `CLOUDFLARE_ACCOUNT_ID`.

```typescript
import { CloudflareZone } from '@drunk-pulumi/cloudflare-components';

new CloudflareZone('example', {
  turnstile: { name: 'signup-form', config: { domains: ['example.com'], mode: 'managed' } },
});
```

`CloudflareZone` returns no outputs, so the site key and secret of a widget made this way are not available to your program. Create the `TurnstileResource` yourself when you need them.

## 🔑 Prerequisites

| Needs | Value | Why |
|---|---|---|
| `CLOUDFLARE_API_TOKEN` | API token | every API call |
| `CLOUDFLARE_ACCOUNT_ID` | account id | the account when `accountId` is not set |
| `CLOUDFLARE_ZONE_ID` | zone id | not used here, but the package throws `Missing required Cloudflare environment variables.` on import when any of the three variables is missing |
| Token permission | `Account · Turnstile · Edit` | create, update and delete widgets |

## ⚙️ Inputs

| Input | Type | Default | What it does |
|---|---|---|---|
| `name` | `string` | — (required) | Widget name shown in the dashboard. |
| `accountId` | `string` | `CLOUDFLARE_ACCOUNT_ID` | Account that owns the widget. Changing it replaces the widget. |
| `config` | `WidgetCreateParams` of the `cloudflare` SDK, without `account_id` and `name` | — (required) | The widget settings: `domains` and `mode` are required; `bot_fight_mode`, `clearance_level`, `ephemeral_id`, `offlabel` and `region` are optional. |

## 📤 Outputs

| Property | Type | Notes |
|---|---|---|
| `id` | `Output<string>` | The widget name Cloudflare returned |
| `accountId` | `Output<string>` | Account that owns the widget |
| `siteKey` | `Output<string>` | Public key for the page that renders the widget; a Pulumi secret |
| `secret` | `Output<string>` | Key the server uses to verify a token; a Pulumi secret |

## 🧱 What it creates

| Resource | Cloudflare type | Created when |
|---|---|---|
| `<name>` | dynamic resource `drunk:cloudflare:Turnstile:<name>` | always |
| Turnstile widget | Turnstile widget (Cloudflare SDK) | always |

An update edits the widget in place, found by its site key. Only a change of `accountId` replaces it: the old widget is deleted first, then the new one is created.

## 🔐 Security and access

- **Tokens:** none created.
- **Secrets:** `siteKey` and `secret` are marked as secret outputs, so Pulumi encrypts them in the state.
- **Access:** None — this component grants no access.

## ⚠️ Gotchas and limits

- **Destroy errors are swallowed.** A failed widget delete is logged with `console.error` and the destroy goes on, which can leave the widget in Cloudflare.
- **No drift detection.** There is no `read` or `diff`: a widget changed in the dashboard is only corrected on the next deploy that changes this resource's inputs.

## 🔗 Reference

- Source: `src/services/TurnstileComponent.ts`
- Related: [CloudflareZone](../CloudflareZone.md), [FirewallRuleset](FirewallRuleset.md), [Common inputs](../types.md)
