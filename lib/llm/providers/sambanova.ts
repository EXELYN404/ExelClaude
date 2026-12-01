import type { GatewayProvider } from './types';

/** SambaNova free tier. Only GLM-5.3 answers without a payment method attached. */
export const sambanovaProvider: GatewayProvider = {
  key: 'sambanova',
  apiKeyEnv: ['SAMBANOVA_API_KEY'],
  baseURL: 'https://api.sambanova.ai/v1',
  models: [
    {
      id: 'GLM-5.3',
      modelEnv: 'SAMBANOVA_MODEL',
      // Answers 402 "a payment method is required" before it calls a tool.
      supportsTools: false,
      firstTokenBudgetMs: 8_000,
    },
  ],
  quotaHeaders: [],
};
