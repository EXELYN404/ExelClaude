import type { GatewayProvider } from './types';

/**
 * Groq free tier. `gpt-oss-120b` answers in ~150ms and is the only tool-capable
 * free model on this account, so it leads the chain; the 20B is a second shot
 * for when the 120B is rate limited.
 */
export const groqProvider: GatewayProvider = {
  key: 'groq',
  apiKeyEnv: ['GROQ_API_KEY'],
  baseURL: 'https://api.groq.com/openai/v1',
  models: [
    { id: 'openai/gpt-oss-120b', modelEnv: 'GROQ_MODEL', supportsTools: true },
    { id: 'openai/gpt-oss-20b', supportsTools: true },
    // Llama 4 is multimodal on Groq and its free quota is far larger than
    // OpenRouter's 50/day, so these read images when nothing else can.
    {
      id: 'meta-llama/llama-4-scout-17b-16e-instruct',
      modelEnv: 'GROQ_VISION_MODEL',
      supportsTools: false,
      supportsVision: true,
      visionOnly: true,
      firstTokenBudgetMs: 8_000,
    },
    {
      id: 'meta-llama/llama-4-maverick-17b-128e-instruct',
      modelEnv: 'GROQ_VISION_FALLBACK_MODEL',
      supportsTools: false,
      supportsVision: true,
      visionOnly: true,
      firstTokenBudgetMs: 8_000,
    },
  ],
  quotaHeaders: [],
};
