import { NextRequest, NextResponse } from 'next/server';
import { requireUser } from '@/lib/auth/guards';
import { pollinationsApiKey, upstreamImageUrl } from '@/lib/llm/pollinations-image';

/**
 * Image proxy for generated pictures. The browser never sees the upstream host
 * or the key: renders as a same-origin `<img>` inside the chat bubble.
 */
export async function GET(request: NextRequest) {
  try {
    await requireUser();
    const params = request.nextUrl.searchParams;
    const prompt = params.get('prompt')?.trim();
    if (!prompt) {
      return NextResponse.json({ error: 'prompt is required' }, { status: 400 });
    }

    const key = pollinationsApiKey();
    const upstream = upstreamImageUrl(prompt.slice(0, 500), {
      width: Number(params.get('w')) || undefined,
      height: Number(params.get('h')) || undefined,
      seed: params.get('seed') ? Number(params.get('seed')) : undefined,
      model: params.get('model') ?? undefined,
    });

    const response = await fetch(upstream, {
      headers: key ? { Authorization: `Bearer ${key}` } : undefined,
      signal: AbortSignal.timeout(45_000),
    });
    if (!response.ok || !response.body) {
      return NextResponse.json({ error: 'Image generation failed' }, { status: 502 });
    }

    return new NextResponse(response.body, {
      status: 200,
      headers: {
        'Content-Type': response.headers.get('content-type') ?? 'image/jpeg',
        'Cache-Control': 'public, max-age=3600, immutable',
      },
    });
  } catch (error) {
    const status = error instanceof Error && /unauthorized|401/i.test(error.message) ? 401 : 500;
    return NextResponse.json({ error: 'Gagal membuat gambar' }, { status });
  }
}

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
