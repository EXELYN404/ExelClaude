/**
 * POST /api/enhance-prompt
 *
 * Turns a short request ("buatkan landing page") into a structured, technical
 * prompt the agent can execute in one pass. Uses the two fastest upstreams with
 * a hard 4s budget: a slow rewrite is worse than no rewrite.
 */

import { NextResponse } from 'next/server';
import { generateText } from 'ai';
import { isHttpError, requireUser } from '@/lib/auth/guards';
import { gatewayCandidates } from '@/lib/llm/gateways';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 30;

const TIMEOUT_MS = 4_000;
const MAX_INPUT_CHARS = 4_000;
const MAX_OUTPUT_CHARS = 2_500;

const SYSTEM = `You rewrite short user requests into precise, executable prompts for a coding agent that builds web apps (Next.js 15 App Router, React, TypeScript, Tailwind).

Rules:
- Answer in the user's language (Indonesian when the request is Indonesian).
- Output ONLY the rewritten prompt: no preamble, no quotes, no markdown fences around the whole answer.
- Keep it compact (max 160 words) and structured: goal, screens/sections, data/state, style direction, constraints.
- Preserve every concrete detail the user gave (names, colours, copy, numbers). Never invent a product name.
- If the request is already precise, tighten the wording instead of padding it.`;

const CHAT_SYSTEM = `${SYSTEM}

This prompt is for a plain chat answer (no file edits): ask for a clear, well-scoped explanation instead of a build plan.`;

export async function POST(request: Request) {
  try {
    await requireUser();

    const body = (await request.json().catch(() => ({}))) as {
      prompt?: unknown;
      mode?: unknown;
    };
    const prompt = typeof body.prompt === 'string' ? body.prompt.trim() : '';
    if (!prompt) {
      return NextResponse.json({ success: false, error: 'prompt is required' }, { status: 400 });
    }

    const candidates = gatewayCandidates({ toolsOnly: false, profile: 'fast-chat' }).slice(0, 3);
    if (candidates.length === 0) {
      return NextResponse.json(
        { success: false, error: 'Belum ada penyedia model yang aktif.' },
        { status: 503 },
      );
    }

    const system = body.mode === 'chat' ? CHAT_SYSTEM : SYSTEM;
    const startedAt = Date.now();

    for (const candidate of candidates) {
      const attemptStartedAt = Date.now();
      try {
        const { text } = await generateText({
          model: candidate.createModel(),
          system,
          prompt: prompt.slice(0, MAX_INPUT_CHARS),
          temperature: 0.4,
          maxRetries: 0,
          abortSignal: AbortSignal.timeout(TIMEOUT_MS),
        });
        const enhanced = text.trim().replace(/^```[a-z]*\n?|```$/g, '').trim();
        if (!enhanced) throw new Error('empty rewrite');
        console.log(
          `[Enhance] provider=${candidate.layerKey ?? 'openrouter'} model=${candidate.modelId ?? candidate.id} ` +
            `${Date.now() - attemptStartedAt}ms total=${Date.now() - startedAt}ms`,
        );
        return NextResponse.json({
          success: true,
          prompt: enhanced.slice(0, MAX_OUTPUT_CHARS),
        });
      } catch (error) {
        console.log(
          `[Enhance] fail provider=${candidate.layerKey ?? 'openrouter'} ${Date.now() - attemptStartedAt}ms ` +
            `error=${(error instanceof Error ? error.message : String(error)).slice(0, 120)}`,
        );
      }
    }

    return NextResponse.json(
      { success: false, error: 'Perjelas prompt sedang sibuk. Coba lagi sebentar.' },
      { status: 503 },
    );
  } catch (error) {
    if (isHttpError(error)) {
      return NextResponse.json(
        { success: false, error: error.message },
        { status: error.status },
      );
    }
    console.error('[Enhance] Failed:', error);
    return NextResponse.json({ success: false, error: 'Failed to enhance prompt' }, { status: 500 });
  }
}
