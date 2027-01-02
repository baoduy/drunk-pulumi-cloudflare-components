export const ZONE_SCOPE = 'com.cloudflare.api.account.zone';
export const ACCOUNT_SCOPE = 'com.cloudflare.api.account';

/**
 * The fixed read list of the monitoring token.
 * Never add an Edit/Write group, `Zero Trust: PII Read` or `Access: Keys Read`.
 */
export const READ_ONLY_PERMISSIONS = {
  zone: [
    'Zone Read',
    'Zone Settings Read',
    'DNS Read',
    'SSL and Certificates Read',
    'Zone WAF Read',
    'Firewall Services Read',
    'Analytics Read',
    'Logs Read',
  ],
  account: [
    'Account Settings Read',
    'Account WAF Read',
    'Account Rulesets Read',
    'Account Analytics Read',
    'Logs Read',
    'Zero Trust Read',
    'Access: Apps Read',
    'Access: Policies Read',
    'Access: Audit Logs Read',
    'Cloudflare Tunnel Read',
  ],
} as const;

export interface PermissionGroup {
  id: string;
  name: string;
  scopes: string[];
}

export interface PermissionList {
  zone: readonly string[];
  account: readonly string[];
}

/**
 * Maps each wanted permission name to the group Cloudflare offers under that name at that scope
 * (`Logs Read` exists at both). Throws naming every permission not offered: one is never dropped silently.
 */
export function resolvePermissionGroups(
  available: readonly PermissionGroup[],
  wanted: PermissionList = READ_ONLY_PERMISSIONS,
): { zone: Array<{ id: string }>; account: Array<{ id: string }> } {
  const missing: string[] = [];
  const pick = (names: readonly string[], scope: string, label: string) =>
    names.flatMap((name) => {
      const group = available.find((g) => g.name === name && g.scopes.includes(scope));
      if (!group) missing.push(`${name} (${label})`);
      return group ? [{ id: group.id }] : [];
    });

  const resolved = {
    zone: pick(wanted.zone, ZONE_SCOPE, 'zone'),
    account: pick(wanted.account, ACCOUNT_SCOPE, 'account'),
  };
  if (missing.length) {
    throw new Error(`Cloudflare does not offer these read-only token permissions: ${missing.join(', ')}`);
  }
  return resolved;
}
