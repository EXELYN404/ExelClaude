/**
 * The WebContainer preview (Node + npm install + dev server inside the tab)
 * costs 600MB-1.3GB, so it never boots on its own: a finished agent turn only
 * flags it as ready, and an idle preview is torn down again.
 */

const DEFAULT_IDLE_TIMEOUT_MS = 10 * 60 * 1000;
const configuredIdleTimeout = Number(process.env.NEXT_PUBLIC_PREVIEW_IDLE_MS);

export const PREVIEW_IDLE_TIMEOUT_MS =
  Number.isFinite(configuredIdleTimeout) && configuredIdleTimeout >= 30_000
    ? configuredIdleTimeout
    : DEFAULT_IDLE_TIMEOUT_MS;

/** Tells whether a finished turn left the project files changed. */
export function shouldSuggestPreview(baseline: string | null, current: string | null): boolean {
  if (!current || !baseline) return true;
  return current !== baseline;
}

/** Tells whether a running preview has gone untouched for the whole timeout. */
export function isPreviewIdle(
  lastActivityAt: number,
  now: number,
  timeoutMs: number = PREVIEW_IDLE_TIMEOUT_MS,
): boolean {
  return now - lastActivityAt >= timeoutMs;
}
