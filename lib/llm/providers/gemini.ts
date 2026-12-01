import type { GatewayProvider } from './types';

/** Google AI Studio. The only free upstream here that both reads images and calls tools. */
export const geminiProvider: GatewayProvider = {
  key: 'gemini',
  apiKeyEnv: ['GEMINI_API_KEY', 'GOOGLE_GENERATIVE_AI_API_KEY', 'GOOGLE_API_KEY'],
  baseURL: 'https://generativelanguage.googleapis.com/v1beta/openai',
  models: [
    {
      // Alias kept by Google; answers fast when the fleet is not under load.
      id: 'gemini-flash-latest',
      modelEnv: 'GEMINI_MODEL',
      supportsTools: true,
      supportsVision: true,
      firstTokenBudgetMs: 8_000,
    },
    {
      // 2.0/2.5 ids are retired for new keys; this is the current generation.
      id: 'gemini-3.8-flash',
      modelEnv: 'GEMINI_CODE_MODEL',
      supportsTools: true,
      supportsVision: true,
      firstTokenBudgetMs: 25_000,
    },
  ],
  quotaHeaders: [],
};
