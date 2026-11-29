import { describe, expect, it } from 'vitest';
import { resolveUsageScope } from '@/lib/usage/scope';

const A = '11111111-1111-4111-8111-111111111111';
const B = '22222222-2222-4222-8222-222222222222';

const self = (search: string, isAdmin = false) =>
  resolveUsageScope({
    callerId: A,
    isAdmin,
    searchParams: new URLSearchParams(search),
    allowCrossTenant: false,
  });

const adminRoute = (search: string, isAdmin: boolean) =>
  resolveUsageScope({
    callerId: A,
    isAdmin,
    searchParams: new URLSearchParams(search),
    allowCrossTenant: true,
  });

describe('self-service usage endpoint', () => {
  it('scopes every request to the session user', () => {
    expect(self('range=7d')).toEqual({ ok: true, userId: A, crossTenant: false });
  });

  it('ignores userId in the query string', () => {
    expect(self(`range=7d&userId=${B}`)).toEqual({ ok: true, userId: A, crossTenant: false });
    expect(self(`userId=${B}`)).toEqual({ ok: true, userId: A, crossTenant: false });
  });

  it('ignores an allUsers flag', () => {
    expect(self('allUsers=1')).toEqual({ ok: true, userId: A, crossTenant: false });
  });

  it('does not widen scope for administrators either', () => {
    expect(self(`allUsers=1&userId=${B}`, true)).toEqual({ ok: true, userId: A, crossTenant: false });
  });
});

describe('cross-tenant usage endpoint', () => {
  it('rejects ordinary users', () => {
    expect(adminRoute('', false)).toEqual({ ok: false, reason: 'not-admin' });
    expect(adminRoute(`userId=${B}`, false)).toEqual({ ok: false, reason: 'not-admin' });
    expect(adminRoute('allUsers=1', false)).toEqual({ ok: false, reason: 'not-admin' });
  });

  it('defaults administrators to their own usage', () => {
    expect(adminRoute('', true)).toEqual({ ok: true, userId: A, crossTenant: false });
  });

  it('lets administrators read a named account or every account', () => {
    expect(adminRoute(`userId=${B}`, true)).toEqual({ ok: true, userId: B, crossTenant: true });
    expect(adminRoute('allUsers=1', true)).toEqual({ ok: true, userId: null, crossTenant: true });
  });

  it('treats a whitespace-only userId as absent', () => {
    expect(adminRoute('userId=%20%20', true)).toEqual({ ok: true, userId: A, crossTenant: false });
  });
});
