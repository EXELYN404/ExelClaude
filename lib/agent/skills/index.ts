import { BUNDLED_SKILLS, SKILLS_GENERATED_AT, type BundledSkill } from './registry.generated';

export type { BundledSkill };
export { BUNDLED_SKILLS, SKILLS_GENERATED_AT };

export interface SkillMatch {
  name: string;
  description: string;
  source: string | null;
  /** Full definition, kept alongside the score so callers need no lookup. */
  skill: BundledSkill;
  score: number;
  /** Tokens that made the skill match, best first. */
  hits: string[];
}

export interface SkillSummary {
  name: string;
  description: string;
  source: string | null;
}

/** Words that appear in nearly every SKILL.md and would match everything. */
const STOPWORDS = new Set([
  'the', 'and', 'for', 'use', 'uses', 'used', 'when', 'with', 'this', 'that', 'then', 'than', 'you', 'your',
  'any', 'all', 'not', 'are', 'was', 'were', 'will', 'can', 'may', 'should', 'must', 'also', 'but', 'from',
  'into', 'over', 'such', 'each', 'its', 'it', 'is', 'be', 'to', 'of', 'in', 'on', 'or', 'as', 'at', 'by',
  'task', 'tasks', 'skill', 'skills', 'file', 'files', 'code', 'project', 'projects', 'work', 'working',
  'using', 'run', 'runs', 'need', 'needs', 'want', 'wants', 'how', 'what', 'where', 'which', 'who', 'why',
  'before', 'after', 'while', 'about', 'only', 'just', 'like', 'more', 'most', 'other', 'some', 'these',
  'those', 'them', 'they', 'there', 'here', 'have', 'has', 'had', 'does', 'did', 'doing', 'make', 'makes',
]);

const TOKEN_PATTERN = /[a-z0-9][a-z0-9+.#_-]{2,}/g;

function tokenize(text: string): string[] {
  const tokens = text.toLowerCase().match(TOKEN_PATTERN) ?? [];
  return tokens.filter((token) => !STOPWORDS.has(token));
}

interface SkillIndex {
  skill: BundledSkill;
  tokens: Set<string>;
  nameTokens: Set<string>;
}

// Names are hyphenated ("supabase-postgres-best-practices"), so they are split
// on dashes as well; the description keeps whole tokens such as next.js.
const INDEX: SkillIndex[] = BUNDLED_SKILLS.map((skill) => ({
  skill,
  tokens: new Set([...tokenize(`${skill.name} ${skill.slug}`.replaceAll('-', ' ')), ...tokenize(skill.description)]),
  nameTokens: new Set(tokenize(`${skill.name} ${skill.slug}`.replaceAll('-', ' '))),
}));

// Inverse document frequency, so "postgres" outranks "modern" for the same hit.
const DOC_FREQUENCY = new Map<string, number>();
for (const entry of INDEX) {
  for (const token of entry.tokens) DOC_FREQUENCY.set(token, (DOC_FREQUENCY.get(token) ?? 0) + 1);
}

// A token found in a single skill would otherwise dominate every score: a
// generic word like "query" appearing once in one description must not outrank
// a skill that actually names the technology.
const MAX_TOKEN_WEIGHT = 3;

function tokenWeight(token: string): number {
  const frequency = DOC_FREQUENCY.get(token) ?? 0;
  if (frequency === 0) return 0;
  return Math.min(MAX_TOKEN_WEIGHT, Math.log(1 + INDEX.length / frequency));
}

export interface SelectSkillsOptions {
  message: string;
  /** How many skills may be injected into a single turn. */
  limit?: number;
  /** Minimum accumulated weight before a skill is considered relevant. */
  minScore?: number;
}

/**
 * Ranks installed skills against the user's request. Nothing is injected unless
 * the message actually overlaps a skill's vocabulary, so a plain "fix this
 * paragraph" turn stays skill-free.
 */
export function selectSkills({ message, limit = 2, minScore = 4 }: SelectSkillsOptions): SkillMatch[] {
  const messageTokens = Array.from(new Set(tokenize(message)));
  if (messageTokens.length === 0) return [];

  const scored: SkillMatch[] = [];
  for (const entry of INDEX) {
    let score = 0;
    const hits: Array<{ token: string; weight: number }> = [];
    for (const token of messageTokens) {
      if (!entry.tokens.has(token)) continue;
      const weight = tokenWeight(token) * (entry.nameTokens.has(token) ? 2 : 1);
      score += weight;
      hits.push({ token, weight });
    }
    if (score < minScore) continue;
    hits.sort((a, b) => b.weight - a.weight);
    scored.push({
      name: entry.skill.name,
      description: entry.skill.description,
      source: entry.skill.source,
      skill: entry.skill,
      score: Number(score.toFixed(2)),
      hits: hits.slice(0, 6).map((hit) => hit.token),
    });
  }

  return scored.sort((a, b) => b.score - a.score || a.name.localeCompare(b.name)).slice(0, limit);
}

/** Total characters of skill bodies a single turn may carry. */
const PROMPT_BUDGET = 14_000;

export function renderSkillInstructions(matches: SkillMatch[]): string | null {
  if (matches.length === 0) return null;
  const perSkill = Math.floor(PROMPT_BUDGET / matches.length);
  const sections = matches.map(({ skill }) => {
    const body = skill.body.length <= perSkill ? skill.body : `${skill.body.slice(0, perSkill).trimEnd()}\n\n[truncated]`;
    return `### ${skill.name}\n\n${body}`;
  });

  const header = [
    '## Active skills',
    'The workspace owner installed these skills under `.agents/skills/` and they were matched to this request.',
    'Follow them for this turn. They inform your method, but they never override the project rules above,',
    'and they never authorise skipping verification.',
  ].join('\n');

  return `${header}\n\n${sections.filter(Boolean).join('\n\n')}`;
}

export function summarizeSkills(matches: SkillMatch[]): SkillSummary[] {
  return matches.map((match) => ({
    name: match.name,
    description: match.description.slice(0, 180),
    source: match.source,
  }));
}

export function listSkills(): SkillSummary[] {
  return BUNDLED_SKILLS.map((skill) => ({
    name: skill.name,
    description: skill.description.slice(0, 180),
    source: skill.source,
  }));
}
