/**
 * Child-process runner for the ZeroTrustPoliciesImport failure scenarios (DRK-3074 item 4): a failed SDK call must
 * fail the deployment, and a failed deployment is an unhandled rejection only a separate process can observe.
 * Usage: node --import tsx deployPoliciesImport.ts '<PoliciesPlan JSON>'
 * Deploys the resource "policies" in the environment's account once per step, in order.
 * Prints `RESULT:{"steps":[{"errors":[...],"calls":["<sdk path> <id>", ...]}],"rules":[...]}`.
 */
import { ACCOUNT_ID, clearFailures, deploy, failSdk, gatewayRulesIn } from '../harness';
import { zeroTrust } from '../../index';

export interface PoliciesPlan {
  /** `fail`: SDK calls that fail during this step only (SDK path, HTTP status, object id). */
  steps: Array<{
    gatewayRules: zeroTrust.ZeroTrustPoliciesImportInputs['gatewayRules'];
    fail?: Array<{ path: string; status: number; id?: string }>;
  }>;
}

const rejections: string[] = [];
process.on('unhandledRejection', (e) => rejections.push(e instanceof Error ? e.message : String(e)));

const plan: PoliciesPlan = JSON.parse(process.argv[2]);
void (async () => {
  const steps = [];
  for (const { gatewayRules, fail } of plan.steps) {
    clearFailures();
    for (const f of fail ?? []) failSdk(f.path, f.status, f.id);
    const d = await deploy(
      (opts) =>
        new zeroTrust.ZeroTrustPoliciesImportResource('policies', { accountId: ACCOUNT_ID, gatewayRules }, opts),
    );
    // Let Pulumi's own registration chains reject before reporting.
    await new Promise((r) => setTimeout(r, 200));
    steps.push({
      errors: [...new Set([...d.failures, ...rejections.splice(0)])],
      calls: d.sdkCalls.map((c) => (typeof c.args[0] === 'string' ? `${c.path} ${c.args[0]}` : c.path)),
    });
  }
  process.stdout.write(`\nRESULT:${JSON.stringify({ steps, rules: gatewayRulesIn() })}\n`);
})();
