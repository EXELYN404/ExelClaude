import type { GatewayProvider } from './types';

const accountId = process.env.CLOUDFLARE_ACCOUNT_ID ?? '';

/**
 * Cloudflare Workers AI free tier (10k neurons/day). Qwen2.5-Coder-32B is the
 * best coder the free plan offers, but it returns tool calls in a non-standard
 * `content` object, so it stays chat-only; Llama 3.3 70B answers with real
 * `tool_calls` and carries agent turns.
 */
export const cloudflareProvider: GatewayProvider = {
  key: 'cloudflare',
  apiKeyEnv: ['CLOUDFLARE_API_TOKEN'],
  baseURL: accountId
    ? `https://api.cloudflare.com/client/v4/accounts/${accountId}/ai/v1`
    : '',
  models: [
    {
      id: '@cf/qwen/qwen2.5-coder-32b-instruct',
      modelEnv: 'CLOUDFLARE_CODE_MODEL',
      supportsTools: false,
      firstTokenBudgetMs: 6_000,
    },
    {
      id: '@cf/meta/llama-3.3-70b-instruct-fp8-fast',
      modelEnv: 'CLOUDFLARE_AGENT_MODEL',
      // Workers AI answers 400 as soon as `tools` is in the body.
      supportsTools: false,
      firstTokenBudgetMs: 6_000,
    },
    {
      // Reads images for the blind text brains in about a second, which no
      // other free reader here manages; it never answers a turn itself.
      id: '@cf/meta/llama-4-scout-17b-16e-instruct',
      modelEnv: 'CLOUDFLARE_VISION_MODEL',
      supportsTools: false,
      supportsVision: true,
      visionOnly: true,
      firstTokenBudgetMs: 8_000,
    },
  ],
  quotaHeaders: [],
};
