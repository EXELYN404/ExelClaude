/**
 * Pure routing helpers for the OpenRouter free-model rotation.
 *
 * Kept free of server-only imports so the behaviour can be unit tested.
 */

export const ROUTING = {
  windowMs: 60_000,
  maxRequestsPerWindow: 6,
  maxLatencyMs: 9_000,
  cooldownMs: 45_000,
  safetyRemaining: 2,
  maxAttempts: 4,
  retryBackoffMs: 250,
} as const;

export interface CandidateHealth {
  timestamps: number[];
  failures: number;
  lastFailureAt: number;
  latencyMs: number;
  remaining: number | null;
  resetAt: number | null;
}

export function createHealth(): CandidateHealth {
  return {
    timestamps: [],
    failures: 0,
    lastFailureAt: 0,
    latencyMs: 0,
    remaining: null,
    resetAt: null,
  };
}

export function isHealthy(state: CandidateHealth, now: number): boolean {
  const recent = state.timestamps.filter((timestamp) => now - timestamp < ROUTING.windowMs);
  state.timestamps = recent;

  if (recent.length >= ROUTING.maxRequestsPerWindow) return false;
  if (state.latencyMs > ROUTING.maxLatencyMs) return false;
  if (state.lastFailureAt && now - state.lastFailureAt < ROUTING.cooldownMs) return false;
  if (state.remaining !== null && state.remaining <= ROUTING.safetyRemaining) {
    if (!state.resetAt || state.resetAt > now) return false;
    state.remaining = null;
    state.resetAt = null;
  }
  return true;
}

export function healthScore(state: CandidateHealth, now: number): number {
  const recent = state.timestamps.filter((timestamp) => now - timestamp < ROUTING.windowMs).length;
  let score = recent * 100;
  score += state.failures * 500;
  score += Math.max(0, state.latencyMs - 1_500) / 100;
  if (state.remaining !== null) {
    score += Math.max(0, ROUTING.safetyRemaining - state.remaining) * 1_000;
  }
  return score;
}

/**
 * Order the models to try. A concrete model picked by the user stays first while
 * it is healthy; otherwise the healthiest free models lead so Auto-Free rotates
 * before OpenRouter rate limits are hit.
 */
export function rankCandidates<T extends { id: string }>(
  models: T[],
  healthOf: (id: string) => CandidateHealth,
  requestedModel: string | null | undefined,
  now: number,
  limit = 5,
): T[] {
  const requested = requestedModel?.trim();
  const preferred = requested && requested !== 'auto' ? models.find((model) => model.id === requested) : undefined;

  const healthy = models
    .filter((model) => isHealthy(healthOf(model.id), now))
    .sort((a, b) => healthScore(healthOf(a.id), now) - healthScore(healthOf(b.id), now));

  const ordered: T[] = [];
  if (preferred && isHealthy(healthOf(preferred.id), now)) ordered.push(preferred);
  for (const model of healthy) {
    if (!ordered.some((entry) => entry.id === model.id)) ordered.push(model);
  }

  if (ordered.length === 0) {
    return models
      .slice()
      .sort((a, b) => healthScore(healthOf(a.id), now) - healthScore(healthOf(b.id), now))
      .slice(0, limit);
  }

  return ordered.slice(0, limit);
}

// 404/400 are per-model: a retired model or a rejected image input must rotate,
// not end the turn. Only credential and schema errors fail the same way everywhere.
const PERMANENT_STATUS = new Set([401, 403, 422]);

function readStatus(error: unknown): number | null {
  if (!error || typeof error !== 'object') return null;
  const record = error as Record<string, unknown>;
  for (const key of ['status', 'statusCode', 'httpStatus']) {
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

/**
 * Errors that will fail the same way on every model: bad credentials, an
 * invalid request, or a rejected permission. Rotating would only burn quota.
 */
export function isPermanentError(error: unknown): boolean {
  const status = readStatus(error);
  if (status !== null && PERMANENT_STATUS.has(status)) return true;

  const message = error instanceof Error ? error.message : typeof error === 'string' ? error : '';
  if (!message) return false;

  return /invalid api key|no auth credentials|unauthorized|forbidden|invalid request|bad request|insufficient credits|payment required/i.test(
    message,
  );
}

export interface RotationDecision {
  rotate: boolean;
  reason:
    | 'permanent-error'
    | 'stream-already-started'
    | 'side-effects-ran'
    | 'no-attempts-left'
    | 'retryable-error';
}

/**
 * Decide whether a failed attempt may be retried on another model. Once any
 * content reached the client we stop: switching models mid-stream would splice
 * two different answers together.
 *
 * Two flags make this safe for a multi-provider chain:
 * - `providerScoped`: each gateway has its own key, quota and model list, so a
 *   401/402/404 from one says nothing about the next. Those rotate instead of
 *   ending the turn.
 * - `sideEffectRan`: a tool that writes, pushes or runs a command already
 *   happened. That only rules out a retry once text is streaming too: with
 *   nothing published, the next provider continues the same tool history
 *   instead of replaying it, so failing there would strand a turn whose work is
 *   already saved.
 */
export function decideRotation(input: {
  contentPublished: boolean;
  attemptsLeft: number;
  error: unknown;
  /** The caller can rewrite the streamed text under the same message id, so a
   *  mid-stream provider fault is recoverable instead of fatal. */
  restartable?: boolean;
  /** The error belongs to one upstream of a multi-provider chain. */
  providerScoped?: boolean;
  /** A mutating tool already executed during this attempt. */
  sideEffectRan?: boolean;
}): RotationDecision {
  if (input.sideEffectRan && input.contentPublished) return { rotate: false, reason: 'side-effects-ran' };
  if (!input.providerScoped && isPermanentError(input.error)) {
    return { rotate: false, reason: 'permanent-error' };
  }
  if (input.contentPublished && !input.restartable) {
    return { rotate: false, reason: 'stream-already-started' };
  }
  if (input.attemptsLeft <= 0) return { rotate: false, reason: 'no-attempts-left' };
  return { rotate: true, reason: 'retryable-error' };
}

export function backoffForAttempt(attemptIndex: number): number {
  return Math.min(ROUTING.retryBackoffMs * Math.max(1, attemptIndex + 1), 2_000);
}
