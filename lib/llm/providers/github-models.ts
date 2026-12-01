import type { GatewayProvider } from './types';

/**
 * GitHub Models, authenticated with the user's own OAuth token (no extra key).
 * Second in every text/coding pool: it is free, reliable, and keeps Pollinations
 * quota for image work.
 */
export const githubModelsProvider: GatewayProvider = {
  key: 'github-models',
  apiKeyEnv: ['GITHUB_TOKEN'],
  baseURL: 'https://models.github.ai/inference',
  models: [
    { id: 'openai/gpt-4o-mini', modelEnv: 'GITHUB_MODELS_MODEL', supportsTools: false, supportsVision: true, pools: ['A', 'B1', 'B2', 'C'] },
    { id: 'openai/gpt-4o', supportsTools: false, supportsVision: true, pools: ['A', 'B1', 'B2', 'C'] },
    { id: 'meta/Llama-3.3-70B-Instruct', supportsTools: false, pools: ['A', 'B1', 'B2'] },
    { id: 'deepseek/DeepSeek-R1', supportsTools: false, pools: ['B1', 'B2'] },
    { id: 'qwen/qwen2.5-coder-32b-instruct', supportsTools: false, pools: ['B2'] },
  ],
  quotaHeaders: [],
};
