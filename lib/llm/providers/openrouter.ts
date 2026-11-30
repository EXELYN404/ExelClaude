import type { GatewayProvider } from './types';

/**
 * OpenRouter's free router. The account shares one daily free quota, so this
 * layer is the last resort rather than a primary.
 */
export const openRouterProvider: GatewayProvider = {
  key: 'openrouter',
  apiKeyEnv: ['OPENROUTER_API_KEY'],
  baseURL: 'https://openrouter.ai/api/v1',
  models: [
    { id: 'openrouter/free', modelEnv: 'OPENROUTER_FREE_MODEL', supportsTools: true, firstTokenBudgetMs: 1_000 },
    // The free catalogue does carry image readers; they share the same daily
    // quota as everything else, so they are readers only, never the brain.
    {
      id: 'google/gemma-4-31b-it:free',
      modelEnv: 'OPENROUTER_VISION_MODEL',
      supportsTools: false,
      supportsVision: true,
      visionOnly: true,
      firstTokenBudgetMs: 10_000,
    },
  ],
  headers: {
    'HTTP-Referer': process.env.NEXT_PUBLIC_APP_URL || 'https://exelyn.ai',
    'X-Title': 'EXELYN AI',
  },
  quotaHeaders: [],
};
