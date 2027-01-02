# Documentation Index

Hand-written documentation for the npm package `@drunk-pulumi/cloudflare-components`. The pages follow the layout of `src/`: one page per exported component.

## Entry points

- [CloudflareSetup](CloudflareSetup.md) — Combined entry point: creates a `CloudflareZone`, a `CloudflareZeroTrustAccount` and a read-only monitoring token, each only when its options are given.
- [CloudflareZeroTrustAccount](CloudflareZeroTrustAccount.md) — Sets up a Cloudflare Zero Trust account: organization, Gateway, device settings and posture, plus an optional Azure AD identity provider, Intune integration and tunnels.
- [CloudflareZone](CloudflareZone.md) — Manages one zone's DNS records, a Turnstile widget and Ruleset Engine rules; every block is optional.
- [Common inputs](types.md) — Shared input shapes used by several components.

## zeroTrust

- [ZeroTrustApplication](zeroTrust/ZeroTrustApplication.md) — Creates a Zero Trust Access application with its tunnel routes, private IP routes and private hostnames.
- [ZeroTunnelRouteConfig](zeroTrust/ZeroTunnelRouteConfig.md) — Routes public hostnames through a Cloudflare Tunnel: a proxied CNAME to the tunnel and a tunnel ingress entry for each host.
- [ZeroTrustAccessWarp](zeroTrust/ZeroTrustAccessWarp.md) — Dynamic resource that sets the account's WARP login policies and allowed identity providers.
- [ZeroTrustConnectivitySettings](zeroTrust/ZeroTrustConnectivitySettings.md) — Dynamic resource that sets the account's Zero Trust connectivity settings (ICMP proxy, WARP off-ramp).
- [ZeroTrustDeviceSettings](zeroTrust/ZeroTrustDeviceSettings.md) — Dynamic resource that sets the account-wide device settings (Gateway TCP/UDP proxy, root certificate installation, WARP override time, Zero Trust virtual IP).
- [ZeroTrustGatewayCertificateActivation](zeroTrust/ZeroTrustGatewayCertificateActivation.md) — Dynamic resource that activates a Gateway certificate and reports its binding status.
- [ZeroTrustPoliciesImport](zeroTrust/ZeroTrustPoliciesImport.md) — Dynamic resource that creates or updates Gateway rules by name, one rule per filter, with increasing precedence.

## domain

- [DnsRecords](domain/DnsRecords.md) — Dynamic resource that manages a set of DNS records in a zone through the Cloudflare API.
- [OriginCert](domain/certificates/OriginCert.md) — Dynamic resource that looks up the existing Origin CA certificate of a domain and exposes it as outputs.

## services

- [FirewallRuleset](services/FirewallRuleset.md) — Dynamic resource that writes the rules of one zone Ruleset Engine phase, such as WAF custom rules, and creates the phase ruleset when it is missing.
- [TurnstileComponent](services/TurnstileComponent.md) — Dynamic resource that creates a Turnstile widget and exposes its site key and secret.

## Writing a new component page

Every new component ships a page at `docs/<src folder>/<File>.md` made from the [component page template](templates/component.md), plus its line in this index.
