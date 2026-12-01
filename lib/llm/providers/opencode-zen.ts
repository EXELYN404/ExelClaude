import { EXELYN_ZEN_FREE_MODEL_IDS } from '@/lib/constants/exelyn';
import type { GatewayProvider } from './types';

/**
 * OpenCode Zen — OpenAI-compatible gateway at `https://opencode.ai/zen/v1`.
 *
 * Priority #1 for `EXELYN Auto-Free`. Only the free tier is allowed through:
 * the allowlist below is the single source of truth, so a paid id can never be
 * requested here even if a stale row or a hand-typed id reaches the server.
 */
export const OPENCODE_ZEN_BASE_URL = 'https://opencode.ai/zen/v1';

/**
 * The eleven free model ids OpenCode Zen serves, defined once in
 * `lib/constants/exelyn.ts` so the model selector and the gateway can never
 * drift apart. Never add a paid id.
 */
export const OPENCODE_ZEN_FREE_MODELS = EXELYN_ZEN_FREE_MODEL_IDS;

export type OpenCodeZenFreeModel = (typeof OPENCODE_ZEN_FREE_MODELS)[number];

const FREE_MODEL_SET: ReadonlySet<string> = new Set(OPENCODE_ZEN_FREE_MODELS);

/** Reads images only: `vl` = vision-language. */
const VISION_MODELS: ReadonlySet<string> = new Set(['nemotron-3.5-super-vl-free']);

export function isOpenCodeZenFreeModel(id: string | null | undefined): id is OpenCodeZenFreeModel {
  return Boolean(id) && FREE_MODEL_SET.has(id as string);
}

export const opencodeZenProvider: GatewayProvider = {
  key: 'opencode-zen',
  apiKeyEnv: ['OPENCODE_API_KEY'],
  baseURL: OPENCODE_ZEN_BASE_URL,
  models: OPENCODE_ZEN_FREE_MODELS.map((id) => ({
    id,
    supportsTools: true,
    supportsVision: VISION_MODELS.has(id),
    firstTokenBudgetMs: 1_500,
  })),
  quotaHeaders: [],
};
