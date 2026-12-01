/**
 * Pure gateway-health helpers: turn whatever an upstream returned into a
 * failure class, a cooldown and — when the provider really sends them — quota
 * numbers. No server-only imports so the behaviour is unit tested.
 *
 * Nothing here invents a signal. A provider that ships no quota headers
 * (`quotaHeaders: []`) is paced by 429 responses and `Retry-After` only; the
 * pre-emptive "switch before the limit" path exists solely for providers whose
 * headers were observed in production (currently LLM Gateway).
 */

export type GatewayFailureKind =
  | 'rate-limit'
  | 'billing'
  | 'auth'
  | 'model-missing'
  | 'timeout'
  | 'unavailable'
  | 'unknown';

export const COOLDOWN = {
  /** Per-minute windows: one minute is the usual bucket. */
  rateLimitFallbackMs: 60_000,
  /** Daily caps: a pair that ran dry for the day stays out for a quarter hour. */
  dailyMs: 15 * 60_000,
  /** A provider that needs credits or a new key stays out for a while. */
  billingMs: 10 * 60_000,
  authMs: 10 * 60_000,
  /** A retired model is skipped for the process by the caller; this is a floor. */
  modelMissingMs: 5 * 60_000,
  timeoutMs: 30_000,
  unavailableMs: 15_000,
  /** Cap for anything a provider asks us to wait. */
  maxWaitMs: 15 * 60_000,
} as const;

type HeaderBag = Headers | Record<string, string> | undefined | null;

function readHeader(headers: HeaderBag, name: string): string | null {
  if (!headers) return null;
  if (typeof (headers as Headers).get === 'function') {
    const value = (headers as Headers).get(name);
    return value ?? null;
  }
  const record = headers as Record<string, string>;
  const direct = record[name] ?? record[name.toLowerCase()] ?? record[name.toUpperCase()];
  return typeof direct === 'string' ? direct : null;
}

/** `1m30s`, `500ms`, `45s`, `2h` — Go-style durations used by some gateways. */
export function parseDurationMs(raw: string): number | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (/^\d+(\.\d+)?$/.test(trimmed)) return Number(trimmed) * 1000;
  const units: Record<string, number> = { ms: 1, s: 1_000, m: 60_000, h: 3_600_000 };
  let total = 0;
  let matched = false;
  for (const part of trimmed.matchAll(/(\d+(?:\.\d+)?)(ms|s|m|h)/g)) {
    total += Number(part[1]) * units[part[2]];
    matched = true;
  }
  return matched ? total : null;
}

/** `Retry-After` as seconds or an HTTP date, then the common rate-limit reset headers. */
export function retryAfterMs(headers: HeaderBag, now = Date.now()): number | null {
  const retryAfter = readHeader(headers, 'retry-after');
  if (retryAfter) {
    const seconds = Number(retryAfter);
    if (Number.isFinite(seconds)) return Math.max(0, seconds * 1000);
    const date = Date.parse(retryAfter);
    if (Number.isFinite(date)) return Math.max(0, date - now);
  }
  for (const name of ['x-ratelimit-reset', 'x-ratelimit-reset-requests', 'x-ratelimit-reset-tokens']) {
    const raw = readHeader(headers, name);
    if (!raw) continue;
    const numeric = Number(raw);
    if (Number.isFinite(numeric)) {
      // Epoch seconds when it is clearly a timestamp, relative seconds otherwise.
      return numeric > 1_000_000_000 ? Math.max(0, numeric * 1000 - now) : Math.max(0, numeric * 1000);
    }
    const duration = parseDurationMs(raw);
    if (duration !== null) return duration;
  }
  return null;
}

export interface QuotaSnapshot {
  limit: number | null;
  remaining: number | null;
  /** Epoch ms when the window resets, when the provider says so. */
  resetAtMs: number | null;
}

/** Returns null when the response carried no recognisable quota headers. */
export function parseQuotaSnapshot(headers: HeaderBag, now = Date.now()): QuotaSnapshot | null {
  if (!headers) return null;
  const limitRaw = readHeader(headers, 'x-ratelimit-limit');
  const remainingRaw =
    readHeader(headers, 'x-ratelimit-remaining') ?? readHeader(headers, 'x-ratelimit-remaining-requests');
  const remainingTokens = readHeader(headers, 'x-ratelimit-remaining-tokens');
  const resetRaw = readHeader(headers, 'x-ratelimit-reset');
  const retryAfter = readHeader(headers, 'retry-after');
  if (
    limitRaw === null &&
    remainingRaw === null &&
    remainingTokens === null &&
    resetRaw === null &&
    retryAfter === null
  ) {
    return null;
  }

  const limit = limitRaw !== null && Number.isFinite(Number(limitRaw)) ? Number(limitRaw) : null;
  let remaining =
    remainingRaw !== null && Number.isFinite(Number(remainingRaw)) ? Number(remainingRaw) : null;
  // Tokens are folded into request units (1 unit = 2500 tokens) so one number
  // can express both limits.
  if (remainingTokens !== null && Number.isFinite(Number(remainingTokens))) {
    const tokenUnits = Number(remainingTokens) / 2500;
    remaining = remaining === null ? tokenUnits : Math.min(remaining, tokenUnits);
  }
  let resetAtMs: number | null = null;
  if (resetRaw !== null) {
    const numeric = Number(resetRaw);
    if (Number.isFinite(numeric)) {
      resetAtMs = numeric > 1_000_000_000 ? numeric * 1000 : now + numeric * 1000;
    } else {
      const duration = parseDurationMs(resetRaw);
      if (duration !== null) resetAtMs = now + duration;
    }
  }
  if (retryAfter !== null) {
    const numeric = Number(retryAfter);
    const wait = Number.isFinite(numeric)
      ? numeric * 1000
      : parseDurationMs(retryAfter);
    if (wait && wait > 0) {
      // Explicit back-off: treat the pair as spent until the window resets.
      remaining = 0;
      resetAtMs = now + wait;
    }
  }
  return { limit, remaining, resetAtMs };
}

function readStatus(error: unknown): number | null {
  if (!error || typeof error !== 'object') return null;
  const record = error as Record<string, unknown>;
  for (const key of ['statusCode', 'status', 'httpStatus']) {
    const value = record[key];
    if (typeof value === 'number' && Number.isFinite(value)) return value;
  }
  const response = record.response;
  if (response && typeof response === 'object') {
    const status = (response as Record<string, unknown>).status;
    if (typeof status === 'number') return status;
  }
  return null;
}

export function errorHeaders(error: unknown): HeaderBag {
  if (!error || typeof error !== 'object') return null;
  const headers = (error as Record<string, unknown>).responseHeaders;
  if (headers instanceof Headers) return headers;
  if (headers && typeof headers === 'object') return headers as Record<string, string>;
  return null;
}

function errorText(error: unknown): string {
  if (!error || typeof error !== 'object') return typeof error === 'string' ? error : '';
  const record = error as Record<string, unknown>;
  const parts = [
    record.message,
    record.responseBody,
    record.cause instanceof Error ? record.cause.message : undefined,
    record.code,
  ];
  return parts.filter((part) => typeof part === 'string').join(' ').slice(0, 2_000);
}

const BILLING = /billing_error|insufficient balance|insufficient credit|no resource package|payment required|recharge|arrears|credit balance/i;
const RATE_LIMIT = /rate limit|rate_limit|too many requests|free-models-per-day|quota exceeded|\b429\b/i;
const MODEL_MISSING = /deactivated|model_not_found|model not found|no endpoints found|does not exist|invalid model|\b410\b/i;
const AUTH = /invalid api key|no auth credentials|unauthorized|forbidden|invalid token|authentication|\b401\b|\b403\b/i;
const TIMEOUT = /timeout|timed out|no first token|aborted|aborterror|etimedout/i;
const UNAVAILABLE = /overloaded|unavailable|bad gateway|service unavailable|internal server error|econnreset|econnrefused|fetch failed|\b50[0234]\b/i;

/**
 * Z.AI reports an empty wallet as HTTP 429 with code 1113, so the billing check
 * has to win over the status code: retrying in 20s would just fail again.
 */
export function classifyGatewayFailure(error: unknown): GatewayFailureKind {
  const status = readStatus(error);
  const text = errorText(error);

  if (BILLING.test(text)) return 'billing';
  if (status === 402) return 'billing';
  if (status === 401 || status === 403) return 'auth';
  if (status === 404 || status === 410) return 'model-missing';
  if (status === 429) return 'rate-limit';
  if (status !== null && status >= 500) return 'unavailable';
  if (TIMEOUT.test(text)) return 'timeout';
  if (RATE_LIMIT.test(text)) return 'rate-limit';
  if (MODEL_MISSING.test(text)) return 'model-missing';
  if (AUTH.test(text)) return 'auth';
  if (UNAVAILABLE.test(text)) return 'unavailable';
  return 'unknown';
}

/**
 * How long a layer should sit out after this failure. Rate limits honour the
 * provider's own `Retry-After`/reset header when it sends one.
 */
export function cooldownMsFor(kind: GatewayFailureKind, error: unknown, now = Date.now()): number {
  // Only the provider's own request is capped; our defaults are already sane.
  const asked = retryAfterMs(errorHeaders(error), now);
  const wait = asked === null ? null : Math.min(asked, COOLDOWN.maxWaitMs);
  switch (kind) {
    case 'rate-limit':
      return wait ?? COOLDOWN.rateLimitFallbackMs;
    case 'billing':
      return COOLDOWN.billingMs;
    case 'auth':
      return COOLDOWN.authMs;
    case 'model-missing':
      return COOLDOWN.modelMissingMs;
    case 'timeout':
      return wait ?? COOLDOWN.timeoutMs;
    case 'unavailable':
      return wait ?? COOLDOWN.unavailableMs;
    default:
      return wait ?? COOLDOWN.rateLimitFallbackMs;
  }
}

/** A layer that needs operator action (credits, key) should not be probed per turn. */
export function needsOperatorAction(kind: GatewayFailureKind): boolean {
  return kind === 'billing' || kind === 'auth';
}
