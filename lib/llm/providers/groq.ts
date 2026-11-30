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
  ],
  quotaHeaders: [],
};
