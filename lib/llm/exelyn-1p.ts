import 'server-only';

import { createOpenAICompatible } from '@ai-sdk/openai-compatible';
import { EXELYN_1P_MODEL_ID } from '@/lib/constants/exelyn';

const BASE_URL = `${(process.env.HF_SANDBOX_URL || 'https://exelyn404-exelyn-space.hf.space').replace(/\/+$/, '')}/gradio_api/sandbox/v1`;

export function createExelyn1PModel() {
  const provider = createOpenAICompatible({
    name: 'exelyn-1p',
    baseURL: BASE_URL,
    apiKey: process.env.HF_SANDBOX_SECRET || 'exelyn',
  });
  return provider.chatModel(EXELYN_1P_MODEL_ID);
}
