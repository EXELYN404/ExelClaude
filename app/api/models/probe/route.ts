import { NextRequest, NextResponse } from 'next/server';
import { generateText, stepCountIs, streamText, tool } from 'ai';
import { z } from 'zod';
import { requireUser } from '@/lib/auth/guards';
import { gatewayCandidates } from '@/lib/llm/gateways';
import { handleApiError } from '@/lib/utils/api-response';

/** Upstream errors quote URLs and key fragments; the probe is a browser call. */
function scrub(value: unknown): string {
  const raw = value instanceof Error ? value.message : String(value ?? '');
  return raw
    .replace(/sk-[A-Za-z0-9_-]{6,}/g, 'sk-***')
    .replace(/([?&](?:key|api_key)=)[^&\s]+/gi, '$1***')
    .slice(0, 220);
}

const writeTool = {
  write_file: tool({
    description: 'Write a file to the project.',
    inputSchema: z.object({ path: z.string(), content: z.string() }),
    execute: async ({ path }) => ({ ok: true, path }),
  }),
};

/**
 * Per-layer diagnostic: does this gateway answer at all, and does it answer when
 * tools are attached? `limit` keeps each call inside the 60s function budget.
 */
export async function GET(request: NextRequest) {
  try {
    await requireUser();
    const url = new URL(request.url);
    const offset = Math.max(0, Number(url.searchParams.get('offset') ?? 0) || 0);
    const limit = Math.min(6, Math.max(1, Number(url.searchParams.get('limit') ?? 3) || 3));
    const heavy = url.searchParams.get('heavy') === '1';
    const only = url.searchParams.get('only');
    const candidates = gatewayCandidates({ toolsOnly: true }).filter(
      (candidate) => !only || candidate.layerKey === only,
    );
    const slice = candidates.slice(offset, offset + limit);

    const results = await Promise.all(
      slice.map(async (candidate) => {
        const model = candidate.createModel();
        const started = Date.now();
        let text: { ok: boolean; ms: number; error?: string } = { ok: false, ms: 0 };
        try {
          await generateText({
            model,
            prompt: 'Balas satu kata: siap.',
            maxOutputTokens: 16,
            abortSignal: AbortSignal.timeout(15_000),
          });
          text = { ok: true, ms: Date.now() - started };
        } catch (error) {
          text = { ok: false, ms: Date.now() - started, error: scrub(error) };
        }

        // The agent streams; a gateway can pass generateText and still break
        // once the answer is a stream with tool calls in it.
        let stream: { ok: boolean; calls: number; ms: number; error?: string } = { ok: false, calls: 0, ms: 0 };
        const streamStarted = Date.now();
        try {
          const result = streamText({
            model,
            ...(heavy ? { system: 'Kamu adalah agen build. '.repeat(700) } : {}),
            prompt: 'Tulis file hello.txt berisi "halo" memakai tool write_file.',
            tools: writeTool,
            stopWhen: stepCountIs(2),
            maxOutputTokens: 128,
            abortSignal: AbortSignal.timeout(20_000),
          });
          await result.consumeStream();
          const calls = await result.toolCalls;
          stream = { ok: true, calls: calls?.length ?? 0, ms: Date.now() - streamStarted };
        } catch (error) {
          stream = { ok: false, calls: 0, ms: Date.now() - streamStarted, error: scrub(error) };
        }

        const toolStarted = Date.now();
        let tools: { ok: boolean; calls: number; ms: number; error?: string } = { ok: false, calls: 0, ms: 0 };
        try {
          const answer = await generateText({
            model,
            // A real turn carries a long system prompt; a free tier that only
            // survives the tiny probe fails here, which is the point.
            ...(heavy ? { system: 'Kamu adalah agen build. '.repeat(700) } : {}),
            prompt: 'Tulis file hello.txt berisi "halo" memakai tool write_file.',
            tools: writeTool,
            stopWhen: stepCountIs(2),
            maxOutputTokens: 128,
            abortSignal: AbortSignal.timeout(20_000),
          });
          tools = { ok: true, calls: answer.toolCalls?.length ?? 0, ms: Date.now() - toolStarted };
        } catch (error) {
          tools = { ok: false, calls: 0, ms: Date.now() - toolStarted, error: scrub(error) };
        }

        return { layer: candidate.layerKey, model: candidate.modelId, text, tools, stream };
      }),
    );

    return NextResponse.json(
      { success: true, offset, limit, total: candidates.length, results },
      { headers: { 'Cache-Control': 'no-store' } },
    );
  } catch (error) {
    return handleApiError(error, 'Model probe', 'Probe failed');
  }
}

export const runtime = 'nodejs';
export const maxDuration = 60;
export const dynamic = 'force-dynamic';
