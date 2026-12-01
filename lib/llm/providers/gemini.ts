import type { GatewayProvider } from './types';

/** Google AI Studio. The only free upstream here that both reads images and calls tools. */
export const geminiProvider: GatewayProvider = {
  key: 'gemini',
  apiKeyEnv: ['GEMINI_API_KEY', 'GOOGLE_GENERATIVE_AI_API_KEY', 'GOOGLE_API_KEY'],
  baseURL: 'https://generativelanguage.googleapis.com/v1beta/openai',
  models: [
    {
      id: 'gemini-2.0-flash',
      modelEnv: 'GEMINI_MODEL',
      supportsTools: true,
      supportsVision: true,
      firstTokenBudgetMs: 2_000,
    },
    {
      id: 'gemini-2.5-flash',
      modelEnv: 'GEMINI_CODE_MODEL',
      supportsTools: true,
      supportsVision: true,
      firstTokenBudgetMs: 3_000,
    },
  ],
  quotaHeaders: [],
};
