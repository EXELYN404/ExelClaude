import 'server-only';

import { createOpenAI } from '@ai-sdk/openai';
import type { LanguageModel } from 'ai';

export { EXELYN_FREE_MODEL_ID, EXELYN_FREE_MODEL_NAME } from '@/lib/constants/exelyn';
import { EXELYN_FREE_MODEL_ID } from '@/lib/constants/exelyn';

const GATEWAY_BASE_URL = 'https://api.kilo.ai/api/openrouter';
const GATEWAY_MODEL = 'kilo-auto/free';

export function hasExelynFreeKey(): boolean {
  return Boolean(process.env.KILO_API_KEY?.trim());
}

/** Server-side model backed by the developer key, so users need no key of their own. */
export function createExelynFreeModel(): LanguageModel {
  const provider = createOpenAI({
    baseURL: GATEWAY_BASE_URL,
    apiKey: process.env.KILO_API_KEY ?? '',
    name: 'exelyn-free',
  });
  return provider.chat(GATEWAY_MODEL);
}

const NEUTRAL_FAILURE =
  'EXELYN Auto-Free sedang sibuk dan tidak bisa menjawab saat ini. Coba lagi sebentar lagi, atau pilih model lain di pemilih model.';

/**
 * Upstream identity stays server-side: the user only ever sees EXELYN branding
 * and an actionable message, never a third-party host or model name.
 */
export function neutralizeFreeModelError(error: unknown): Error {
  const raw = error instanceof Error ? error.message : String(error ?? '');
  if (/401|403|unauthorized|invalid api key/i.test(raw)) {
    return new Error('EXELYN Auto-Free belum dikonfigurasi dengan benar. Hubungi administrator, atau pilih model lain.');
  }
  if (/429|rate limit|quota/i.test(raw)) {
    return new Error('Kuota EXELYN Auto-Free untuk saat ini habis. Coba lagi beberapa menit lagi, atau pilih model lain.');
  }
  return new Error(NEUTRAL_FAILURE);
}
