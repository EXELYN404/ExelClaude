import { describe, expect, it } from 'vitest';
import {
  COOLDOWN,
  classifyGatewayFailure,
  cooldownMsFor,
  needsOperatorAction,
  parseDurationMs,
  parseQuotaSnapshot,
  retryAfterMs,
} from '@/lib/llm/gateway-health';

/** Shape of an AI SDK `APICallError`, which is what the loop actually catches. */
function apiError(statusCode: number, message: string, headers: Record<string, string> = {}) {
  return Object.assign(new Error(message), { statusCode, responseHeaders: headers, isRetryable: false });
}

describe('quota headers', () => {
  it('reads the headers LLM Gateway really sends', () => {
    const snapshot = parseQuotaSnapshot(
      new Headers({
        'x-ratelimit-limit': '600',
        'x-ratelimit-remaining': '599',
        'x-ratelimit-reset': '1796040771',
      }),
    );
    expect(snapshot).toEqual({ limit: 600, remaining: 599, resetAtMs: 1796040771000 });
  });

  it('returns null for providers that send no quota headers (Z.AI)', () => {
    expect(parseQuotaSnapshot(new Headers({ 'x-request-id': 'abc' }))).toBeNull();
    expect(parseQuotaSnapshot(null)).toBeNull();
  });

  it('honours Retry-After in seconds and as an HTTP date', () => {
    const now = Date.UTC(2026, 0, 1, 0, 0, 0);
    expect(retryAfterMs({ 'retry-after': '30' }, now)).toBe(30_000);
    expect(retryAfterMs({ 'retry-after': new Date(now + 45_000).toUTCString() }, now)).toBe(45_000);
  });

  it('reads Go-style reset durations', () => {
    expect(parseDurationMs('1m30s')).toBe(90_000);
    expect(parseDurationMs('500ms')).toBe(500);
    expect(retryAfterMs({ 'x-ratelimit-reset-requests': '2m' })).toBe(120_000);
  });
});

describe('failure classification', () => {
  it('classifies a plain 429 as a rate limit', () => {
    expect(classifyGatewayFailure(apiError(429, 'Rate limit exceeded'))).toBe('rate-limit');
  });

  it('classifies Z.AI code 1113 (sent as HTTP 429) as billing, not rate limit', () => {
    const error = apiError(
      429,
      '{"error":{"code":"1113","message":"Insufficient balance or no resource package. Please recharge."}}',
    );
    expect(classifyGatewayFailure(error)).toBe('billing');
  });

  it('classifies LLM Gateway billing_error (402) as billing', () => {
    const error = apiError(
      402,
      '{"error":{"message":"No API key set for provider and organization has insufficient credits","code":"billing_error"}}',
    );
    expect(classifyGatewayFailure(error)).toBe('billing');
  });

  it('classifies a deactivated model as model-missing', () => {
    expect(classifyGatewayFailure(apiError(410, 'Model llama-3.3-70b-instruct has been deactivated'))).toBe(
      'model-missing',
    );
    expect(classifyGatewayFailure(apiError(404, 'model_not_found'))).toBe('model-missing');
  });

  it('classifies a first-token timeout and a 503 as retryable elsewhere', () => {
    expect(classifyGatewayFailure(new Error('No first token within 6000ms'))).toBe('timeout');
    expect(classifyGatewayFailure(apiError(503, 'Service Unavailable'))).toBe('unavailable');
  });

  it('classifies bad credentials as auth', () => {
    expect(classifyGatewayFailure(apiError(401, 'Unauthorized'))).toBe('auth');
    expect(classifyGatewayFailure(new Error('Invalid API key provided'))).toBe('auth');
  });

  it('leaves an unrecognised failure as unknown', () => {
    expect(classifyGatewayFailure(new Error('something odd happened'))).toBe('unknown');
  });
});

describe('cooldown', () => {
  it('waits exactly as long as the provider asked', () => {
    const error = apiError(429, 'rate limit', { 'retry-after': '7' });
    expect(cooldownMsFor('rate-limit', error)).toBe(7_000);
  });

  it('falls back to a short wait when no header is present', () => {
    expect(cooldownMsFor('rate-limit', apiError(429, 'rate limit'))).toBe(COOLDOWN.rateLimitFallbackMs);
  });

  it('parks a billing failure for minutes, not seconds', () => {
    expect(cooldownMsFor('billing', apiError(402, 'insufficient credits'))).toBe(COOLDOWN.billingMs);
    expect(COOLDOWN.billingMs).toBeGreaterThan(COOLDOWN.rateLimitFallbackMs);
  });

  it('caps an absurd Retry-After instead of stalling the chain for hours', () => {
    const error = apiError(429, 'rate limit', { 'retry-after': '86400' });
    expect(cooldownMsFor('rate-limit', error)).toBe(COOLDOWN.maxWaitMs);
  });

  it('only billing and auth need a human', () => {
    expect(needsOperatorAction('billing')).toBe(true);
    expect(needsOperatorAction('auth')).toBe(true);
    expect(needsOperatorAction('rate-limit')).toBe(false);
    expect(needsOperatorAction('timeout')).toBe(false);
  });
});
