/**
 * Child-process runner for brief §6a D7: the permission-groups lookup itself fails.
 * Usage: node --import tsx deployWithFailedLookup.ts "<lookup error>"
 */
import { ACCOUNT_TOKEN_TYPE, VAULT, deploy, failPermissionLookup, ofType } from '../harness';
import { CloudflareSetup } from '../../index';

const errors: string[] = [];
process.on('unhandledRejection', (e) => errors.push(e instanceof Error ? e.message : String(e)));
failPermissionLookup(process.argv[2]);

void (async () => {
  const d = await deploy((opts) => new CloudflareSetup('drunk-prod', { readOnlyToken: {}, vaultInfo: VAULT }, opts));
  await new Promise((r) => setTimeout(r, 200));
  errors.push(...d.failures);
  process.stdout.write(`\nRESULT:${JSON.stringify({ errors, tokens: ofType(d, ACCOUNT_TOKEN_TYPE).length })}\n`);
})();
