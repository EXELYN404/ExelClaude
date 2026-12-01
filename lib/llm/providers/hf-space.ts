import type { GatewayProvider } from './types';

/**
 * Self-hosted llama.cpp router on a Hugging Face Space. The Space URL is the
 * switch: until `HF_SPACE_LLM_URL` points at a running Space the provider is
 * inactive, because a free HF account cannot host a Docker Space (PRO only).
 * `HF_SPACE_API_KEY` is a dummy value; the router accepts any bearer token.
 */
export const hfSpaceProvider: GatewayProvider = {
  key: 'hf-space',
  apiKeyEnv: ['HF_SPACE_API_KEY'],
  baseURL: process.env.HF_SPACE_LLM_URL ?? '',
  models: [
    {
      id: 'Qwen/Qwen2.5-Coder-3B-Instruct-GGUF:Q4_K_M',
      modelEnv: 'HF_SPACE_CODE_MODEL',
      supportsTools: true,
      firstTokenBudgetMs: 12_000,
    },
    {
      id: 'nvidia/NVIDIA-Nemotron-3-Nano-4B-GGUF:Q4_K_M',
      modelEnv: 'HF_SPACE_PLAN_MODEL',
      supportsTools: true,
      firstTokenBudgetMs: 12_000,
    },
  ],
  quotaHeaders: [],
};
