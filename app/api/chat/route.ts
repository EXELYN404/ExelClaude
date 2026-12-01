import { NextRequest, NextResponse } from 'next/server';
import { requireUser } from '@/lib/auth/guards';
import { EXELYN_FREE_MODEL_ID } from '@/lib/constants/exelyn';
import { generateImageMarkdown } from '@/lib/llm/pollinations-image';
import { isImageRequest } from '@/lib/llm/image-intent';
import { runUnifiedCompletion, type UnifiedMessage } from '@/lib/llm/unified';

/**
 * Minimal branded chat endpoint: `{ message }` in, one answer out. Project
 * conversations use `/api/chat/:projectId/act`; this is the stateless variant and
 * shares the same unified routing.
 */
export async function POST(request: NextRequest) {
  try {
    await requireUser();
    const body = (await request.json().catch(() => null)) as {
      message?: string;
      messages?: UnifiedMessage[];
      mode?: 'chat' | 'agent';
    } | null;

    const messages: UnifiedMessage[] =
      Array.isArray(body?.messages) && body.messages.length > 0
        ? body.messages
        : body?.message
          ? [{ role: 'user', content: body.message }]
          : [];

    const lastUser = [...messages].reverse().find((message) => message.role === 'user');
    if (!lastUser) return NextResponse.json({ error: 'message is required' }, { status: 400 });

    // Image requests never reach a text model: pool D is the image endpoint.
    if (isImageRequest(lastUser.content)) {
      return NextResponse.json(
        {
          model: EXELYN_FREE_MODEL_ID,
          kind: 'image',
          reply: await generateImageMarkdown(lastUser.content),
        },
        { headers: { 'Cache-Control': 'no-store' } },
      );
    }

    const result = await runUnifiedCompletion({
      messages,
      pool: body?.mode === 'agent' ? 'B2' : 'A',
    });

    return NextResponse.json(
      { model: EXELYN_FREE_MODEL_ID, kind: 'text', reply: result.text },
      { headers: { 'Cache-Control': 'no-store' } },
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to answer';
    return NextResponse.json({ error: message }, { status: 503 });
  }
}

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
