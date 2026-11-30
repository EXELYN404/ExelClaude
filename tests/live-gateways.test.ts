import { describe, expect, it } from 'vitest';
import { generateText, tool } from 'ai';
import { z } from 'zod';
import { classifyGatewayFailure } from '@/lib/llm/gateway-health';

/**
 * Opt-in smoke test against the real providers. Skipped in normal runs because
 * it spends free-tier quota and needs the keys:
 *
 *   LIVE_GATEWAY_PROBE=1 npx vitest run tests/live-gateways.test.ts
 */
const live = Boolean(process.env.LIVE_GATEWAY_PROBE);

describe.skipIf(!live)('live gateways', () => {
  it('Z.AI answers through the real adapter without leaking reasoning', async () => {
    const { gatewayCandidates } = await import('@/lib/llm/gateways');
    const candidate = gatewayCandidates({ toolsOnly: true }).find((entry) => entry.layerKey === 'zai');
    expect(candidate).toBeDefined();

    const startedAt = Date.now();
    const result = await generateText({
      model: candidate!.createModel(),
      prompt: 'Sebutkan 2 warna dalam bahasa Indonesia, satu baris.',
      maxOutputTokens: 300,
    });
    const elapsed = Date.now() - startedAt;

    expect(result.text.trim().length).toBeGreaterThan(0);
    expect(result.text).not.toContain('reasoning_content');
    // The free tier queues: 2.8s to 60s for the same prompt. Only report it.
    console.log(`[probe] zai answered in ${elapsed}ms`);
  }, 120_000);

  it('Z.AI emits native tool calls', async () => {
    const { gatewayCandidates } = await import('@/lib/llm/gateways');
    const candidate = gatewayCandidates({ toolsOnly: true }).find((entry) => entry.layerKey === 'zai');

    const result = await generateText({
      model: candidate!.createModel(),
      prompt: 'Panggil tool ping dengan kota Jakarta.',
      tools: {
        ping: tool({
          description: 'Ping a city',
          inputSchema: z.object({ city: z.string() }),
        }),
      },
      toolChoice: { type: 'tool', toolName: 'ping' },
      maxOutputTokens: 300,
    });

    expect(result.toolCalls[0]?.toolName).toBe('ping');
    expect(result.toolCalls[0]?.input).toMatchObject({ city: expect.stringMatching(/jakarta/i) });
  }, 120_000);

  it('LLM Gateway reports its credit state as billing, not as a broken app', async () => {
    const { gatewayCandidates, markGatewayBlocked, layerBlockedMs } = await import('@/lib/llm/gateways');
    const candidate = gatewayCandidates({ toolsOnly: true }).find(
      (entry) => entry.layerKey === 'llm-gateway',
    );
    if (!candidate) return; // key not configured here

    let error: unknown = null;
    try {
      await generateText({
        model: candidate.createModel(),
        prompt: 'Say OK.',
        maxOutputTokens: 16,
      });
    } catch (caught) {
      error = caught;
    }

    if (error === null) {
      // Credits or a BYOK provider key exist: the layer is simply healthy.
      expect(true).toBe(true);
      return;
    }

    expect(classifyGatewayFailure(error)).toBe('billing');
    expect(markGatewayBlocked(candidate.layer, error)).toBe(true);
    expect(layerBlockedMs(candidate.layer)).toBeGreaterThan(60_000);
  }, 120_000);
});
