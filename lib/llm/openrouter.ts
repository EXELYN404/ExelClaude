import 'server-only';

import { createOpenAICompatible } from '@ai-sdk/openai-compatible';
import type { LanguageModel } from 'ai';

import {
  AUTO_FREE_MODEL_ID,
  OPENROUTER_BASE_URL,
  OPENROUTER_MODELS_URL,
} from '@/lib/constants/openrouter';
import type { ModelPricing } from '@/lib/usage/cost';
import { parsePricing } from '@/lib/usage/cost';
import {
  ROUTING,
  backoffForAttempt,
  createHealth,
  decideRotation,
  healthScore,
  isHealthy,
  isPermanentError,
  rankCandidates,
  type CandidateHealth,
} from '@/lib/llm/routing';

export { AUTO_FREE_MODEL_ID, OPENROUTER_BASE_URL, OPENROUTER_MODELS_URL };
export { ROUTING, backoffForAttempt, decideRotation, isPermanentError };

export interface FreeModel {
  id: string;
  name: string;
  contextLength: number | null;
  pricing: ModelPricing | null;
  /** OpenRouter advertises this through `supported_parameters`. */
  supportsTools?: boolean;
}

/**
 * Small offline fallback used only when the OpenRouter models endpoint cannot be
 * reached. The live catalog always takes precedence.
 */
const FREE_PRICING: ModelPricing = { prompt: 0, completion: 0 };

const FALLBACK_FREE_MODELS: FreeModel[] = [
  { id: 'deepseek/deepseek-chat-v3-0324:free', name: 'DeepSeek V3 (free)', contextLength: 163840, pricing: FREE_PRICING, supportsTools: true },
  { id: 'meta-llama/llama-3.3-70b-instruct:free', name: 'Llama 3.3 70B Instruct (free)', contextLength: 131072, pricing: FREE_PRICING, supportsTools: true },
  { id: 'google/gemini-2.0-flash-exp:free', name: 'Gemini 2.0 Flash (free)', contextLength: 1048576, pricing: FREE_PRICING, supportsTools: true },
  { id: 'qwen/qwen-2.5-72b-instruct:free', name: 'Qwen 2.5 72B Instruct (free)', contextLength: 32768, pricing: FREE_PRICING, supportsTools: true },
  { id: 'mistralai/mistral-small-3.2-24b-instruct:free', name: 'Mistral Small 3.2 24B (free)', contextLength: 131072, pricing: FREE_PRICING, supportsTools: true },
];

const CATALOG_TTL_MS = 10 * 60 * 1000;
const FIRST_BYTE_TIMEOUT_MS = Number(process.env.OPENROUTER_FIRST_BYTE_TIMEOUT_MS ?? 30_000);
let catalogCache: { models: FreeModel[]; fetchedAt: number } | null = null;

function isZeroPrice(value: unknown): boolean {
  if (value === null || value === undefined) return false;
  const parsed = typeof value === 'number' ? value : Number.parseFloat(String(value));
  return Number.isFinite(parsed) && parsed === 0;
}

function isFreeModel(id: string, pricing: Record<string, unknown> | undefined): boolean {
  if (id.endsWith(':free')) return true;
  if (!pricing) return false;
  return isZeroPrice(pricing.prompt) && isZeroPrice(pricing.completion);
}

function normalizeModel(raw: unknown): FreeModel | null {
  if (!raw || typeof raw !== 'object') return null;
  const record = raw as Record<string, unknown>;
  const id = typeof record.id === 'string' ? record.id : '';
  if (!id) return null;
  const pricing =
    record.pricing && typeof record.pricing === 'object'
      ? (record.pricing as Record<string, unknown>)
      : undefined;
  const name = typeof record.name === 'string' && record.name.trim() ? record.name.trim() : id;
  const contextLength =
    typeof record.context_length === 'number'
      ? record.context_length
      : typeof record.top_provider === 'object' &&
        record.top_provider &&
        typeof (record.top_provider as Record<string, unknown>).context_length === 'number'
      ? ((record.top_provider as Record<string, unknown>).context_length as number)
      : null;

  const supported = Array.isArray(record.supported_parameters)
    ? record.supported_parameters.filter((item): item is string => typeof item === 'string')
    : [];

  return {
    id,
    name,
    contextLength,
    pricing: parsePricing(pricing),
    // A model without tool calling cannot drive the agent at all: it answers
    // with prose and no action, which looks like an empty turn.
    supportsTools: supported.includes('tools'),
  };
}

/**
 * Fetch the full OpenRouter catalog. Cached for ten minutes so the chat UI can
 * refresh aggressively without hammering the API, and reused for pricing lookups.
 */
async function fetchCatalog(force = false): Promise<FreeModel[]> {
  if (!force && catalogCache && Date.now() - catalogCache.fetchedAt < CATALOG_TTL_MS) {
    return catalogCache.models;
  }

  try {
    const response = await fetch(OPENROUTER_MODELS_URL, {
      headers: { Accept: 'application/json' },
      cache: 'no-store',
    });
    if (!response.ok) {
      throw new Error(`OpenRouter models request failed: ${response.status}`);
    }
    const payload = (await response.json()) as { data?: unknown[] };
    const models = Array.isArray(payload?.data)
      ? payload.data.map(normalizeModel).filter((model): model is FreeModel => Boolean(model))
      : [];

    if (models.length > 0) {
      models.sort((a, b) => a.name.localeCompare(b.name));
      catalogCache = { models, fetchedAt: Date.now() };
      return models;
    }
  } catch (error) {
    console.warn('[OpenRouter] Failed to fetch models:', error);
  }

  return catalogCache?.models ?? FALLBACK_FREE_MODELS;
}

/** Every currently free OpenRouter model. */
export async function getFreeModels(force = false): Promise<FreeModel[]> {
  const catalog = await fetchCatalog(force);
  const free = catalog.filter((model) =>
    isFreeModel(model.id, model.pricing ? { prompt: model.pricing.prompt, completion: model.pricing.completion } : undefined),
  );
  const toolCapable = free.filter((model) => model.supportsTools);
  // Never fall back to prose-only models: they cannot call tools, so every
  // agent turn would end with no action and no visible answer.
  return toolCapable.length > 0 ? toolCapable : free;
}

/** Advertised pricing for a model, used for cost estimation only. */
export async function getModelPricing(modelId: string): Promise<ModelPricing | null> {
  const catalog = await fetchCatalog();
  return catalog.find((model) => model.id === modelId)?.pricing ?? null;
}

// ---------------------------------------------------------------------------
// Proactive anti-rate-limit router
// ---------------------------------------------------------------------------

export interface ModelHeaderInfo {
  remaining: number | null;
  resetAt: number | null;
  latencyMs: number;
  status: number;
}

const health = new Map<string, CandidateHealth>();

function getHealth(modelId: string): CandidateHealth {
  const existing = health.get(modelId);
  if (existing) return existing;
  const created = createHealth();
  health.set(modelId, created);
  return created;
}

function parseHeaderNumber(value: string | null): number | null {
  if (!value) return null;
  const parsed = Number.parseFloat(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function normalizeReset(raw: number | null): number | null {
  if (raw === null) return null;
  if (raw > 1_000_000_000_000) return raw; // milliseconds
  if (raw > 1_000_000_000) return raw * 1000; // seconds
  return Date.now() + raw * 1000; // relative seconds
}

export function recordModelRequest(modelId: string): void {
  const state = getHealth(modelId);
  state.timestamps.push(Date.now());
  if (state.timestamps.length > 100) state.timestamps.shift();
}

export function recordModelResult(
  modelId: string,
  info: { ok: boolean; latencyMs?: number } & Partial<ModelHeaderInfo>,
): void {
  const state = getHealth(modelId);
  const now = Date.now();

  if (typeof info.latencyMs === 'number') {
    state.latencyMs = state.latencyMs === 0 ? info.latencyMs : state.latencyMs * 0.7 + info.latencyMs * 0.3;
  }
  if (typeof info.remaining === 'number') state.remaining = info.remaining;
  if (typeof info.resetAt === 'number') state.resetAt = info.resetAt;

  if (!info.ok) {
    state.failures += 1;
    state.lastFailureAt = now;
  } else {
    state.failures = 0;
  }
}

/**
 * Return an ordered list of models to try. The requested model (when the user
 * picked a concrete free model) is preferred while healthy; otherwise the
 * healthiest free models are returned so Auto-Free can rotate proactively.
 */
/**
 * Free models differ wildly in tool-calling reliability. Small models answer
 * with prose and never act, which reads to the user as "no response", so the
 * known-good agentic models are tried first.
 */
const PREFERRED_FREE_MODELS = [
  'deepseek/deepseek-chat-v3-0324:free',
  'qwen/qwen3-coder:free',
  'qwen/qwen-2.5-72b-instruct:free',
  'meta-llama/llama-3.3-70b-instruct:free',
  'google/gemini-2.0-flash-exp:free',
  'mistralai/mistral-small-3.2-24b-instruct:free',
  'nvidia/nemotron-3-ultra-550b-a55b:free',
];

function preferenceScore(modelId: string): number {
  const index = PREFERRED_FREE_MODELS.indexOf(modelId);
  return index === -1 ? PREFERRED_FREE_MODELS.length : index;
}

export async function resolveModelCandidates(
  requestedModel: string | null | undefined,
  limit = 5,
): Promise<FreeModel[]> {
  const models = await getFreeModels();
  const now = Date.now();

  const requested = requestedModel?.trim();
  const isAuto = !requested || requested === AUTO_FREE_MODEL_ID || requested === 'auto';

  // A concrete model the user picked may not be in the free list anymore; keep
  // it as a candidate so the request is not silently redirected.
  if (!isAuto && requested && !models.some((model) => model.id === requested)) {
    models.push({ id: requested, name: requested, contextLength: null, pricing: null });
  }

  const ranked = rankCandidates(models, getHealth, isAuto ? null : requested, now, limit);
  if (isAuto) {
    // Stable sort keeps health ordering inside each preference tier.
    ranked.sort((a, b) => preferenceScore(a.id) - preferenceScore(b.id));
  }
  // Cheap guard: the router's own safety margin is a suggestion, not a promise.
  if (ranked.length === 0) return [];
  return ranked.slice(0, Math.max(1, Math.min(limit, ROUTING.maxAttempts)));
}

/**
 * Build an OpenRouter chat model. A custom fetch wrapper records rate-limit
 * headers and latency into the router so rotation decisions stay live.
 */
export function createOpenRouterModel(
  apiKey: string,
  modelId: string,
  onHeaders?: (info: ModelHeaderInfo) => void,
): LanguageModel {
  const provider = createOpenAICompatible({
    name: 'openrouter',
    baseURL: OPENROUTER_BASE_URL,
    apiKey,
    headers: {
      'HTTP-Referer': process.env.NEXT_PUBLIC_APP_URL || 'https://exelyn.ai',
      'X-Title': 'EXELYN AI',
    },
    fetch: async (input, init) => {
      const started = Date.now();
      // Bound the wait for the first byte so a stalled free model cannot block
      // the whole run; the caller rotates to the next healthy model instead.
      const controller = new AbortController();
      const timer = setTimeout(
        () => controller.abort(new Error(`OpenRouter sent no data within ${FIRST_BYTE_TIMEOUT_MS}ms`)),
        FIRST_BYTE_TIMEOUT_MS,
      );
      const callerSignal = (init as RequestInit | undefined)?.signal;
      const signal = callerSignal ? AbortSignal.any([callerSignal, controller.signal]) : controller.signal;
      let response: Response;
      try {
        response = await fetch(input as RequestInfo | URL, { ...(init as RequestInit), signal });
      } finally {
        clearTimeout(timer);
      }
      try {
        onHeaders?.({
          remaining: parseHeaderNumber(response.headers.get('x-ratelimit-remaining')),
          resetAt: normalizeReset(parseHeaderNumber(response.headers.get('x-ratelimit-reset'))),
          latencyMs: Date.now() - started,
          status: response.status,
        });
      } catch {
        // Header inspection is best-effort only.
      }
      return response;
    },
  });

  return provider.chatModel(modelId);
}
