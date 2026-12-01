/**
 * Shell-command metadata.
 *
 * Commands used to be relayed to the browser for execution; they now run inside
 * the project's Vercel Sandbox, so the metadata helpers survive only for
 * transcripts written by the relay and for risk classification.
 */

export type CommandStatus = 'pending' | 'done' | 'expired';

export type CommandMetadata = {
  kind: 'command_request';
  command: string;
  status: CommandStatus;
  expiresAt: string;
  output?: string;
  exitCode?: number;
  completedAt?: string;
};

export const COMMAND_TIMEOUT_MS = 90_000;

export function buildCommandMetadata(command: string, timeoutMs = COMMAND_TIMEOUT_MS): CommandMetadata {
  return {
    kind: 'command_request',
    command,
    status: 'pending',
    expiresAt: new Date(Date.now() + timeoutMs).toISOString(),
  };
}

export function parseCommandMetadata(raw: string | null | undefined): CommandMetadata | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<CommandMetadata>;
    if (parsed?.kind !== 'command_request' || typeof parsed.command !== 'string') return null;
    if (parsed.status !== 'pending' && parsed.status !== 'done' && parsed.status !== 'expired') return null;
    return {
      kind: 'command_request',
      command: parsed.command,
      status: parsed.status,
      expiresAt: typeof parsed.expiresAt === 'string' ? parsed.expiresAt : new Date(0).toISOString(),
      output: typeof parsed.output === 'string' ? parsed.output : undefined,
      exitCode: typeof parsed.exitCode === 'number' ? parsed.exitCode : undefined,
      completedAt: typeof parsed.completedAt === 'string' ? parsed.completedAt : undefined,
    };
  } catch {
    return null;
  }
}

export function isCommandPending(metadata: CommandMetadata, now = Date.now()): boolean {
  if (metadata.status !== 'pending') return false;
  const expiresAt = Date.parse(metadata.expiresAt);
  return Number.isFinite(expiresAt) && now < expiresAt;
}

const RISKY_PATTERNS = [
  /\brm\b/, /\brmdir\b/, /\bmv\b/, /\bshred\b/, /\bdd\b/,
  /\bgit\s+(push|reset|clean|checkout\s+--)/, /\bnpm\s+(publish|unpublish)/,
  /\bchmod\b/, /\bchown\b/, /\bsudo\b/, /\bkill\b/, /\bpkill\b/,
  /\bcurl\b/, /\bwget\b/, /\bssh\b/, /\bscp\b/, /\bnc\b/,
  />\s*[^&|]/, /\bnpm\s+install\s+-g\b/,
];

/** Commands that can destroy work or reach the network need a human decision. */
export function isRiskyCommand(command: string): boolean {
  const normalized = command.trim().toLowerCase();
  if (!normalized) return false;
  return RISKY_PATTERNS.some((pattern) => pattern.test(normalized));
}
