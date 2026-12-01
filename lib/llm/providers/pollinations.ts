import type { GatewayProvider, ProviderModelSpec } from './types';

/**
 * Pollinations AI — OpenAI-compatible text gateway at
 * `https://gen.pollinations.ai/v1`, plus a Flux image endpoint the router calls
 * directly (see `lib/llm/pollinations-image.ts`).
 *
 * Only the anonymous/free tier is allowed: the `openai` and `deepseek` ids bill
 * the account's paid balance and answer `402 / "This model uses the paid
 * balance only"`. The allowlist below is the single source of truth, so a stale
 * id can never reach the gateway.
 */
export const POLLINATIONS_BASE_URL = 'https://gen.pollinations.ai/v1';
export const POLLINATIONS_IMAGE_URL = 'https://gen.pollinations.ai/image';

/** Free text ids only. Adding a paid id here breaks the zero-spend guarantee. */
export const POLLINATIONS_FREE_TEXT_MODELS = ['openai-fast', 'mistral', 'qwen-coder'] as const;

const FREE_SET: ReadonlySet<string> = new Set(POLLINATIONS_FREE_TEXT_MODELS);

const POLLINATIONS_MODELS: ProviderModelSpec[] = [
    // Fast chat (pool A), planning (B1) and vision-friendly turns (C).
    // Reasoning model: with tools attached it spends the whole output budget thinking.
    { id: 'openai-fast', modelEnv: 'POLLINATIONS_TEXT_MODEL', supportsTools: false, supportsVision: true, pools: ['A', 'C'] },
    { id: 'mistral', supportsTools: true, pools: ['A'] },
    // Coding (pool B2). Image work uses the Flux endpoint, never a text model.
    { id: 'qwen-coder', supportsTools: true, pools: ['B2'] },
];

export const pollinationsProvider: GatewayProvider = {
  key: 'pollinations',
  apiKeyEnv: ['POLLINATIONS_API_KEY'],
  baseURL: POLLINATIONS_BASE_URL,
  // Belt and braces: the allowlist filters whatever a future edit adds here.
  models: POLLINATIONS_MODELS.filter((model) => FREE_SET.has(model.id)),
  quotaHeaders: [],
};

export function isPollinationsFreeModel(id: string | null | undefined): boolean {
  return Boolean(id) && FREE_SET.has(id as string);
}
