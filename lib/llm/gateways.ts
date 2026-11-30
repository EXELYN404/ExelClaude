import 'server-only';

import { createOpenAI } from '@ai-sdk/openai';
import type { LanguageModel } from 'ai';
import { EXELYN_FREE_MODEL_ID, EXELYN_FREE_MODEL_NAME } from '@/lib/constants/exelyn';
import { BRAIN_PRIORITY, type BrainLayerKey, type BrainProfile } from '@/lib/llm/task-intent';

/**
 * Six independent upstreams behind one branded model. Which layer leads depends
 * on the task profile (see `lib/llm/task-intent.ts`); the remaining five stay in
 * the chain as fallbacks, so one 429/503 never ends a turn.
 *
 * Layer identity never leaves the server: every layer reports the same public
 * model id/name, and failures collapse into one neutral message.
 */
export interface GatewayLayer {
  /** Internal only — never serialised to the client. */
  key: BrainLayerKey;
  supportsTools: boolean;
  /** The upstream accepts image parts; turns with attachments start here. */
  supportsVision?: boolean;
  /** Internal model id: diagnostics + dead-model skipping. */
  modelId: string;
  /** A layer that has not started answering by then is abandoned. */
  firstTokenMs: number;
  isConfigured: () => boolean;
  create: () => LanguageModel;
}

/** Fast chat must never wait long for a stalled upstream. */
const FIRST_TOKEN_MS = Number(process.env.GATEWAY_FIRST_TOKEN_MS ?? 6_000);

/**
 * Models an upstream reported as gone (404 / model_not_found). Skipped for the
 * life of the process so a disabled model costs one probe, not one probe per turn.
 */
const unavailableModels = new Set<string>();

export function isGatewayModelUnavailable(layer: GatewayLayer): boolean {
  return unavailableModels.has(`${layer.key}:${layer.modelId}`);
}

export function markGatewayModelUnavailable(layer: GatewayLayer, error: unknown): void {
  const message = error instanceof Error ? error.message : String(error ?? '');
  if (
    /404|model_not_found|model not found|does not exist|decommission|invalid model|402|payment required|billing|subscription/i.test(
      message,
    )
  ) {
    unavailableModels.add(`${layer.key}:${layer.modelId}`);
  }
}

/**
 * First-token latency of the last successful answer per layer. A measured layer
 * outranks an unmeasured one, so the chain self-tunes to whatever upstream is
 * actually fast right now instead of trusting a static order.
 */
const layerLatency = new Map<string, { ttftMs: number; at: number }>();
const LATENCY_TTL_MS = 10 * 60 * 1000;
const UNMEASURED_SCORE = 5_000;

export function recordGatewayLatency(layer: GatewayLayer, ttftMs: number): void {
  layerLatency.set(`${layer.key}:${layer.modelId}`, { ttftMs, at: Date.now() });
}

/**
 * A layer that timed out or errored is pushed behind every measured layer for
 * two minutes. Without this a slow upstream keeps its static rank and burns its
 * whole first-token budget again on every step.
 */
const FAILURE_PENALTY_MS = 60_000;
const FAILURE_TTL_MS = 2 * 60 * 1000;

export function recordGatewayFailure(layer: GatewayLayer): void {
  layerLatency.set(`${layer.key}:${layer.modelId}`, { ttftMs: FAILURE_PENALTY_MS, at: Date.now() });
}

/**
 * A 429 is a timed door, not a broken upstream. Remember when it opens again so
 * the next step skips the layer instead of paying for another rejection.
 */
const layerCooldown = new Map<string, number>();

function readRetryAfterMs(error: unknown): number | null {
  if (!error || typeof error !== 'object') return null;
  const record = error as Record<string, unknown>;
  const headers = record.responseHeaders as Record<string, string> | undefined;
  const raw =
    headers?.['retry-after'] ??
    headers?.['x-ratelimit-reset-requests'] ??
    headers?.['x-ratelimit-reset-tokens'];
  if (!raw) return null;
  const seconds = Number.parseFloat(String(raw).replace(/s$/, ''));
  if (!Number.isFinite(seconds)) return null;
  return Math.max(0, Math.min(seconds, 120)) * 1000;
}

export function recordGatewayRateLimit(layer: GatewayLayer, error: unknown): void {
  const wait = readRetryAfterMs(error) ?? 20_000;
  const key = `${layer.key}:${layer.modelId}`;
  layerCooldown.set(key, Date.now() + Math.max(wait, 1_000));
}

export function layerCooldownMs(layer: GatewayLayer): number {
  const until = layerCooldown.get(`${layer.key}:${layer.modelId}`);
  if (!until) return 0;
  const left = until - Date.now();
  if (left <= 0) {
    layerCooldown.delete(`${layer.key}:${layer.modelId}`);
    return 0;
  }
  return left;
}

function latencyScore(layer: GatewayLayer): number {
  const entry = layerLatency.get(`${layer.key}:${layer.modelId}`);
  if (!entry) return UNMEASURED_SCORE;
  const ttl = entry.ttftMs >= FAILURE_PENALTY_MS ? FAILURE_TTL_MS : LATENCY_TTL_MS;
  if (Date.now() - entry.at > ttl) return UNMEASURED_SCORE;
  return entry.ttftMs;
}

function openAiCompatible(
  baseURL: string,
  apiKey: string,
  modelId: string,
  headers?: Record<string, string>,
): () => LanguageModel {
  return () =>
    createOpenAI({
      baseURL,
      apiKey,
      name: 'exelyn-free',
      ...(headers ? { headers } : {}),
    }).chat(modelId);
}

const env = (name: string) => process.env[name]?.trim() ?? '';

/** A placeholder or truncated value must count as "not configured". */
function hasSecret(name: string): boolean {
  const value = env(name);
  if (value.length < 8) return false;
  if (/^\[.*\]$/.test(value)) return false;
  if (/^(changeme|placeholder|your[_-]|xxx+$)/i.test(value)) return false;
  return true;
}

export const GATEWAY_LAYERS: GatewayLayer[] = [
  {
    // Gemini is the vision path: the free tier reads images and calls tools.
    key: 'gemini',
    supportsTools: true,
    supportsVision: true,
    modelId: env('GEMINI_MODEL') || 'gemini-2.0-flash',
    firstTokenMs: FIRST_TOKEN_MS + 2_000,
    isConfigured: () =>
      hasSecret('GEMINI_API_KEY') ||
      hasSecret('GOOGLE_GENERATIVE_AI_API_KEY') ||
      hasSecret('GOOGLE_API_KEY'),
    create: openAiCompatible(
      'https://generativelanguage.googleapis.com/v1beta/openai',
      env('GEMINI_API_KEY') || env('GOOGLE_GENERATIVE_AI_API_KEY') || env('GOOGLE_API_KEY'),
      env('GEMINI_MODEL') || 'gemini-2.0-flash',
    ),
  },
  {
    key: 'groq',
    supportsTools: true,
    modelId: env('GROQ_MODEL') || 'openai/gpt-oss-120b',
    firstTokenMs: FIRST_TOKEN_MS,
    isConfigured: () => hasSecret('GROQ_API_KEY'),
    create: openAiCompatible(
      'https://api.groq.com/openai/v1',
      env('GROQ_API_KEY'),
      env('GROQ_MODEL') || 'openai/gpt-oss-120b',
    ),
  },
  {
    // Same key, second model: the 20B answers while the 120B is rate limited.
    key: 'groq',
    supportsTools: true,
    modelId: 'openai/gpt-oss-20b',
    firstTokenMs: FIRST_TOKEN_MS,
    isConfigured: () => hasSecret('GROQ_API_KEY'),
    create: openAiCompatible('https://api.groq.com/openai/v1', env('GROQ_API_KEY'), 'openai/gpt-oss-20b'),
  },
  {
    key: 'kilo',
    supportsTools: true,
    modelId: 'kilo-auto/free',
    firstTokenMs: FIRST_TOKEN_MS + 2_000,
    isConfigured: () => hasSecret('KILO_API_KEY'),
    create: openAiCompatible('https://api.kilo.ai/api/openrouter', env('KILO_API_KEY'), 'kilo-auto/free'),
  },
  {
    key: 'cloudflare',
    supportsTools: false, // Workers AI returns tool calls as text, not tool_calls
    supportsVision: true,
    modelId: '@cf/meta/llama-3.2-11b-vision-instruct',
    firstTokenMs: FIRST_TOKEN_MS + 2_000,
    isConfigured: () => hasSecret('CLOUDFLARE_ACCOUNT_ID') && hasSecret('CLOUDFLARE_API_TOKEN'),
    create: openAiCompatible(
      `https://api.cloudflare.com/client/v4/accounts/${env('CLOUDFLARE_ACCOUNT_ID')}/ai/v1`,
      env('CLOUDFLARE_API_TOKEN'),
      '@cf/meta/llama-3.2-11b-vision-instruct',
    ),
  },
  {
    key: 'cloudflare',
    supportsTools: false,
    modelId: '@cf/qwen/qwen2.5-coder-32b-instruct',
    firstTokenMs: FIRST_TOKEN_MS + 2_000,
    isConfigured: () => hasSecret('CLOUDFLARE_ACCOUNT_ID') && hasSecret('CLOUDFLARE_API_TOKEN'),
    create: openAiCompatible(
      `https://api.cloudflare.com/client/v4/accounts/${env('CLOUDFLARE_ACCOUNT_ID')}/ai/v1`,
      env('CLOUDFLARE_API_TOKEN'),
      '@cf/qwen/qwen2.5-coder-32b-instruct',
    ),
  },
  {
    key: 'mistral',
    supportsTools: true,
    modelId: 'codestral-latest',
    firstTokenMs: FIRST_TOKEN_MS,
    isConfigured: () => hasSecret('MISTRAL_API_KEY'),
    create: openAiCompatible('https://api.mistral.ai/v1', env('MISTRAL_API_KEY'), 'codestral-latest'),
  },
  {
    key: 'github-models',
    supportsTools: true,
    supportsVision: true,
    modelId: 'openai/gpt-4o-mini',
    firstTokenMs: FIRST_TOKEN_MS,
    isConfigured: () => hasSecret('GITHUB_TOKEN'),
    create: openAiCompatible('https://models.github.ai/inference', env('GITHUB_TOKEN'), 'openai/gpt-4o-mini'),
  },
  {
    key: 'openrouter',
    supportsTools: true,
    modelId: 'openrouter/free',
    firstTokenMs: FIRST_TOKEN_MS + 1_000,
    isConfigured: () => hasSecret('OPENROUTER_API_KEY'),
    create: openAiCompatible('https://openrouter.ai/api/v1', env('OPENROUTER_API_KEY'), 'openrouter/free', {
      'HTTP-Referer': env('NEXT_PUBLIC_APP_URL') || 'https://exelyn.ai',
      'X-Title': 'EXELYN AI',
    }),
  },
];

export const EXELYN_BUSY_MESSAGE =
  'Layanan EXELYN Auto-Free sedang sibuk. Silakan coba beberapa saat lagi.';

/**
 * Configured layers in the order dictated by the task profile. Layers without a
 * key are dropped silently, so a partially configured deployment still works.
 *
 * In agent mode, layers that cannot emit native tool calls are moved to the end
 * of the chain instead of being removed: they are a last-resort answer, never a
 * preferred brain.
 */
export function gatewayLayersFor(
  profile: BrainProfile,
  options: { toolsOnly?: boolean; vision?: boolean } = {},
): GatewayLayer[] {
  const rank = new Map(BRAIN_PRIORITY[profile].map((key, index) => [key, index]));
  const ordered = GATEWAY_LAYERS.filter(
    (layer) => layer.isConfigured() && !isGatewayModelUnavailable(layer),
  ).sort((a, b) => {
    // A layer that is still serving its 429 timeout is a known dead end.
    const byCooldown = Number(layerCooldownMs(a) > 0) - Number(layerCooldownMs(b) > 0);
    if (byCooldown !== 0) return byCooldown;
    if (options.vision) {
      const byVision = Number(!a.supportsVision) - Number(!b.supportsVision);
      if (byVision !== 0) return byVision;
    }
    const byLatency = latencyScore(a) - latencyScore(b);
    if (byLatency !== 0) return byLatency;
    return (rank.get(a.key) ?? 99) - (rank.get(b.key) ?? 99);
  });
  if (!options.toolsOnly) return ordered;
  return [
    ...ordered.filter((layer) => layer.supportsTools),
    ...ordered.filter((layer) => !layer.supportsTools),
  ];
}

/** Layers that can drive the agent, i.e. emit native tool calls. */
export function configuredGatewayLayers(options: { toolsOnly?: boolean } = {}): GatewayLayer[] {
  return GATEWAY_LAYERS.filter(
    (layer) => layer.isConfigured() && (!options.toolsOnly || layer.supportsTools),
  );
}

export function hasAnyGateway(): boolean {
  return configuredGatewayLayers().length > 0;
}

export interface GatewayCandidate {
  id: string;
  name: string;
  contextLength: null;
  pricing: null;
  supportsTools: boolean;
  supportsVision: boolean;
  /** Internal diagnostics / dead-model tracking; never sent to the client. */
  layerKey: BrainLayerKey;
  modelId: string;
  firstTokenMs: number;
  layer: GatewayLayer;
  createModel: () => LanguageModel;
}

export function gatewayCandidates(
  options: { toolsOnly?: boolean; profile?: BrainProfile; vision?: boolean } = {},
): GatewayCandidate[] {
  const layers = gatewayLayersFor(options.profile ?? 'agent-architect', {
    toolsOnly: options.toolsOnly ?? true,
    vision: options.vision ?? false,
  });
  return layers.map((layer) => ({
    id: EXELYN_FREE_MODEL_ID,
    name: EXELYN_FREE_MODEL_NAME,
    contextLength: null,
    pricing: null,
    supportsTools: layer.supportsTools,
    supportsVision: Boolean(layer.supportsVision),
    layerKey: layer.key,
    modelId: layer.modelId,
    firstTokenMs: layer.firstTokenMs,
    createModel: layer.create,
    layer,
  }));
}

/**
 * The layer used to turn images into text when the answering model cannot see
 * them (agent turns need tools, and tool-capable vision models are scarce).
 */
export function visionLayer(): GatewayLayer | null {
  const candidates = GATEWAY_LAYERS.filter(
    (layer) => layer.supportsVision && layer.isConfigured() && !isGatewayModelUnavailable(layer),
  );
  return candidates[0] ?? null;
}

/**
 * Collapses upstream noise (hostnames, model ids, status codes) into copy the
 * user can act on. Nothing from the provider reaches the UI.
 */
export function neutralizeGatewayError(error: unknown): Error {
  const raw = error instanceof Error ? error.message : String(error ?? '');
  if (/401|403|unauthorized|invalid api key|permission/i.test(raw)) {
    return new Error('EXELYN Auto-Free belum dikonfigurasi dengan benar. Hubungi administrator, atau pilih model lain.');
  }
  if (/429|rate limit|quota|too many requests/i.test(raw)) {
    return new Error('Kuota EXELYN Auto-Free untuk saat ini habis. Coba lagi beberapa menit lagi, atau pilih model lain.');
  }
  if (/timeout|timed out|ETIMEDOUT|ECONNRESET|ENOTFOUND|fetch failed|503|502|500/i.test(raw)) {
    return new Error(EXELYN_BUSY_MESSAGE);
  }
  return new Error(EXELYN_BUSY_MESSAGE);
}
