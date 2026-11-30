import type { GatewayProvider } from './types';

/** Kilo's free router. Text only: it answers 404 "no endpoints support image input". */
export const kiloProvider: GatewayProvider = {
  key: 'kilo',
  apiKeyEnv: ['KILO_API_KEY'],
  baseURL: 'https://api.kilo.ai/api/openrouter',
  models: [{ id: 'kilo-auto/free', modelEnv: 'KILO_MODEL', supportsTools: true, firstTokenBudgetMs: 2_000 }],
  quotaHeaders: [],
};
