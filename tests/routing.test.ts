import { describe, expect, it } from 'vitest';
import {
  ROUTING,
  backoffForAttempt,
  createHealth,
  decideRotation,
  isPermanentError,
  rankCandidates,
} from '@/lib/llm/routing';

const NOW = 1_700_000_000_000;
const model = (id: string) => ({ id });

function healthySet(ids: string[]) {
  const states = new Map(ids.map((id) => [id, createHealth()]));
  return (id: string) => {
    const state = states.get(id);
    if (!state) throw new Error(`missing health for ${id}`);
    return state;
  };
}

describe('rankCandidates', () => {
  it('returns free models in a stable order when nothing is throttled', () => {
    const ids = ['a/free', 'b/free', 'c/free'];
    const ranked = rankCandidates(ids.map(model), healthySet(ids), null, NOW, 3);
    expect(ranked.map((entry) => entry.id)).toEqual(ids);
  });

  it('keeps the requested model first while it is healthy', () => {
    const ids = ['a/free', 'b/free', 'c/free'];
    const healthOf = healthySet(ids);
    healthOf('c/free').timestamps.push(NOW - 1000);
    const ranked = rankCandidates(ids.map(model), healthOf, 'c/free', NOW, 3);
    expect(ranked[0].id).toBe('c/free');
  });

  it('drops a model that is inside its rate-limit cooldown when others are healthy', () => {
    const ids = ['a/free', 'b/free'];
    const healthOf = healthySet(ids);
    healthOf('a/free').lastFailureAt = NOW - 1_000;
    const ranked = rankCandidates(ids.map(model), healthOf, null, NOW, 2);
    expect(ranked.map((entry) => entry.id)).toEqual(['b/free']);
  });

  it('skips a model that exhausted its per-window request budget', () => {
    const ids = ['a/free', 'b/free'];
    const healthOf = healthySet(ids);
    healthOf('a/free').timestamps = Array.from({ length: ROUTING.maxRequestsPerWindow }, () => NOW - 500);
    const ranked = rankCandidates(ids.map(model), healthOf, null, NOW, 2);
    expect(ranked[0].id).toBe('b/free');
  });

  it('still returns candidates when every model is cooling down', () => {
    const ids = ['a/free', 'b/free'];
    const healthOf = healthySet(ids);
    for (const id of ids) healthOf(id).lastFailureAt = NOW - 100;
    const ranked = rankCandidates(ids.map(model), healthOf, null, NOW, 2);
    expect(ranked).toHaveLength(2);
  });
});

describe('isPermanentError', () => {
  it('treats credential failures as permanent', () => {
    expect(isPermanentError({ status: 401 })).toBe(true);
    expect(isPermanentError({ status: 403 })).toBe(true);
    expect(isPermanentError(new Error('Invalid API key provided'))).toBe(true);
  });

  it('treats a missing model or a rejected payload as per-model, so it rotates', () => {
    expect(isPermanentError({ status: 404 })).toBe(false);
    expect(isPermanentError({ status: 400 })).toBe(false);
    expect(
      isPermanentError(
        new Error('The model `meta-llama/llama-4-scout` does not exist or you do not have access'),
      ),
    ).toBe(false);
  });

  it('treats rate limits, timeouts and 5xx as retryable', () => {
    expect(isPermanentError({ status: 429 })).toBe(false);
    expect(isPermanentError({ status: 503 })).toBe(false);
    expect(isPermanentError(new Error('OpenRouter sent no data within 30000ms'))).toBe(false);
    expect(isPermanentError(new Error('fetch failed'))).toBe(false);
  });
});

describe('decideRotation', () => {
  it('rotates to the next model after a 429 with no content streamed', () => {
    expect(decideRotation({ contentPublished: false, attemptsLeft: 2, error: { status: 429 } })).toEqual({
      rotate: true,
      reason: 'retryable-error',
    });
  });

  it('never rotates once content reached the client', () => {
    expect(decideRotation({ contentPublished: true, attemptsLeft: 2, error: { status: 429 } })).toEqual({
      rotate: false,
      reason: 'stream-already-started',
    });
  });

  it('rotates after partial content when the caller can restart the stream', () => {
    expect(
      decideRotation({ contentPublished: true, attemptsLeft: 2, error: { status: 500 }, restartable: true }),
    ).toEqual({ rotate: true, reason: 'retryable-error' });
  });

  it('never retries a permanent error', () => {
    expect(decideRotation({ contentPublished: false, attemptsLeft: 3, error: { status: 401 } })).toEqual({
      rotate: false,
      reason: 'permanent-error',
    });
  });

  it('rotates past a provider-scoped credential or billing error', () => {
    // Each gateway has its own key: a 401/402 from one says nothing about the next.
    for (const error of [{ status: 401 }, { status: 402 }, new Error('insufficient credits')]) {
      expect(
        decideRotation({ contentPublished: false, attemptsLeft: 3, error, providerScoped: true }),
      ).toEqual({ rotate: true, reason: 'retryable-error' });
    }
  });

  it('rotates past a failure after a side effect when nothing was published', () => {
    // The work is already saved; failing here would strand the turn.
    expect(
      decideRotation({
        contentPublished: false,
        attemptsLeft: 3,
        error: { status: 500 },
        providerScoped: true,
        sideEffectRan: true,
      }),
    ).toEqual({ rotate: true, reason: 'retryable-error' });
  });

  it('never replays a turn whose side effect ran after text was published', () => {
    expect(
      decideRotation({
        contentPublished: true,
        attemptsLeft: 3,
        error: { status: 500 },
        restartable: true,
        sideEffectRan: true,
      }),
    ).toEqual({ rotate: false, reason: 'side-effects-ran' });
  });

  it('stops when the attempt budget is exhausted', () => {
    expect(decideRotation({ contentPublished: false, attemptsLeft: 0, error: { status: 500 } })).toEqual({
      rotate: false,
      reason: 'no-attempts-left',
    });
  });
});

describe('backoffForAttempt', () => {
  it('grows with the attempt index but stays bounded', () => {
    expect(backoffForAttempt(0)).toBe(ROUTING.retryBackoffMs);
    expect(backoffForAttempt(1)).toBeGreaterThan(backoffForAttempt(0));
    expect(backoffForAttempt(50)).toBeLessThanOrEqual(2_000);
  });
});
