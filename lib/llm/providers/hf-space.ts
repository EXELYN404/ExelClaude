import type { GatewayProvider } from './types';

/**
 * Self-hosted llama.cpp server on the Hugging Face Space `EXELYN404/exelyn-llm`.
 * It speaks the OpenAI wire format, so no adapter is needed; the bearer token is
 * a dummy because the Space accepts any value.
 *
 * The Space is a 2 GB ZeroGPU container: only the 0.5B GGUF fits (the 1.5B is
 * OOM-killed at load) and CPU generation is ~1 token/s, so a slow first token
 * rotates to the next brain instead of holding the turn.
 */
const DEFAULT_SPACE_URL = 'https://exelyn404-exelyn-llm.hf.space/v1';

export const hfSpaceProvider: GatewayProvider = {
  key: 'hf-space',
  apiKeyEnv: ['HF_SPACE_API_KEY'],
  baseURL: process.env.HF_SPACE_LLM_URL?.trim() || DEFAULT_SPACE_URL,
  models: [
    {
      id: 'Qwen/Qwen2.5-Coder-0.5B-Instruct-GGUF:Q4_K_M',
      modelEnv: 'HF_SPACE_CODE_MODEL',
      // The Space ignores `tools` and always answers in prose.
      supportsTools: false,
      firstTokenBudgetMs: 4_000,
    },
  ],
  quotaHeaders: [],
};
