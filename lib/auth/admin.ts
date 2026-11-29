/**
 * Access control for the cross-tenant usage dashboard.
 *
 * The project has no role column yet, so administrators are declared through
 * environment allowlists. With no allowlist configured the dashboard stays
 * closed: cross-user data must never be readable by default.
 */

export interface AdminIdentity {
  id?: string | null;
  email?: string | null;
}

function parseList(value: string | undefined | null): string[] {
  if (!value) return [];
  return value
    .split(',')
    .map((entry) => entry.trim().toLowerCase())
    .filter(Boolean);
}

export function isUsageAdmin(
  identity: AdminIdentity,
  env: { ADMIN_USER_IDS?: string; ADMIN_EMAILS?: string } = {
    ADMIN_USER_IDS: process.env.ADMIN_USER_IDS,
    ADMIN_EMAILS: process.env.ADMIN_EMAILS,
  },
): boolean {
  const ids = parseList(env.ADMIN_USER_IDS);
  const emails = parseList(env.ADMIN_EMAILS);

  if (identity.id && ids.includes(identity.id.toLowerCase())) return true;
  if (identity.email && emails.includes(identity.email.toLowerCase())) return true;
  return false;
}

export function hasConfiguredAdmins(env: { ADMIN_USER_IDS?: string; ADMIN_EMAILS?: string } = {
  ADMIN_USER_IDS: process.env.ADMIN_USER_IDS,
  ADMIN_EMAILS: process.env.ADMIN_EMAILS,
}): boolean {
  return parseList(env.ADMIN_USER_IDS).length > 0 || parseList(env.ADMIN_EMAILS).length > 0;
}
