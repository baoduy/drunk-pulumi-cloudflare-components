// Brief §6a D6 (resolver) and D7 (permission lookup fails) - additions to the frozen ATs.
import { ACCOUNT_SCOPE, PERMISSION_CATALOGUE, ZONE_SCOPE, runInOwnProcess } from './harness';
import { READ_ONLY_PERMISSIONS, resolvePermissionGroups } from '../token/permissions';

const without = (name: string, scope?: string) =>
  PERMISSION_CATALOGUE.filter((g) => g.name !== name || (scope !== undefined && !g.scopes.includes(scope)));

describe('resolvePermissionGroups', () => {
  it('maps every read permission to its group id at the right scope', () => {
    expect(resolvePermissionGroups(PERMISSION_CATALOGUE)).toEqual({
      zone: [
        { id: 'pg-zone-read' },
        { id: 'pg-zone-settings-read' },
        { id: 'pg-dns-read' },
        { id: 'pg-ssl-read' },
        { id: 'pg-zone-waf-read' },
        { id: 'pg-firewall-read' },
        { id: 'pg-analytics-read' },
        { id: 'pg-zone-logs-read' },
      ],
      account: [
        { id: 'pg-account-settings-read' },
        { id: 'pg-account-waf-read' },
        { id: 'pg-account-rulesets-read' },
        { id: 'pg-account-analytics-read' },
        { id: 'pg-account-logs-read' },
        { id: 'pg-zero-trust-read' },
        { id: 'pg-access-apps-read' },
        { id: 'pg-access-policies-read' },
        { id: 'pg-access-audit-logs-read' },
        { id: 'pg-tunnel-read' },
      ],
    });
  });

  it('throws naming the one permission Cloudflare does not offer', () => {
    expect(() => resolvePermissionGroups(without('DNS Read'))).toThrow(
      new Error('Cloudflare does not offer these read-only token permissions: DNS Read (zone)'),
    );
  });

  it('throws naming every missing permission', () => {
    const available = without('Zone WAF Read').filter((g) => g.name !== 'Cloudflare Tunnel Read');
    expect(() => resolvePermissionGroups(available)).toThrow(
      new Error(
        'Cloudflare does not offer these read-only token permissions: ' +
          'Zone WAF Read (zone), Cloudflare Tunnel Read (account)',
      ),
    );
  });

  it.each([
    { offeredAt: ZONE_SCOPE, missing: 'Logs Read (account)' },
    { offeredAt: ACCOUNT_SCOPE, missing: 'Logs Read (zone)' },
  ])('throws naming the scope where Logs Read is missing when only offered at $offeredAt', ({ offeredAt, missing }) => {
    const available = PERMISSION_CATALOGUE.filter((g) => g.name !== 'Logs Read' || g.scopes.includes(offeredAt));
    expect(() => resolvePermissionGroups(available)).toThrow(
      new Error(`Cloudflare does not offer these read-only token permissions: ${missing}`),
    );
  });

  it('never lists a write or sensitive read permission', () => {
    const all = [...READ_ONLY_PERMISSIONS.zone, ...READ_ONLY_PERMISSIONS.account];
    expect(all.filter((n) => /(Edit|Write)$|PII|Keys/.test(n))).toEqual([]);
  });
});

describe('the permission lookup itself fails', () => {
  it('fails the deployment and creates no token', () => {
    const outcome = runInOwnProcess<{ errors: string[]; tokens: number }>(
      'deployWithFailedLookup.ts',
      'permission groups lookup: 403 Forbidden',
    );

    // Pulumi's mock monitor drops the invoke's own message; the failed token registration is what surfaces.
    expect(outcome.errors.filter((e) => e.includes('error serializing property "policies"'))).not.toEqual([]);
    expect(outcome.tokens).toBe(0);
  }, 60_000);
});
