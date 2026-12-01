import type { GatewayProvider } from './types';

/**
 * Hugging Face Inference Providers. A free account gets a small monthly credit
 * that covers a few hundred coder requests, which is enough to be a late
 * fallback. Auth is the HF token, not an OpenAI-style key.
 */
export const hfInferenceProvider: GatewayProvider = {
  key: 'hf-inference',
  apiKeyEnv: ['HF_INFERENCE_TOKEN', 'HF_TOKEN'],
  baseURL: 'https://router.huggingface.co/v1',
  models: [
    {
      id: 'Qwen/Qwen3-Coder-30B-A3B-Instruct',
      modelEnv: 'HF_INFERENCE_CODE_MODEL',
      supportsTools: true,
      firstTokenBudgetMs: 8_000,
    },
    {
      id: 'meta-llama/Llama-3.3-70B-Instruct',
      modelEnv: 'HF_INFERENCE_MODEL',
      supportsTools: true,
      firstTokenBudgetMs: 8_000,
    },
  ],
  quotaHeaders: [],
};
