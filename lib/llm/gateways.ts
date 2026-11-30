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
  isConfigured: () => boolean;
  create: () => LanguageModel;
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

export const GATEWAY_LAYERS: GatewayLayer[] = [
  {
    key: 'kilo',
    supportsTools: true,
    isConfigured: () => Boolean(env('KILO_API_KEY')),
    create: openAiCompatible('https://api.kilo.ai/api/openrouter', env('KILO_API_KEY'), 'kilo-auto/free'),
  },
  {
    key: 'cloudflare',
    supportsTools: false, // Workers AI returns tool calls as text, not tool_calls
    isConfigured: () => Boolean(env('CLOUDFLARE_ACCOUNT_ID') && env('CLOUDFLARE_API_TOKEN')),
    create: openAiCompatible(
      `https://api.cloudflare.com/client/v4/accounts/${env('CLOUDFLARE_ACCOUNT_ID')}/ai/v1`,
      env('CLOUDFLARE_API_TOKEN'),
      '@cf/qwen/qwen2.5-coder-32b-instruct',
    ),
  },
  {
    key: 'mistral',
    supportsTools: true,
    isConfigured: () => Boolean(env('MISTRAL_API_KEY')),
    create: openAiCompatible('https://api.mistral.ai/v1', env('MISTRAL_API_KEY'), 'codestral-latest'),
  },
  {
    key: 'github-models',
    supportsTools: true,
    isConfigured: () => Boolean(env('GITHUB_TOKEN')),
    create: openAiCompatible('https://models.github.ai/inference', env('GITHUB_TOKEN'), 'openai/gpt-4o-mini'),
  },
  {
    key: 'groq',
    supportsTools: true,
    isConfigured: () => Boolean(env('GROQ_API_KEY')),
    // llama-3.3-70b-versatile is not enabled on this account; gpt-oss-120b is,
    // and it emits native tool calls.
    create: openAiCompatible('https://api.groq.com/openai/v1', env('GROQ_API_KEY'), 'openai/gpt-oss-120b'),
  },
  {
    key: 'openrouter',
    supportsTools: true,
    isConfigured: () => Boolean(env('OPENROUTER_API_KEY')),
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
  options: { toolsOnly?: boolean } = {},
): GatewayLayer[] {
  const rank = new Map(BRAIN_PRIORITY[profile].map((key, index) => [key, index]));
  const ordered = GATEWAY_LAYERS.filter((layer) => layer.isConfigured()).sort(
    (a, b) => (rank.get(a.key) ?? 99) - (rank.get(b.key) ?? 99),
  );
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

export function gatewayCandidates(
  options: { toolsOnly?: boolean; profile?: BrainProfile } = {},
): Array<{
  id: string;
  name: string;
  contextLength: null;
  pricing: null;
  supportsTools: boolean;
  createModel: () => LanguageModel;
}> {
  const layers = gatewayLayersFor(options.profile ?? 'agent-architect', {
    toolsOnly: options.toolsOnly ?? true,
  });
  return layers.map((layer) => ({
    id: EXELYN_FREE_MODEL_ID,
    name: EXELYN_FREE_MODEL_NAME,
    contextLength: null,
    pricing: null,
    supportsTools: layer.supportsTools,
    createModel: layer.create,
  }));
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
