import type { GatewayProvider } from './types';

/**
 * Pollinations AI — OpenAI-compatible text gateway at
 * `https://gen.pollinations.ai/v1`, plus a Flux image endpoint the router calls
 * directly (see `lib/llm/pollinations-image.ts`).
 *
 * Every model below is free on the anonymous/free tier; the key only raises the
 * limits, so the tier stays at zero spend.
 */
export const POLLINATIONS_BASE_URL = 'https://gen.pollinations.ai/v1';
export const POLLINATIONS_IMAGE_URL = 'https://gen.pollinations.ai/image';

export const pollinationsProvider: GatewayProvider = {
  key: 'pollinations',
  apiKeyEnv: ['POLLINATIONS_API_KEY'],
  baseURL: POLLINATIONS_BASE_URL,
  models: [
    // General chat (pool A) and planning (pool B1).
    { id: 'openai', modelEnv: 'POLLINATIONS_TEXT_MODEL', supportsTools: true, supportsVision: true, pools: ['A', 'B1', 'B2', 'C'] },
    { id: 'mistral', supportsTools: true, pools: ['A'] },
    { id: 'qwen', supportsTools: true, pools: ['A', 'B1'] },
    // Reasoning / planning (pool B1) and coding (pool B2).
    { id: 'deepseek', modelEnv: 'POLLINATIONS_REASONING_MODEL', supportsTools: true, pools: ['B1', 'B2'] },
    { id: 'qwen-coder', supportsTools: true, pools: ['B2'] },
  ],
  quotaHeaders: [],
};
