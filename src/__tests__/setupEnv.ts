// src/base/helpers.ts throws at import when these are missing: set them before any test imports src/.
// Values match ACCOUNT_ID / ZONE_ID in ./harness.ts.
process.env.CLOUDFLARE_ACCOUNT_ID = 'acc-0001';
process.env.CLOUDFLARE_API_TOKEN = 'deploy-token-for-tests';
process.env.CLOUDFLARE_ZONE_ID = 'zone-0001';
