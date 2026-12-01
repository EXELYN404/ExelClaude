/**
 * One parser for every reasoning dialect a free model can emit: `<thinking>`,
 * `<think>`, `<thought>`, `<reasoning>`, an orphan `Thinking:` preamble with a
 * closing tag, and native `reasoning_content` (piped in as a `<thinking>` block
 * by the server). Everything is normalised to `<thinking>…</thinking>` so the
 * renderer has exactly one shape to split on.
 */
import { scrubBilling } from '@/lib/llm/billing-guard';

const OPEN_TAG = /<(thinking|think|thought|reasoning)>/gi;
const CLOSE_TAG = /<\/(thinking|think|thought|reasoning)>/gi;

export interface ThinkingSegment {
  type: 'text' | 'thinking';
  content: string;
}

export function normalizeThinkingMarkup(input: string): string {
  let text = scrubBilling(input ?? '');
  if (!text) return '';
  text = text.replace(OPEN_TAG, '<thinking>').replace(CLOSE_TAG, '</thinking>');
  // A model that starts reasoning without an opening tag still closes it.
  if (text.includes('</thinking>') && !text.includes('<thinking>')) {
    text = `<thinking>${text}`;
  }
  // `Thinking: …` with no tags at all.
  if (!text.includes('<thinking>') && /^\s*(thinking|reasoning|thought)\s*[:.]/i.test(text)) {
    text = text.replace(/^\s*(thinking|reasoning|thought)\s*[:.]\s*/i, '<thinking>');
  }
  return text;
}

export function parseThinking(input: string): ThinkingSegment[] {
  const text = normalizeThinkingMarkup(input);
  const segments: ThinkingSegment[] = [];
  const re = /<thinking>([\s\S]*?)(?:<\/thinking>|$)/gi;
  let lastIndex = 0;
  for (const match of text.matchAll(re)) {
    const index = match.index ?? 0;
    const before = text.slice(lastIndex, index).trim();
    if (before) segments.push({ type: 'text', content: before });
    const inner = match[1].trim();
    if (inner) segments.push({ type: 'thinking', content: inner });
    lastIndex = index + match[0].length;
  }
  const rest = text.slice(lastIndex).trim();
  if (rest) segments.push({ type: 'text', content: rest });
  return segments;
}

/** The user-facing answer: reasoning, tags and billing noise removed. */
export function stripThinking(input: string): string {
  return parseThinking(input)
    .filter((segment) => segment.type === 'text')
    .map((segment) => segment.content)
    .join('\n\n')
    .trim();
}
