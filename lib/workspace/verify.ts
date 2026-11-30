/**
 * Picks the command that proves a freshly generated project still compiles.
 * The preview only starts after this passes, so a broken build is reported
 * instead of showing a blank iframe.
 */
export interface VerificationCommand {
  command: string;
  label: string;
}

interface PackageJsonShape {
  scripts?: Record<string, string>;
}

export function pickVerificationCommand(
  packageJson: string | null | undefined,
  hasTsConfig: boolean,
): VerificationCommand | null {
  let scripts: Record<string, string> = {};
  if (packageJson) {
    try {
      const parsed = JSON.parse(packageJson) as PackageJsonShape;
      scripts = parsed.scripts ?? {};
    } catch {
      scripts = {};
    }
  }

  const build = scripts.build?.trim();
  const isPlaceholder = !build || /^(echo\b|true\b|exit 0\b|no-op\b)/i.test(build);
  if (build && !isPlaceholder) {
    return { command: 'npm run build', label: 'build' };
  }
  if (hasTsConfig) {
    return { command: 'npx tsc --noEmit --pretty false', label: 'type check' };
  }
  return null;
}

const NOISE = /^\s*(>|npm (warn|notice)|added \d+ packages|found 0 vulnerabilities)/i;

/** Keeps the first few real error lines so the chat card stays readable. */
export function summarizeBuildFailure(output: string, limit = 12): string {
  const lines = output
    .split(/\r?\n/)
    .map((line) => line.trimEnd())
    .filter((line) => line.trim().length > 0 && !NOISE.test(line));
  if (lines.length === 0) return 'Build failed without output.';
  const picked = lines.slice(0, limit);
  if (lines.length > limit) picked.push(`… ${lines.length - limit} more line(s)`);
  return picked.join('\n');
}
