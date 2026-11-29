/**
 * Decides whether a finished agent turn justifies booting a WebContainer
 * preview. Booting costs hundreds of megabytes in the user's tab, so a turn
 * that changed nothing (a question, an explanation) must not trigger it.
 */
export function shouldBootPreview(baseline: string | null, current: string | null): boolean {
  if (!current || !baseline) return true;
  return current !== baseline;
}
