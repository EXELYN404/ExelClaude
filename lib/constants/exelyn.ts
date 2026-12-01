/** Shared with client components: no server-only imports allowed here. */
export const EXELYN_FREE_MODEL_ID = 'exelyn-auto-free';
export const EXELYN_FREE_MODEL_NAME = 'EXELYN Auto-Free';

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

/** Selector entries for the eleven Zen free models, branded and prefixed. */
export const EXELYN_FREE_UPSTREAM_OPTIONS: ExelynFreeUpstreamOption[] =
  EXELYN_ZEN_FREE_MODEL_IDS.map((id) => ({
    id: `${EXELYN_FREE_UPSTREAM_PREFIX}${id}`,
    name: `${EXELYN_FREE_MODEL_NAME} · ${id}`,
  }));

/** `exelyn-free:beam-free` -> `beam-free`; anything else -> null. */
export function parseExelynFreeUpstream(modelId: string | null | undefined): string | null {
  const trimmed = modelId?.trim();
  if (!trimmed || !trimmed.startsWith(EXELYN_FREE_UPSTREAM_PREFIX)) return null;
  const upstream = trimmed.slice(EXELYN_FREE_UPSTREAM_PREFIX.length).trim();
  if (!upstream) return null;
  return (EXELYN_ZEN_FREE_MODEL_IDS as readonly string[]).includes(upstream) ? upstream : null;
}
