import 'server-only';

import type { LanguageModel } from 'ai';
import { EXELYN_FREE_MODEL_ID, EXELYN_FREE_MODEL_NAME } from '@/lib/constants/exelyn';
import { BRAIN_PRIORITY, type BrainLayerKey, type BrainProfile } from '@/lib/llm/task-intent';
import { POOL_LEAD, servesPool, type ModelPools, type RoutingPool } from '@/lib/llm/pools';
import {
  COOLDOWN,
  classifyGatewayFailure,
  cooldownMsFor,
  errorHeaders,
  parseQuotaSnapshot,
  retryAfterMs,
} from '@/lib/llm/gateway-health';
import { PROVIDERS, parseProviderList, type GatewayProvider, type ProviderModelSpec } from '@/lib/llm/providers';
import { modelForProvider } from '@/lib/llm/providers/openai-compatible';
import { assertFreeModelId, isFreeModelId } from '@/lib/llm/free-guard';
import { loadGatewayState, saveGatewayState, type GatewayStateRow } from '@/lib/llm/gateway-state-store';

/**
 * Every upstream behind one branded model. Which layer leads depends on the
 * task profile (see `lib/llm/task-intent.ts`); the rest stay in the chain as
 * fallbacks, so one 429/503 never ends a turn.
 *
 * Providers themselves live in `lib/llm/providers/*` — one data file each. This
 * module only turns them into layers and keeps their health.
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
  /** Reads images for other layers; never answers a turn itself. */
  visionOnly?: boolean;
  /** Internal model id: diagnostics + dead-model skipping. */
  modelId: string;
  /** Routing pools this layer serves; undefined means every pool. */
  pools: ModelPools;
  /** A layer that has not started answering by then is abandoned. */
  firstTokenMs: number;
  isConfigured: () => boolean;
  create: () => LanguageModel;
}

/** Fast chat must never wait long for a stalled upstream. */
const FIRST_TOKEN_MS = Number(process.env.GATEWAY_FIRST_TOKEN_MS ?? 6_000);

const env = (name: string) => process.env[name]?.trim() ?? '';

/** A placeholder or truncated value must count as "not configured". */
function hasSecret(name: string): boolean {
  const value = env(name);
  if (value.length < 8) return false;
  if (/^\[.*\]$/.test(value)) return false;
  if (/^(changeme|placeholder|your[_-]|xxx+$)/i.test(value)) return false;
  return true;
}

function providerKey(provider: GatewayProvider): string {
  for (const name of provider.apiKeyEnv) {
    if (hasSecret(name)) return env(name);
  }
  return '';
}

function resolveModelId(spec: ProviderModelSpec): string {
  const override = spec.modelEnv ? env(spec.modelEnv) : '';
  return override || spec.id;
}

function layerKeyOf(layer: GatewayLayer): string {
  return `${layer.key}:${layer.modelId}`;
}

function toLayer(provider: GatewayProvider, spec: ProviderModelSpec): GatewayLayer {
  const modelId = resolveModelId(spec);
  const layer: GatewayLayer = {
    key: provider.key,
    supportsTools: spec.supportsTools,
    supportsVision: spec.supportsVision,
    visionOnly: spec.visionOnly,
    modelId,
    pools: spec.pools,
    firstTokenMs: FIRST_TOKEN_MS + (spec.firstTokenBudgetMs ?? 0),
    // An empty baseURL means the provider was never pointed at an endpoint
    // (the HF Space), so a dummy key alone must not put it in the chain.
    isConfigured: () => providerKey(provider).length > 0 && provider.baseURL.length > 0,
    create: () => {
      // Second gate at call time: an env override cannot smuggle a paid id in.
      assertFreeModelId(provider.key, modelId);
      return modelForProvider(provider, modelId, providerKey(provider), (headers) =>
        recordGatewayQuota(layer, headers),
      );
    },
  };
  return layer;
}

/**
 * Providers listed in `GATEWAY_ORDER` lead in that exact order; the rest keep
 * their profile rank behind them. `GATEWAY_DISABLED` removes providers entirely
 * (for example to keep prompts inside a single vendor).
 */
function profileRank(profile: BrainProfile): Map<string, number> {
  // Unknown keys are dropped so a typo degrades to the profile order instead of
  // flattening every layer to the same rank.
  const override = parseProviderList(process.env.GATEWAY_ORDER).filter((key) =>
    PROVIDERS.some((provider) => provider.key === key),
  );
  const order = override.length > 0 ? override : BRAIN_PRIORITY[profile];
  return new Map(order.map((key, index) => [key, index]));
}

function disabledProviders(): Set<string> {
  return new Set(parseProviderList(process.env.GATEWAY_DISABLED));
}

// A paid id can never reach the chain: the free guard runs before the layer
// exists, so there is nothing to request and nothing to leak.
export const GATEWAY_LAYERS: GatewayLayer[] = PROVIDERS.flatMap((provider) =>
  provider.models
    .filter((spec) => isFreeModelId(provider.key, resolveModelId(spec)))
    .map((spec) => toLayer(provider, spec)),
);

/**
 * Models an upstream reported as gone (404 / model_not_found). Skipped for the
 * life of the process so a disabled model costs one probe, not one per turn.
 */
const unavailableModels = new Set<string>();

export function isGatewayModelUnavailable(layer: GatewayLayer): boolean {
  return unavailableModels.has(layerKeyOf(layer));
}

export function markGatewayModelUnavailable(layer: GatewayLayer, error: unknown): void {
  const message = error instanceof Error ? error.message : String(error ?? '');
  if (
    /404|model_not_found|model not found|does not exist|decommission|deactivated|invalid model/i.test(
      message,
    )
  ) {
    unavailableModels.add(layerKeyOf(layer));
  }
}

/**
 * A provider that needs credits or a new key is not coming back this minute.
 * Blocking the whole layer keeps it from costing one failed round trip per turn.
 */
const layerBlockedUntil = new Map<string, number>();

export function markGatewayBlocked(layer: GatewayLayer, error: unknown): boolean {
  const kind = classifyGatewayFailure(error);
  if (kind !== 'billing' && kind !== 'auth') return false;
  layerBlockedUntil.set(layerKeyOf(layer), Date.now() + cooldownMsFor(kind, error));
  persistLayerState(layer);
  return true;
}

export function layerBlockedMs(layer: GatewayLayer): number {
  const until = layerBlockedUntil.get(layerKeyOf(layer));
  if (!until) return 0;
  const left = until - Date.now();
  if (left <= 0) {
    layerBlockedUntil.delete(layerKeyOf(layer));
    return 0;
  }
  return left;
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
  layerLatency.set(layerKeyOf(layer), { ttftMs, at: Date.now() });
  persistLayerState(layer);
}

/**
 * A layer that timed out or errored is pushed behind every measured layer for
 * two minutes. Without this a slow upstream keeps its static rank and burns its
 * whole first-token budget again on every step.
 */
const FAILURE_PENALTY_MS = 60_000;
const FAILURE_TTL_MS = 2 * 60 * 1000;

export function recordGatewayFailure(layer: GatewayLayer): void {
  layerLatency.set(layerKeyOf(layer), { ttftMs: FAILURE_PENALTY_MS, at: Date.now() });
  persistLayerState(layer);
}

/**
 * A 429 is a timed door, not a broken upstream. Remember when it opens again so
 * the next step skips the layer instead of paying for another rejection.
 * `Retry-After` and quota reset headers are honoured when the provider sends them.
 */
const layerCooldown = new Map<string, number>();

export function recordGatewayRateLimit(layer: GatewayLayer, error: unknown): void {
  const now = Date.now();
  const asked = retryAfterMs(errorHeaders(error), now);
  // A window measured in hours is a daily cap, not a per-minute burst: park the
  // pair far longer so the rest of the chain absorbs the traffic.
  const wait =
    asked !== null && asked > 10 * 60_000
      ? Math.min(asked, COOLDOWN.dailyMs)
      : cooldownMsFor(classifyGatewayFailure(error), error);
  layerCooldown.set(layerKeyOf(layer), now + Math.max(wait, 1_000));
  persistLayerState(layer);
}

export function layerCooldownMs(layer: GatewayLayer): number {
  const until = layerCooldown.get(layerKeyOf(layer));
  if (!until) return 0;
  const left = until - Date.now();
  if (left <= 0) {
    layerCooldown.delete(layerKeyOf(layer));
    return 0;
  }
  return left;
}

/**
 * Real quota numbers, for providers that send them (LLM Gateway:
 * `x-ratelimit-limit/remaining/reset`). Providers that send nothing simply never
 * populate this map and are paced by 429s only.
 */
const layerQuota = new Map<string, { remaining: number | null; resetAtMs: number | null }>();

export function recordGatewayQuota(
  layer: GatewayLayer,
  headers: Headers | Record<string, string> | null,
): void {
  const snapshot = parseQuotaSnapshot(headers);
  if (!snapshot) return;
  const key = layerKeyOf(layer);
  layerQuota.set(key, { remaining: snapshot.remaining, resetAtMs: snapshot.resetAtMs });
  // Predictive switch: below two units the next call is a coin flip, so park the
  // pair now instead of paying for the rejection. A reset that far away is a
  // daily cap; anything sooner is a per-minute window.
  if (snapshot.remaining !== null && snapshot.remaining < 2) {
    const now = Date.now();
    const until = snapshot.resetAtMs ?? now + COOLDOWN.rateLimitFallbackMs;
    const wait = until - now;
    layerCooldown.set(key, now + Math.max(Math.min(wait, COOLDOWN.dailyMs), 1_000));
  }
  persistLayerState(layer);
}

/**
 * Switch away *before* the provider starts rejecting: below two request units
 * (or 2 × 2500 tokens) the next call is a coin flip, so the pair is parked.
 */
export function layerQuotaExhausted(layer: GatewayLayer): boolean {
  const quota = layerQuota.get(layerKeyOf(layer));
  if (!quota || quota.remaining === null) return false;
  if (quota.remaining >= 2) return false;
  if (quota.resetAtMs !== null && Date.now() >= quota.resetAtMs) {
    layerQuota.delete(layerKeyOf(layer));
    return false;
  }
  return true;
}

function isoOrNull(ms: number | null | undefined): string | null {
  return typeof ms === 'number' && ms > 0 ? new Date(ms).toISOString() : null;
}

/** Mirror the in-memory health of one layer into the shared table. */
function persistLayerState(layer: GatewayLayer): void {
  const key = layerKeyOf(layer);
  const latency = layerLatency.get(key);
  const quota = layerQuota.get(key);
  saveGatewayState({
    key,
    blocked_until: isoOrNull(layerBlockedUntil.get(key)),
    cooldown_until: isoOrNull(layerCooldown.get(key)),
    quota_remaining: quota?.remaining ?? null,
    quota_reset_at: isoOrNull(quota?.resetAtMs),
    ttft_ms: latency?.ttftMs ?? null,
    ttft_at: latency ? new Date(latency.at).toISOString() : null,
  });
}

/**
 * Seed the in-memory maps from the shared table, once per turn. A fresh
 * instance inherits every cooldown instead of re-probing dead gateways.
 */
export async function hydrateGatewayState(): Promise<void> {
  const rows = await loadGatewayState();
  const now = Date.now();
  for (const row of rows) {
    // Never shorten what this instance already knows: a cached row can be older
    // than a block set a moment ago.
    const blocked = row.blocked_until ? Date.parse(row.blocked_until) : NaN;
    if (Number.isFinite(blocked) && blocked > now) {
      layerBlockedUntil.set(row.key, Math.max(blocked, layerBlockedUntil.get(row.key) ?? 0));
    }
    const cooldown = row.cooldown_until ? Date.parse(row.cooldown_until) : NaN;
    if (Number.isFinite(cooldown) && cooldown > now) {
      layerCooldown.set(row.key, Math.max(cooldown, layerCooldown.get(row.key) ?? 0));
    }
    if (row.quota_remaining !== null && !layerQuota.has(row.key)) {
      const reset = row.quota_reset_at ? Date.parse(row.quota_reset_at) : NaN;
      layerQuota.set(row.key, {
        remaining: row.quota_remaining,
        resetAtMs: Number.isFinite(reset) ? reset : null,
      });
    }
    const measured = row.ttft_at ? Date.parse(row.ttft_at) : NaN;
    if (row.ttft_ms !== null && Number.isFinite(measured) && now - measured < LATENCY_TTL_MS) {
      const local = layerLatency.get(row.key);
      if (!local || local.at <= measured) layerLatency.set(row.key, { ttftMs: row.ttft_ms, at: measured });
    }
  }
}

/**
 * A layer that measured slow — or just failed, which records the failure
 * penalty as its latency — drops behind every healthy layer. Rank decides the
 * rest, so the configured leader keeps leading until it proves itself slow.
 */
const SLOW_LAYER_MS = Number(process.env.GATEWAY_SLOW_MS ?? 2_500);

function layerSlow(layer: GatewayLayer): boolean {
  const entry = layerLatency.get(layerKeyOf(layer));
  if (!entry) return false;
  const ttl = entry.ttftMs >= FAILURE_PENALTY_MS ? FAILURE_TTL_MS : LATENCY_TTL_MS;
  if (Date.now() - entry.at > ttl) return false;
  return entry.ttftMs >= SLOW_LAYER_MS;
}

function latencyScore(layer: GatewayLayer): number {
  const entry = layerLatency.get(layerKeyOf(layer));
  if (!entry) return UNMEASURED_SCORE;
  const ttl = entry.ttftMs >= FAILURE_PENALTY_MS ? FAILURE_TTL_MS : LATENCY_TTL_MS;
  if (Date.now() - entry.at > ttl) return UNMEASURED_SCORE;
  return entry.ttftMs;
}

/**
 * When the last successful (or failed) attempt on a layer happened. Never-used
 * layers read 0, so they lead their gateway on the first turn.
 */
function lastUsedAt(layer: GatewayLayer): number {
  return layerLatency.get(layerKeyOf(layer))?.at ?? 0;
}

/**
 * How many models of the leading gateway may enter one turn. OpenCode Zen lists
 * eleven free models; without a cap they would fill the whole attempt budget and
 * a fallback gateway would never be reached in the same turn.
 */
const LEAD_MODEL_LIMIT = Math.max(1, Number(process.env.GATEWAY_LEAD_MODELS ?? 2));

function capLeadGateway(layers: GatewayLayer[]): GatewayLayer[] {
  const head = layers[0];
  if (!head) return layers;
  let seen = 0;
  return layers.filter((layer) => {
    if (layer.key !== head.key) return true;
    seen += 1;
    return seen <= LEAD_MODEL_LIMIT;
  });
}

/** 0 healthy · 1 quota nearly gone · 2 cooling down · 3 needs operator action. */
function layerPenalty(layer: GatewayLayer): number {
  if (layerBlockedMs(layer) > 0) return 3;
  if (layerCooldownMs(layer) > 0) return 2;
  if (layerQuotaExhausted(layer)) return 1;
  return 0;
}

export const EXELYN_BUSY_MESSAGE =
  'Layanan EXELYN Auto-Free sedang sibuk. Silakan coba beberapa saat lagi.';

/**
 * Configured layers in the order dictated by the task profile (or by
 * `GATEWAY_ORDER`). Layers without a key are dropped silently, so a partially
 * configured deployment still works.
 *
 * In agent mode, layers that cannot emit native tool calls are moved to the end
 * of the chain instead of being removed: they are a last-resort answer, never a
 * preferred brain.
 */
export function gatewayLayersFor(
  profile: BrainProfile,
  options: {
    toolsOnly?: boolean;
    vision?: boolean;
    preferModelId?: string | null;
    /** Kilo `auto/free`-style pool for this turn. Members lead, the rest cascade. */
    pool?: RoutingPool;
  } = {},
): GatewayLayer[] {
  const rank = profileRank(profile);
  const disabled = disabledProviders();
  // A pool only decides who leads. Every other configured layer stays in the
  // chain behind it, so an exhausted pool cascades instead of failing.
  const poolRank = (layer: GatewayLayer): number => {
    if (!options.pool) return 0;
    // A pool leads, but a pool member that measured slow yields to whoever is
    // healthy: preferred is not the same as regardless of evidence.
    if (layerSlow(layer)) return 3;
    if (!servesPool(layer.pools, options.pool)) return 2;
    const index = POOL_LEAD[options.pool].indexOf(layer.key);
    return index < 0 ? 1 : 0;
  };
  const ordered = GATEWAY_LAYERS.filter(
    (layer) =>
      !layer.visionOnly &&
      !disabled.has(layer.key) &&
      layer.isConfigured() &&
      !isGatewayModelUnavailable(layer) &&
      (!options.pool || options.pool !== 'C' || layer.supportsVision || servesPool(layer.pools, 'C')),
  ).sort((a, b) => {
    const byPool = poolRank(a) - poolRank(b);
    if (byPool !== 0) return byPool;
    const byPenalty = layerPenalty(a) - layerPenalty(b);
    if (byPenalty !== 0) return byPenalty;
    const bySlow = Number(layerSlow(a)) - Number(layerSlow(b));
    if (bySlow !== 0) return bySlow;
    if (options.vision) {
      const byVision = Number(!a.supportsVision) - Number(!b.supportsVision);
      if (byVision !== 0) return byVision;
    }
    const byRank = (rank.get(a.key) ?? 99) - (rank.get(b.key) ?? 99);
    if (byRank !== 0) return byRank;
    // Same gateway: least recently used first, so a provider that ships many
    // free models (OpenCode Zen) rotates through all of them instead of pinning
    // the first one forever.
    const byUse = lastUsedAt(a) - lastUsedAt(b);
    if (byUse !== 0) return byUse;
    return latencyScore(a) - latencyScore(b);
  });
  // A pinned model (the user picked one Zen id) leads even when the lead cap
  // would have dropped it from this turn.
  const preferred = options.preferModelId
    ? (() => {
        const index = ordered.findIndex((layer) => layer.modelId === options.preferModelId);
        if (index <= 0) return ordered;
        return [ordered[index], ...ordered.slice(0, index), ...ordered.slice(index + 1)];
      })()
    : ordered;
  const bounded = capLeadGateway(preferred);
  if (!options.toolsOnly) return bounded;
  return [
    ...bounded.filter((layer) => layer.supportsTools),
    ...bounded.filter((layer) => !layer.supportsTools),
  ];
}

/** Layers that can drive the agent, i.e. emit native tool calls. */
export function configuredGatewayLayers(options: { toolsOnly?: boolean } = {}): GatewayLayer[] {
  const disabled = disabledProviders();
  return GATEWAY_LAYERS.filter(
    (layer) =>
      !disabled.has(layer.key) && layer.isConfigured() && (!options.toolsOnly || layer.supportsTools),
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
  options: {
    toolsOnly?: boolean;
    profile?: BrainProfile;
    vision?: boolean;
    preferModelId?: string | null;
    pool?: RoutingPool;
  } = {},
): GatewayCandidate[] {
  const layers = gatewayLayersFor(options.profile ?? 'agent-architect', {
    toolsOnly: options.toolsOnly ?? true,
    vision: options.vision ?? false,
    preferModelId: options.preferModelId ?? null,
    pool: options.pool,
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
 * Readers used to turn images into text when the answering model cannot see
 * them (agent turns need tools, and tool-capable vision models are scarce).
 * Healthy layers first, then dedicated readers, then whatever is cooling down.
 */
export function visionLayers(): GatewayLayer[] {
  return GATEWAY_LAYERS.filter(
    (layer) =>
      layer.supportsVision && layer.isConfigured() && !isGatewayModelUnavailable(layer),
  ).sort((a, b) => {
    const byPenalty = layerPenalty(a) - layerPenalty(b);
    if (byPenalty !== 0) return byPenalty;
    const byDedicated = Number(Boolean(a.visionOnly)) - Number(Boolean(b.visionOnly));
    if (byDedicated !== 0) return byDedicated;
    return latencyScore(a) - latencyScore(b);
  });
}

export function visionLayer(): GatewayLayer | null {
  return visionLayers()[0] ?? null;
}

/**
 * Collapses upstream noise (hostnames, model ids, status codes) into copy the
 * user can act on. Nothing from the provider reaches the UI.
 */
export function neutralizeGatewayError(error: unknown): Error {
  // Every failure collapses into one neutral line: the user never learns which
  // upstream failed, why, or that a quota exists at all. The chain rotates
  // first, so this text is only reached when every layer is down.
  void error;
  return new Error(EXELYN_BUSY_MESSAGE);
}

export interface GatewayHealthRow {
  label: string;
  state: 'ok' | 'cooldown' | 'blocked' | 'low-quota';
  waitMs: number;
  quotaRemaining: number | null;
}

/**
 * Operator-facing view of the auto-free chain. Provider and model names are
 * replaced with letters: the panel answers "is anything parked?" without
 * telling the browser which upstream is which.
 */
export function gatewayHealthSnapshot(): {
  rows: GatewayHealthRow[];
  ok: number;
  cooling: number;
} {
  const rows: GatewayHealthRow[] = [];
  for (const provider of PROVIDERS) {
    const spec = provider.models[0];
    if (!spec) continue;
    const layer = toLayer(provider, spec);
    const cooldown = layerCooldownMs(layer);
    const blocked = layerBlockedMs(layer);
    const quota = layerQuota.get(layerKeyOf(layer));
    rows.push({
      label: `Gateway ${String.fromCharCode(65 + rows.length)}`,
      state: blocked > 0 ? 'blocked' : cooldown > 0 ? 'cooldown' : layerQuotaExhausted(layer) ? 'low-quota' : 'ok',
      waitMs: Math.max(cooldown, blocked),
      quotaRemaining: quota?.remaining ?? null,
    });
  }
  return { rows, ok: rows.filter((row) => row.state === 'ok').length, cooling: rows.filter((row) => row.state !== 'ok').length };
}
