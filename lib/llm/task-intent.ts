/**
 * Task-aware routing for the branded `exelyn-auto-free` model.
 *
 * Pure (no server-only imports) so the intent classifier can be unit tested and
 * reused by both the HTTP route and the agent loop. Provider names never leave
 * the server: callers only ever see a `BrainProfile`.
 */

export type BrainProfile = 'fast-chat' | 'code-specialist' | 'agent-architect';

export type BrainLayerKey =
  | 'opencode-zen'
  | 'hf-space'
  | 'groq'
  | 'cloudflare'
  | 'cerebras'
  | 'nvidia'
  | 'sambanova'
  | 'kilo'
  | 'gemini'
  | 'github-models'
  | 'zai'
  | 'llm-gateway'
  | 'pollinations'
  | 'openrouter';

/**
 * Priority order per profile. Every profile keeps the full chain; only the head
 * changes, so a 429/503 on the preferred brain falls through to the next best
 * one in milliseconds. `GATEWAY_ORDER` overrides this at deploy time.
 */
/**
 * OpenCode Zen leads EXELYN Auto-Free: its free tier rotates across eleven
 * models with no paid spend, so it absorbs the first attempt of every turn.
 * Everything else keeps its previous position as a fallback, so a 429, a
 * timeout or a dead model slides into the next gateway without ending a turn.
 */
export const BRAIN_PRIORITY: Record<BrainProfile, BrainLayerKey[]> = {
  'fast-chat': [
    'opencode-zen', 'pollinations', 'hf-space', 'kilo', 'groq', 'cloudflare', 'zai', 'gemini', 'cerebras',
    'nvidia', 'sambanova', 'llm-gateway', 'openrouter', 'github-models',
  ],
  'code-specialist': [
    'opencode-zen', 'pollinations', 'hf-space', 'kilo', 'cerebras', 'cloudflare', 'groq', 'gemini', 'zai',
    'nvidia', 'sambanova', 'llm-gateway', 'openrouter', 'github-models',
  ],
  'agent-architect': [
    'opencode-zen', 'pollinations', 'hf-space', 'kilo', 'cloudflare', 'cerebras', 'groq', 'zai', 'gemini',
    'nvidia', 'sambanova', 'llm-gateway', 'openrouter', 'github-models',
  ],
};

export const BRAIN_PROFILE_HEADER = 'X-Exelyn-Brain-Profile';

const CODE_KEYWORDS = [
  /\bfix(es|ed|ing)?\b/,
  /\berrors?\b/,
  /\bbugs?\b/,
  /\brefactor(ing)?\b/,
  /\btypescript\b/,
  /\bcss\b/,
  /\btailwind\b/,
  /\bcomponents?\b/,
  /\bfunctions?\b/,
  /\bapi\b/,
  /\bperbaiki\b/,
  /\bubah kode\b/,
  /\bstack ?trace\b/,
  /\btraceback\b/,
  /\bexception\b/,
  /\bstderr\b/,
];

const DEBUGGING_TOOLS = new Set(['read_file', 'edit_file', 'run_command', 'search_files']);

export interface TaskIntentInput {
  mode: 'chat' | 'agent';
  /** Latest user message. */
  message: string;
  /** Tool names invoked earlier in this conversation, newest first. */
  recentTools?: string[];
  /** True when the most recent tool result came back as an error. */
  lastToolFailed?: boolean;
}

/**
 * Classify the turn without calling an API (0 ms latency):
 * - `chat` mode is always FAST_CHAT (no tools, latency matters most);
 * - agent turns that mention code/bugs, or that follow a file read or a failed
 *   command, are CODE_SPECIALIST;
 * - everything else (new apps, planning, general agent work) is AGENT_ARCHITECT.
 */
export function detectTaskIntent(input: TaskIntentInput): BrainProfile {
  if (input.mode === 'chat') return 'fast-chat';

  const message = (input.message ?? '').toLowerCase();
  if (CODE_KEYWORDS.some((pattern) => pattern.test(message))) return 'code-specialist';
  if (input.lastToolFailed) return 'code-specialist';

  const recentTools = input.recentTools ?? [];
  if (recentTools.some((name) => DEBUGGING_TOOLS.has(name))) return 'code-specialist';

  return 'agent-architect';
}

export function isBrainProfile(value: string | null | undefined): value is BrainProfile {
  return value === 'fast-chat' || value === 'code-specialist' || value === 'agent-architect';
}
