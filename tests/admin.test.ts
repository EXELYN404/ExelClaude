import { describe, expect, it } from 'vitest';
import { hasConfiguredAdmins, isUsageAdmin } from '@/lib/auth/admin';

const EMPTY = { ADMIN_USER_IDS: '', ADMIN_EMAILS: '' };

describe('isUsageAdmin', () => {
  it('denies everyone when no allowlist is configured', () => {
    expect(isUsageAdmin({ id: 'user-1', email: 'someone@example.com' }, EMPTY)).toBe(false);
    expect(isUsageAdmin({ id: 'user-1', email: 'someone@example.com' }, {})).toBe(false);
    expect(hasConfiguredAdmins(EMPTY)).toBe(false);
  });

  it('allows a listed user id', () => {
    const env = { ADMIN_USER_IDS: 'user-1, user-2', ADMIN_EMAILS: '' };
    expect(isUsageAdmin({ id: 'user-2' }, env)).toBe(true);
    expect(isUsageAdmin({ id: 'user-3' }, env)).toBe(false);
  });

  it('matches emails case-insensitively and trims the list', () => {
    const env = { ADMIN_USER_IDS: '', ADMIN_EMAILS: ' Admin@Example.com , ops@example.com' };
    expect(isUsageAdmin({ id: 'x', email: 'admin@example.com' }, env)).toBe(true);
    expect(isUsageAdmin({ id: 'x', email: 'other@example.com' }, env)).toBe(false);
  });

  it('rejects anonymous identities', () => {
    const env = { ADMIN_USER_IDS: 'user-1', ADMIN_EMAILS: 'admin@example.com' };
    expect(isUsageAdmin({}, env)).toBe(false);
    expect(isUsageAdmin({ id: null, email: null }, env)).toBe(false);
  });
});
