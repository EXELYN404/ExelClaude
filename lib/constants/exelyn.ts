/** Shared with client components: no server-only imports allowed here. */
export const EXELYN_FREE_MODEL_ID = 'exelyn-auto-free';
export const EXELYN_FREE_MODEL_NAME = 'EXELYN Auto-Free';
/** Coding-agent model served by the EXELYN Hugging Face Space. */
export const EXELYN_1P_MODEL_ID = 'EXELYN-1P';
export const EXELYN_1P_MODEL_NAME = 'EXELYN-1P';

/**
 * Free model ids served by the OpenCode Zen gateway, the leading upstream of
 * `EXELYN Auto-Free`. Only these eleven may ever be requested there.
 */
export const EXELYN_ZEN_FREE_MODEL_IDS = [
  'beam-free',
  'big-pickle',
  'deepseek-v4.1-flash-free',
  'flint-40b-free',
  'hy4-flash-free',
  'iceman-free',
  'mimo-v2.6-flash-free',
  'nemotron-3.5-lightning-free',
  'nemotron-3.5-super-vl-free',
  'seaglass-alpha-free',
  'tidepool-alpha-free',
] as const;

/**
 * Prefix that pins the branded router to one upstream model, e.g.
 * `exelyn-free:beam-free`. The server strips it before calling the gateway, so
 * usage and errors still report `EXELYN Auto-Free`.
 */
export const EXELYN_FREE_UPSTREAM_PREFIX = 'exelyn-free:';

export interface ExelynFreeUpstreamOption {
  id: string;
  name: string;
}

/**
 * The only entry any client may ever see. Upstream gateways and model ids stay
 * on the server: pinning one is accepted for backwards compatibility through
 * `parseExelynFreeUpstream`, but it is never advertised.
 */
export const EXELYN_UNIFIED_MODEL = {
  id: EXELYN_FREE_MODEL_ID,
  name: EXELYN_FREE_MODEL_NAME,
} as const;

/** `exelyn-free:beam-free` -> `beam-free`; anything else -> null. */
export function parseExelynFreeUpstream(modelId: string | null | undefined): string | null {
  const trimmed = modelId?.trim();
  if (!trimmed || !trimmed.startsWith(EXELYN_FREE_UPSTREAM_PREFIX)) return null;
  const upstream = trimmed.slice(EXELYN_FREE_UPSTREAM_PREFIX.length).trim();
  if (!upstream) return null;
  return upstream;
}
