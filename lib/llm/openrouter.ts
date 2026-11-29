import 'server-only';

import { createOpenAICompatible } from '@ai-sdk/openai-compatible';
import type { LanguageModel } from 'ai';

import {
  AUTO_FREE_MODEL_ID,
  DAILY_TOKEN_LIMIT,
  OPENROUTER_BASE_URL,
  OPENROUTER_MODELS_URL,
} from '@/lib/constants/openrouter';

export { AUTO_FREE_MODEL_ID, DAILY_TOKEN_LIMIT, OPENROUTER_BASE_URL, OPENROUTER_MODELS_URL };

export interface FreeModel {
  id: string;
  name: string;
  contextLength: number | null;
}

/**
 * Small offline fallback used only when the OpenRouter models endpoint cannot be
 * reached. The live catalog always takes precedence.
 */
const FALLBACK_FREE_MODELS: FreeModel[] = [
  { id: 'deepseek/deepseek-chat-v3-0324:free', name: 'DeepSeek V3 (free)', contextLength: 163840 },
  { id: 'meta-llama/llama-3.3-70b-instruct:free', name: 'Llama 3.3 70B Instruct (free)', contextLength: 131072 },
  { id: 'google/gemini-2.0-flash-exp:free', name: 'Gemini 2.0 Flash (free)', contextLength: 1048576 },
  { id: 'qwen/qwen-2.5-72b-instruct:free', name: 'Qwen 2.5 72B Instruct (free)', contextLength: 32768 },
  { id: 'mistralai/mistral-small-3.2-24b-instruct:free', name: 'Mistral Small 3.2 24B (free)', contextLength: 131072 },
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
  if (!isFreeModel(id, pricing)) return null;

  const name = typeof record.name === 'string' && record.name.trim() ? record.name.trim() : id;
  const contextLength =
    typeof record.context_length === 'number'
      ? record.context_length
      : typeof record.top_provider === 'object' &&
        record.top_provider &&
        typeof (record.top_provider as Record<string, unknown>).context_length === 'number'
      ? ((record.top_provider as Record<string, unknown>).context_length as number)
      : null;

  return { id, name, contextLength };
}

/**
 * Fetch every currently free OpenRouter model. Results are cached for ten
 * minutes so the chat UI can refresh aggressively without hammering the API.
 */
export async function getFreeModels(force = false): Promise<FreeModel[]> {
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
    console.warn('[OpenRouter] Failed to fetch free models:', error);
  }

  return catalogCache?.models ?? FALLBACK_FREE_MODELS;
}

// ---------------------------------------------------------------------------
// Proactive anti-rate-limit router
// ---------------------------------------------------------------------------

interface ModelHealth {
  timestamps: number[];
  failures: number;
  lastFailureAt: number;
  latencyMs: number;
  remaining: number | null;
  resetAt: number | null;
}

export interface ModelHeaderInfo {
  remaining: number | null;
  resetAt: number | null;
  latencyMs: number;
  status: number;
}

const WINDOW_MS = 60_000;
// Conservative per-model request budget: rotate long before OpenRouter's own
// free-tier ceiling so the user never sees a 429.
const MAX_REQUESTS_PER_WINDOW = 6;
const MAX_LATENCY_MS = 9_000;
const COOLDOWN_MS = 45_000;
const SAFETY_REMAINING = 2;

const health = new Map<string, ModelHealth>();

function getHealth(modelId: string): ModelHealth {
  const existing = health.get(modelId);
  if (existing) return existing;
  const created: ModelHealth = {
    timestamps: [],
    failures: 0,
    lastFailureAt: 0,
    latencyMs: 0,
    remaining: null,
    resetAt: null,
  };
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

function isHealthy(modelId: string, now: number): boolean {
  const state = getHealth(modelId);
  state.timestamps = state.timestamps.filter((timestamp) => now - timestamp < WINDOW_MS);

  if (state.timestamps.length >= MAX_REQUESTS_PER_WINDOW) return false;
  if (state.latencyMs > MAX_LATENCY_MS) return false;
  if (state.lastFailureAt && now - state.lastFailureAt < COOLDOWN_MS) return false;
  if (state.remaining !== null && state.remaining <= SAFETY_REMAINING) {
    // Only stay blocked while the advertised window is still open; once it has
    // reset the model is usable again.
    if (!state.resetAt || state.resetAt > now) return false;
    state.remaining = null;
    state.resetAt = null;
  }
  return true;
}

function healthScore(modelId: string, now: number): number {
  const state = getHealth(modelId);
  const recent = state.timestamps.filter((timestamp) => now - timestamp < WINDOW_MS).length;
  let score = recent * 100;
  score += state.failures * 500;
  score += Math.max(0, state.latencyMs - 1_500) / 100;
  if (state.remaining !== null) {
    score += Math.max(0, SAFETY_REMAINING - state.remaining) * 1_000;
  }
  return score;
}

/**
 * Return an ordered list of models to try. The requested model (when the user
 * picked a concrete free model) is preferred while healthy; otherwise the
 * healthiest free models are returned so Auto-Free can rotate proactively.
 */
export async function resolveModelCandidates(
  requestedModel: string | null | undefined,
  limit = 5,
): Promise<FreeModel[]> {
  const models = await getFreeModels();
  const now = Date.now();
  const byId = new Map(models.map((model) => [model.id, model]));

  const requested = requestedModel?.trim();
  const isAuto = !requested || requested === AUTO_FREE_MODEL_ID;
  const preferred = requested && !isAuto ? byId.get(requested) ?? { id: requested, name: requested, contextLength: null } : null;

  const healthy = models
    .filter((model) => isHealthy(model.id, now))
    .sort((a, b) => healthScore(a.id, now) - healthScore(b.id, now));

  const ordered: FreeModel[] = [];
  if (preferred && (isHealthy(preferred.id, now) || !models.some((m) => m.id === preferred.id))) {
    ordered.push(preferred);
  }
  for (const model of healthy) {
    if (!ordered.some((entry) => entry.id === model.id)) ordered.push(model);
  }

  if (ordered.length === 0) {
    // Every model is cooling down or throttled. Return the least-bad options so
    // the caller can still attempt a request instead of failing outright.
    return models
      .slice()
      .sort((a, b) => healthScore(a.id, now) - healthScore(b.id, now))
      .slice(0, limit);
  }

  return ordered.slice(0, limit);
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
