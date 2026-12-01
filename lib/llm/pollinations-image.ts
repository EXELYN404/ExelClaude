import 'server-only';

import { imagePromptFrom } from './image-intent';

/** Flux is the free tier's default image model. */
export const POLLINATIONS_IMAGE_MODEL = process.env.POLLINATIONS_IMAGE_MODEL?.trim() || 'flux';
export const POLLINATIONS_IMAGE_BASE = 'https://gen.pollinations.ai/image';

export interface ImageOptions {
  width?: number;
  height?: number;
  seed?: number;
  model?: string;
}

export function pollinationsApiKey(): string {
  return process.env.POLLINATIONS_API_KEY?.trim() ?? '';
}

/**
 * Upstream URL. The key is sent as a bearer header by the proxy route, never in
 * this URL, so it cannot leak through a referrer or the chat transcript.
 */
export function upstreamImageUrl(prompt: string, options: ImageOptions = {}): string {
  const params = new URLSearchParams({
    model: options.model ?? POLLINATIONS_IMAGE_MODEL,
    nologo: 'true',
    width: String(options.width ?? 1024),
    height: String(options.height ?? 1024),
  });
  if (options.seed !== undefined) params.set('seed', String(options.seed));
  return `${POLLINATIONS_IMAGE_BASE}/${encodeURIComponent(prompt)}?${params.toString()}`;
}

/** Same-origin URL the chat renders; the route adds the credential. */
export function imageProxyUrl(prompt: string, options: ImageOptions = {}): string {
  const params = new URLSearchParams({ prompt });
  if (options.width) params.set('w', String(options.width));
  if (options.height) params.set('h', String(options.height));
  if (options.seed !== undefined) params.set('seed', String(options.seed));
  if (options.model) params.set('model', options.model);
  return `/api/images/generate?${params.toString()}`;
}

/** Markdown the chat bubble renders as a picture, not as a link. */
export function imageMarkdown(prompt: string, options: ImageOptions = {}): string {
  const alt = prompt.replace(/[\[\]\n\r]/g, ' ').slice(0, 120);
  return `![${alt}](${imageProxyUrl(prompt, options)})`;
}

/**
 * Warm the upstream once so a rejected key or an unknown model surfaces as a
 * readable message instead of a broken image in the transcript.
 */
export async function assertImageUpstream(prompt: string, options: ImageOptions = {}): Promise<void> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 20_000);
  try {
    const key = pollinationsApiKey();
    const response = await fetch(upstreamImageUrl(prompt, options), {
      headers: key ? { Authorization: `Bearer ${key}` } : undefined,
      signal: controller.signal,
    });
    if (!response.ok) {
      throw new Error(`EXELYN belum bisa membuat gambar sekarang (${response.status}). Coba lagi sebentar lagi.`);
    }
    await response.body?.cancel().catch(() => undefined);
  } finally {
    clearTimeout(timer);
  }
}

/** Agent + chat entry point: generate and return the markdown to publish. */
export async function generateImageMarkdown(
  message: string,
  options: ImageOptions = {},
): Promise<string> {
  const prompt = imagePromptFrom(message);
  await assertImageUpstream(prompt, options);
  return `${imageMarkdown(prompt, options)}\n\nGambar dibuat dengan ${'EXELYN Auto-Free'}.`;
}
