import type { LanguageModel } from 'ai';
import type { BrainLayerKey } from '@/lib/llm/task-intent';
import type { ModelPools } from '@/lib/llm/pools';

/**
 * One upstream behind the branded `exelyn-auto-free` model.
 *
 * A provider is plain data: the shared factory in `./openai-compatible.ts`
 * turns it into AI SDK models, so adding a gateway means adding one file here
 * and listing it in `./index.ts` — no change to the agent loop or the UI.
 */
export interface ProviderModelSpec {
  /** Model id sent in the request body (upstream name, never user visible). */
  id: string;
  /** Env var that overrides `id` at deploy time, e.g. `ZAI_MODEL`. */
  modelEnv?: string;
  supportsTools: boolean;
  supportsVision?: boolean;
  /**
   * Reads images only. Such a model never answers a turn: it exists so a
   * text-only brain can still be handed what is in the picture.
   */
  visionOnly?: boolean;
  /** Routing pools this model serves; omitted means every pool. */
  pools?: ModelPools;
  /** Extra budget for the first token, on top of `GATEWAY_FIRST_TOKEN_MS`. */
  firstTokenBudgetMs?: number;
}

export interface GatewayProvider {
  key: BrainLayerKey;
  /** Env vars that may hold the credential; the first non-empty one wins. */
  apiKeyEnv: string[];
  baseURL: string;
  models: ProviderModelSpec[];
  /** Static request headers (attribution, API version, …). */
  headers?: Record<string, string>;
  /**
   * Body fields this provider needs on every request. Z.AI, for example, spends
   * 15-20s on `reasoning_content` unless `thinking` is disabled.
   */
  extraBody?: Record<string, unknown>;
  /**
   * Quota headers the provider really returns. Empty means "none documented and
   * none observed": such a layer can only be paced by 429 responses, never by
   * a live remaining-quota number.
   */
  quotaHeaders: string[];
  /** Escape hatch for a provider that is not OpenAI compatible. */
  createModel?: (
    modelId: string,
    apiKey: string,
    onResponse: (headers: Headers) => void,
  ) => LanguageModel;
}
