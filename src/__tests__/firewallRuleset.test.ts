// Reproduction for DRK-3076: a FirewallRulesetResource without `zoneId` must use CLOUDFLARE_ZONE_ID on every
// Cloudflare call, and a set `description` must reach the phase ruleset on every create and update.
import { DYNAMIC_TYPE, ZONE_ID, deploy, resetCloud } from './harness';
import { FirewallRulesetResource } from '../index';
import type { FirewallRulesetInputs } from '../services/FirewallRuleset';

// eslint-disable-next-line @typescript-eslint/no-require-imports
const helpers = require('../base/helpers');
const harnessSdk = helpers.getCloudflareClient;

const phase = 'http_request_firewall_custom';
const rules = [{ action: 'block' as const, expression: '(ip.src eq 203.0.113.1)' }];

type Ruleset = { id: string; description?: string };

/** A Cloudflare phase-ruleset API holding `existing` (none: `phases.get` 404s); returns the recorded calls. */
const useRulesets = (existing?: Ruleset) => {
  const calls: unknown[][] = [];
  let held = existing;
  helpers.getCloudflareClient = async () => ({
    rulesets: {
      phases: {
        get: async (...args: unknown[]) => {
          calls.push(['phases.get', ...args]);
          if (!held) throw new Error('404');
          return held;
        },
        update: async (...args: unknown[]) => {
          calls.push(['phases.update', ...args]);
          return {};
        },
      },
      create: async (body: { description?: string }) => {
        calls.push(['create', body]);
        held = { id: 'rs-1', description: body.description };
        return held;
      },
    },
  });
  return calls;
};

const ruleset = (props: Omit<FirewallRulesetInputs, 'phase' | 'rules'>) =>
  deploy((opts) => new FirewallRulesetResource('drunk', { phase, rules, ...props }, opts));

const updateCall = (description: string | undefined) => ['phases.update', phase, { description, rules, zone_id: ZONE_ID }];

beforeEach(resetCloud);
afterEach(() => {
  helpers.getCloudflareClient = harnessSdk;
});

describe('a standalone ruleset without zoneId deploys against CLOUDFLARE_ZONE_ID', () => {
  it('creates the phase ruleset in the CLOUDFLARE_ZONE_ID zone when none exists', async () => {
    const calls = useRulesets();

    const deployed = await ruleset({ description: 'WAF' });

    expect(deployed.failures).toEqual([]);
    expect(calls).toEqual([
      ['phases.get', phase, { zone_id: 'zone-0001' }],
      ['create', { zone_id: 'zone-0001', description: 'WAF', kind: 'zone', phase, name: 'default', rules: [] }],
      ['phases.update', phase, { description: 'WAF', rules, zone_id: 'zone-0001' }],
    ]);
    expect(deployed.resources.find((r) => r.type === DYNAMIC_TYPE)?.outputs.zoneId).toBe('zone-0001');
  });

  it('updates the existing phase ruleset in the CLOUDFLARE_ZONE_ID zone without creating one', async () => {
    const calls = useRulesets({ id: 'rs-9', description: 'WAF' });

    const deployed = await ruleset({ description: 'WAF' });

    expect(deployed.failures).toEqual([]);
    expect(calls).toEqual([
      ['phases.get', phase, { zone_id: 'zone-0001' }],
      ['phases.update', phase, { description: 'WAF', rules, zone_id: 'zone-0001' }],
    ]);
  });
});

describe('a set description is written to the phase ruleset on create and on update', () => {
  it('writes the input description over the one an existing ruleset has', async () => {
    const calls = useRulesets({ id: 'rs-9', description: 'Managed by hand' });

    const deployed = await ruleset({ zoneId: ZONE_ID, description: 'WAF' });

    expect(deployed.failures).toEqual([]);
    expect(calls).toEqual([['phases.get', phase, { zone_id: ZONE_ID }], updateCall('WAF')]);
  });

  it('writes a changed description on update', async () => {
    const calls = useRulesets();

    const first = await ruleset({ zoneId: ZONE_ID, description: 'A' });
    calls.length = 0;
    const second = await ruleset({ zoneId: ZONE_ID, description: 'B' });

    expect([first.failures, second.failures]).toEqual([[], []]);
    expect(calls).toEqual([['phases.get', phase, { zone_id: ZONE_ID }], updateCall('B')]);
  });
});

describe('an unset description keeps the one the ruleset already has', () => {
  it('writes the existing ruleset description back', async () => {
    const calls = useRulesets({ id: 'rs-9', description: 'Managed by hand' });

    const deployed = await ruleset({ zoneId: ZONE_ID });

    expect(deployed.failures).toEqual([]);
    expect(calls).toEqual([['phases.get', phase, { zone_id: ZONE_ID }], updateCall('Managed by hand')]);
  });
});
