/**
 * Child-process runner for "A permission Cloudflare does not offer stops the deployment".
 * Usage: node --import tsx deployWithoutPermission.ts "<permission name>"
 * Prints `RESULT:{"errors":[...],"tokens":<AccountTokens registered>}`.
 */
import { ACCOUNT_TOKEN_TYPE, VAULT, deploy, ofType, withdrawPermission } from '../harness';
import { CloudflareSetup } from '../../index';

const unhandled: string[] = [];
process.on('unhandledRejection', (e) => unhandled.push(e instanceof Error ? e.message : String(e)));

withdrawPermission(process.argv[2]);

deploy((opts) => new CloudflareSetup('drunk-prod', { readOnlyToken: {}, vaultInfo: VAULT }, opts)).then(async (d) => {
  // Let Pulumi's own registration chains reject before reporting.
  await new Promise((r) => setTimeout(r, 200));
  const errors = [...(d.error instanceof Error ? [d.error.message] : []), ...d.failures, ...unhandled];
  process.stdout.write(`\nRESULT:${JSON.stringify({ errors, tokens: ofType(d, ACCOUNT_TOKEN_TYPE).length })}\n`);
});
