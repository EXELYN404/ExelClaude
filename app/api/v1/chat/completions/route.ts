import { NextRequest, NextResponse } from 'next/server';
import { requireUser } from '@/lib/auth/guards';
import { EXELYN_FREE_MODEL_ID } from '@/lib/constants/exelyn';
import { runUnifiedCompletion, type UnifiedMessage } from '@/lib/llm/unified';

interface OpenAIMessage {
  role?: string;
  content?: string | Array<{ type?: string; text?: string }>;
}

function toText(content: OpenAIMessage['content']): string {
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) {
    return content
      .map((part) => (part?.type === 'text' ? part.text ?? '' : ''))
      .join('\n')
      .trim();
  }
  return '';
}

/**
 * OpenAI-compatible endpoint. Any `model` in the request is normalised to the
 * branded id: upstream gateways cannot be selected or observed from outside.
 */
export async function POST(request: NextRequest) {
  try {
    await requireUser();
    const body = (await request.json().catch(() => null)) as {
      messages?: OpenAIMessage[];
      temperature?: number;
      max_tokens?: number;
    } | null;

    const messages: UnifiedMessage[] = (body?.messages ?? [])
      .map((message) => ({
        role: (message.role === 'system' || message.role === 'assistant' ? message.role : 'user') as UnifiedMessage['role'],
        content: toText(message.content),
      }))
      .filter((message) => message.content.length > 0);

    if (messages.length === 0) {
      return NextResponse.json({ error: 'messages is required' }, { status: 400 });
    }

    const result = await runUnifiedCompletion({
      messages,
      pool: messages.some((message) => message.role === 'assistant') ? 'B2' : 'A',
      temperature: body?.temperature,
      maxOutputTokens: body?.max_tokens,
    });

    return NextResponse.json(
      {
        id: `chatcmpl_exelyn_${Date.now()}`,
        object: 'chat.completion',
        created: Math.floor(Date.now() / 1000),
        model: EXELYN_FREE_MODEL_ID,
        choices: [
          {
            index: 0,
            finish_reason: 'stop',
            message: { role: 'assistant', content: result.text },
          },
        ],
      },
      { headers: { 'Cache-Control': 'no-store' } },
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to answer';
    return NextResponse.json({ error: { message, type: 'exelyn_error' } }, { status: 503 });
  }
}

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
