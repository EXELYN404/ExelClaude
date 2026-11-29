/**
 * Decides whose usage a dashboard request may read. Kept pure so the rules that
 * stop tenant A from reading tenant B can be unit tested, and so every route
 * funnels through one implementation instead of repeating the check.
 */

export interface UsageScopeRequest {
  /** Authenticated caller, taken from the session — never from the request. */
  callerId: string;
  isAdmin: boolean;
  searchParams: URLSearchParams;
  /**
   * Route capability. `false` for the self-service endpoint, which is available
   * to every signed-in user and can only ever read the caller's own rows.
   */
  allowCrossTenant: boolean;
}

export type UsageScopeDecision =
  | { ok: true; userId: string | null; crossTenant: boolean }
  | { ok: false; reason: 'not-admin' };

export function resolveUsageScope({
  callerId,
  isAdmin,
  searchParams,
  allowCrossTenant,
}: UsageScopeRequest): UsageScopeDecision {
  if (!allowCrossTenant) {
    // Any userId/allUsers parameter is ignored: the session decides the scope.
    return { ok: true, userId: callerId, crossTenant: false };
  }

  if (!isAdmin) return { ok: false, reason: 'not-admin' };

  if (searchParams.get('allUsers') === '1') {
    return { ok: true, userId: null, crossTenant: true };
  }

  const requested = searchParams.get('userId')?.trim();
  if (requested) {
    return { ok: true, userId: requested, crossTenant: requested !== callerId };
  }

  return { ok: true, userId: callerId, crossTenant: false };
}
