import { describe, expect, it } from 'vitest';
import { assertFreeModelId, isFreeModelId, PaidModelBlockedError } from '@/lib/llm/free-guard';
import { COOLDOWN } from '@/lib/llm/gateway-health';
import { gatewayHealthSnapshot } from '@/lib/llm/gateways';

describe('free guard', () => {
  it('rejects OpenRouter ids without a free marker', () => {
    expect(isFreeModelId('openrouter', 'openai/gpt-4o')).toBe(false);
    expect(isFreeModelId('openrouter', 'anthropic/claude-3.5-sonnet')).toBe(false);
    expect(isFreeModelId('openrouter', 'google/gemma-4-31b-it:free')).toBe(true);
    expect(isFreeModelId('openrouter', 'openrouter/free')).toBe(true);
  });

  it('rejects the Pollinations paid ids', () => {
    expect(isFreeModelId('pollinations', 'openai')).toBe(false);
    expect(isFreeModelId('pollinations', 'deepseek')).toBe(false);
    expect(isFreeModelId('pollinations', 'mistral')).toBe(true);
  });

  it('only allows Zen ids from the curated free list', () => {
    expect(isFreeModelId('opencode-zen', 'some-paid-model')).toBe(false);
    expect(isFreeModelId('opencode-zen', 'deepseek-v4.1-flash-free')).toBe(true);
  });

  it('only allows the free router ids for kilo and llm-gateway', () => {
    expect(isFreeModelId('kilo', 'kilo-auto/free')).toBe(true);
    expect(isFreeModelId('kilo', 'anthropic/claude-opus')).toBe(false);
    expect(isFreeModelId('llm-gateway', 'auto')).toBe(true);
    expect(isFreeModelId('llm-gateway', 'gpt-4o')).toBe(false);
  });

  it('rejects an id the provider never declared', () => {
    expect(isFreeModelId('groq', 'openai/gpt-oss-120b')).toBe(true);
    expect(isFreeModelId('groq', 'meta-llama/llama-4-scout-99b')).toBe(false);
    expect(isFreeModelId('unknown-provider', 'anything')).toBe(false);
  });

  it('throws a typed error instead of sending the request', () => {
    expect(() => assertFreeModelId('openrouter', 'openai/gpt-4o')).toThrow(PaidModelBlockedError);
    expect(() => assertFreeModelId('groq', 'openai/gpt-oss-120b')).not.toThrow();
  });
});

describe('cooldown policy', () => {
  it('uses one minute for a per-minute window and fifteen for a daily cap', () => {
    expect(COOLDOWN.rateLimitFallbackMs).toBe(60_000);
    expect(COOLDOWN.dailyMs).toBe(15 * 60_000);
    expect(COOLDOWN.maxWaitMs).toBeGreaterThanOrEqual(COOLDOWN.dailyMs);
  });

  it('reports every configured layer in the health snapshot', () => {
    const snapshot = gatewayHealthSnapshot();
    expect(Array.isArray(snapshot.rows)).toBe(true);
    expect(snapshot.ok + snapshot.cooling).toBe(snapshot.rows.length);
    for (const row of snapshot.rows) {
      expect(row.label).toMatch(/^Gateway [A-Z]$/);
      expect(['ok', 'cooldown', 'blocked', 'low-quota']).toContain(row.state);
    }
  });
});
