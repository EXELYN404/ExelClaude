import type { GatewayProvider } from './types';

/**
 * Cerebras free tier: 1M tokens/day and by far the fastest tokens of any
 * upstream here. Qwen3-Coder-480B is the strongest free coder available, so it
 * sits right behind Kilo for code work.
 */
export const cerebrasProvider: GatewayProvider = {
  key: 'cerebras',
  apiKeyEnv: ['CEREBRAS_API_KEY'],
  baseURL: 'https://api.cerebras.ai/v1',
  models: [
    {
      id: 'qwen-3-coder-480b',
      modelEnv: 'CEREBRAS_CODE_MODEL',
      supportsTools: true,
      firstTokenBudgetMs: 3_000,
    },
    {
      id: 'gpt-oss-120b',
      modelEnv: 'CEREBRAS_MODEL',
      supportsTools: true,
      firstTokenBudgetMs: 3_000,
    },
  ],
  quotaHeaders: [],
};
