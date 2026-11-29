/**
 * Date-range parsing for the usage dashboard. Pure so the server-side limits
 * can be unit tested without a database.
 */

export const DAY_MS = 24 * 60 * 60 * 1000;
export const MAX_RANGE_DAYS = 92;

export interface UsageRange {
  from: Date;
  to: Date;
}

const PRESET_DAYS: Record<string, number> = { today: 1, '7d': 7, '30d': 30 };

function parseDate(value: string | null): Date | null {
  if (!value) return null;
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

/** Clamp a range so a request can never scan more than 92 days. */
export function normalizeRange(from: Date, to: Date): UsageRange {
  const safeTo = Number.isFinite(to.getTime()) ? to : new Date();
  let safeFrom = Number.isFinite(from.getTime()) ? from : new Date(safeTo.getTime() - 7 * DAY_MS);
  if (safeFrom > safeTo) safeFrom = new Date(safeTo.getTime() - DAY_MS);
  if (safeTo.getTime() - safeFrom.getTime() > MAX_RANGE_DAYS * DAY_MS) {
    safeFrom = new Date(safeTo.getTime() - MAX_RANGE_DAYS * DAY_MS);
  }
  return { from: safeFrom, to: safeTo };
}

/**
 * Resolve `range=today|7d|30d|custom` plus `from`/`to`. Returns null for input
 * the dashboard should reject instead of silently widening.
 */
export function resolveRangeParams(searchParams: URLSearchParams, now = new Date()): UsageRange | null {
  const range = searchParams.get('range') ?? '7d';

  if (range === 'custom') {
    const from = parseDate(searchParams.get('from'));
    const to = parseDate(searchParams.get('to')) ?? now;
    if (!from) return null;
    if (from > to) return null;
    if (to.getTime() - from.getTime() > MAX_RANGE_DAYS * DAY_MS) return null;
    return { from, to };
  }

  const days = PRESET_DAYS[range];
  if (!days) return null;
  return { from: new Date(now.getTime() - days * DAY_MS), to: now };
}
