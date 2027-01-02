# drunk-pulumi-cloudflare-components

`@drunk-pulumi/cloudflare-components` is a library of Pulumi components for Cloudflare. It wraps `@pulumi/cloudflare` and the Cloudflare API to set up Zero Trust accounts, zones (DNS, Turnstile, WAF rulesets) and their building blocks with a small config surface and secure defaults you can override.

## Install

```bash
pnpm add @drunk-pulumi/cloudflare-components
```

## Environment variables

The package reads these when it is loaded and throws if one of the first three is missing:

| Variable | Required | Used for |
|---|---|---|
| `CLOUDFLARE_API_TOKEN` | yes | every API call |
| `CLOUDFLARE_ACCOUNT_ID` | yes | account-level resources (Zero Trust, Turnstile, …) |
| `CLOUDFLARE_ZONE_ID` | yes | zone-level resources (DNS, rulesets, …) |
| `CLOUDFLARE_API_BASE_URL` | no | API base URL; defaults to `https://api.cloudflare.com/client/v4` |

## Documentation

Every component has its own page: see the [Documentation Index](docs/index.md).

## License

[MIT](LICENSE)
