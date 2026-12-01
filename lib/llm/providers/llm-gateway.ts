import type { GatewayProvider } from './types';

/**
 * LLM Gateway (https://llmgateway.io), OpenAI-compatible at
 * `https://api.llmgateway.io/v1`. `auto` is the gateway's own router: it picks
 * a provider per request from the models the organisation has configured.
 *
 * Billing is prepaid credits or bring-your-own-key, so a fresh key answers
 * HTTP 402 `billing_error` until credits or provider keys exist. Unlike Z.AI,
 * this provider does return real quota headers on every response —
 * `x-ratelimit-limit`, `x-ratelimit-remaining` and `x-ratelimit-reset` (epoch
 * seconds) — which the chain uses to switch before the limit is hit.
 */
export const llmGatewayProvider: GatewayProvider = {
  key: 'llm-gateway',
  apiKeyEnv: ['LLM_GATEWAY_API_KEY'],
  baseURL: 'https://api.llmgateway.io/v1',
  models: [
    {
      id: 'auto',
      modelEnv: 'LLM_GATEWAY_MODEL',
      // Empty credit balance: 402 on the first call, tools or not.
      supportsTools: false,
      supportsVision: true,
      firstTokenBudgetMs: 2_000,
    },
  ],
  quotaHeaders: ['x-ratelimit-limit', 'x-ratelimit-remaining', 'x-ratelimit-reset'],
};
