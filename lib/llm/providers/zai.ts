import type { GatewayProvider } from './types';

/**
 * Z.AI (Zhipu GLM), OpenAI-compatible endpoint documented at
 * https://docs.z.ai/api-reference/llm/chat-completion — base URL
 * `https://api.z.ai/api/paas/v4`, model ids verified against `GET /models`.
 *
 * `glm-4.5-flash` is the free model on this account; the paid GLM models answer
 * HTTP 429 code 1113 ("insufficient balance") until a resource package exists.
 * The GLM-4.5 family is a reasoning model: left alone it streams
 * `reasoning_content` for 15-20s before the first visible token, so thinking is
 * disabled per request (1.5s answers when the free tier is healthy). Tools work
 * natively; images are not advertised.
 *
 * The free tier is shared and queueing is visible: measured 2.8s, 14s and 60s
 * for the same prompt, plus HTTP 1305 "service may be temporarily overloaded".
 * Hence the wide first-token budget and a late position in the chain.
 *
 * Z.AI returns no rate-limit headers, only `x-request-id`, so this layer can be
 * paced by 429 responses only — never by a live remaining-quota figure.
 */
export const zaiProvider: GatewayProvider = {
  key: 'zai',
  apiKeyEnv: ['ZAI_API_KEY'],
  baseURL: 'https://api.z.ai/api/paas/v4',
  models: [
    {
      id: 'glm-4.5-flash',
      modelEnv: 'ZAI_MODEL',
      supportsTools: true,
      firstTokenBudgetMs: 9_000,
    },
  ],
  extraBody: { thinking: { type: 'disabled' } },
  quotaHeaders: [],
};
