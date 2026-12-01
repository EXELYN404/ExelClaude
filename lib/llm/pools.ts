/**
 * Kilo `auto/free`-style routing pools.
 *
 * A pool is a *preference*, never a hard partition: the chain always keeps every
 * configured layer behind the pool members, so exhausting one pool cascades into
 * the rest of the system instead of ending the turn. Pure module: shared by the
 * server router and the unit tests.
 */

import type { BrainLayerKey } from './task-intent';

export type RoutingPool = 'A' | 'B1' | 'B2' | 'C' | 'D';

export interface PoolSelectionInput {
  mode: 'chat' | 'agent';
  /** True once the conversation carries an image part. */
  hasImages?: boolean;
  /** True when the last turn asked for a picture instead of code. */
  imageRequest?: boolean;
  /** `agent` phase: the first turn plans, the rest execute. */
  agentPhase?: 'plan' | 'execute';
  /** The previous tool round failed, so this one is debugging. */
  lastToolFailed?: boolean;
  /** The user asked for code / a fix / a component. */
  codeIntent?: boolean;
}

/**
 * Pools, in the order the product describes them:
 * - `A`  general chat and fast answers;
 * - `B1` agent planning / deep reasoning (the architect phase);
 * - `B2` code generation, tool execution and debugging;
 * - `C`  multimodal vision turns;
 * - `D`  image generation (served by the image endpoint, not a chat model).
 */
export function selectPool(input: PoolSelectionInput): RoutingPool {
  if (input.imageRequest) return 'D';
  if (input.hasImages) return 'C';
  if (input.mode === 'chat') return 'A';
  if (input.codeIntent || input.lastToolFailed || input.agentPhase === 'execute') return 'B2';
  return 'B1';
}

/**
 * Leading gateways per pool. Everything else in `PROVIDERS` follows as the
 * cascade, and each gateway's own health still reorders its models.
 */
export const POOL_LEAD: Record<RoutingPool, BrainLayerKey[]> = {
  A: ['opencode-zen', 'github-models', 'llm-gateway', 'pollinations', 'kilo', 'groq', 'cerebras', 'zai', 'gemini', 'cloudflare', 'nvidia', 'sambanova', 'hf-space', 'openrouter'],
  B1: ['opencode-zen', 'github-models', 'llm-gateway', 'pollinations', 'kilo', 'gemini', 'cerebras', 'zai', 'groq', 'nvidia', 'sambanova', 'cloudflare', 'hf-space', 'openrouter'],
  B2: ['opencode-zen', 'github-models', 'llm-gateway', 'kilo', 'pollinations', 'cerebras', 'gemini', 'nvidia', 'sambanova', 'zai', 'groq', 'cloudflare', 'hf-space', 'openrouter'],
  C: ['opencode-zen', 'github-models', 'pollinations', 'zai', 'gemini', 'llm-gateway', 'groq', 'cloudflare', 'openrouter'],
  D: ['pollinations'],
};

/** Pools a given upstream model serves. `undefined` means "every pool". */
export type ModelPools = RoutingPool[] | undefined;

export function servesPool(pools: ModelPools, pool: RoutingPool): boolean {
  if (!pools) return true;
  return pools.includes(pool);
}
