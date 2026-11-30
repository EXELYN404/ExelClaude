import type { GatewayProvider } from './types';

/** GitHub Models, authenticated with the user's own OAuth token (no extra key). */
export const githubModelsProvider: GatewayProvider = {
  key: 'github-models',
  apiKeyEnv: ['GITHUB_TOKEN'],
  baseURL: 'https://models.github.ai/inference',
  models: [
    { id: 'openai/gpt-4o-mini', modelEnv: 'GITHUB_MODELS_MODEL', supportsTools: true, supportsVision: true },
  ],
  quotaHeaders: [],
};
