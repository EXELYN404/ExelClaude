import type { GatewayProvider } from './types';

/** NVIDIA NIM: free developer credits, OpenAI-compatible. */
export const nvidiaProvider: GatewayProvider = {
  key: 'nvidia',
  apiKeyEnv: ['NVIDIA_API_KEY'],
  baseURL: 'https://integrate.api.nvidia.com/v1',
  models: [
    {
      id: 'qwen/qwen3-coder-480b-a35b-instruct',
      modelEnv: 'NVIDIA_CODE_MODEL',
      supportsTools: true,
      firstTokenBudgetMs: 8_000,
    },
    {
      id: 'deepseek-ai/deepseek-v3.1',
      modelEnv: 'NVIDIA_MODEL',
      supportsTools: true,
      firstTokenBudgetMs: 8_000,
    },
  ],
  quotaHeaders: [],
};
