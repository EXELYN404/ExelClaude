import type { GatewayProvider } from './types';

/** SambaNova free tier: fast Llama 3.3 70B and DeepSeek V3. */
export const sambanovaProvider: GatewayProvider = {
  key: 'sambanova',
  apiKeyEnv: ['SAMBANOVA_API_KEY'],
  baseURL: 'https://api.sambanova.ai/v1',
  models: [
    {
      id: 'Meta-Llama-3.3-70B-Instruct',
      modelEnv: 'SAMBANOVA_MODEL',
      supportsTools: true,
      firstTokenBudgetMs: 6_000,
    },
    {
      id: 'DeepSeek-V3-0324',
      modelEnv: 'SAMBANOVA_CODE_MODEL',
      supportsTools: true,
      firstTokenBudgetMs: 6_000,
    },
  ],
  quotaHeaders: [],
};
