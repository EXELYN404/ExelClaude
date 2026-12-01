/**
 * Task-aware routing for the branded `exelyn-auto-free` model.
 *
 * Pure (no server-only imports) so the intent classifier can be unit tested and
 * reused by both the HTTP route and the agent loop. Provider names never leave
 * the server: callers only ever see a `BrainProfile`.
 */

export type BrainProfile = 'fast-chat' | 'code-specialist' | 'agent-architect';

export type BrainLayerKey =
  | 'hf-space'
  | 'groq'
  | 'cloudflare'
  | 'cerebras'
  | 'hf-inference'
  | 'nvidia'
  | 'sambanova'
  | 'kilo'
  | 'gemini'
  | 'github-models'
  | 'zai'
  | 'llm-gateway'
  | 'openrouter';

/**
 * Priority order per profile. Every profile keeps the full chain; only the head
 * changes, so a 429/503 on the preferred brain falls through to the next best
 * one in milliseconds. `GATEWAY_ORDER` overrides this at deploy time.
 */
/**
 * Kilo leads EXELYN Auto-Free: its free router has no daily cap, so it is the
 * one upstream that never runs out. Everything else is a fallback — Groq and
 * Z.AI are faster, so they take over as soon as Kilo measures slow.
 */
export const BRAIN_PRIORITY: Record<BrainProfile, BrainLayerKey[]> = {
  'fast-chat': [
    'hf-space', 'kilo', 'groq', 'cloudflare', 'zai', 'gemini', 'cerebras',
    'hf-inference', 'nvidia', 'sambanova', 'llm-gateway', 'openrouter', 'github-models',
  ],
  'code-specialist': [
    'hf-space', 'kilo', 'cerebras', 'cloudflare', 'groq', 'gemini', 'zai',
    'hf-inference', 'nvidia', 'sambanova', 'llm-gateway', 'openrouter', 'github-models',
  ],
  'agent-architect': [
    'hf-space', 'kilo', 'cloudflare', 'cerebras', 'groq', 'zai', 'gemini',
    'hf-inference', 'nvidia', 'sambanova', 'llm-gateway', 'openrouter', 'github-models',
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
