import type { GatewayProvider } from './types';

/** Kilo's free router. Text only: it answers 404 "no endpoints support image input". */
export const kiloProvider: GatewayProvider = {
  key: 'kilo',
  apiKeyEnv: ['KILO_API_KEY'],
  baseURL: 'https://api.kilo.ai/api/openrouter',
  // The free router rejects any request that carries `tools`.
  models: [{ id: 'kilo-auto/free', modelEnv: 'KILO_MODEL', supportsTools: false, firstTokenBudgetMs: 2_000 }],
  quotaHeaders: [],
};
