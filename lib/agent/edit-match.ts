/**
 * Snippet matching for `edit_file`.
 *
 * Models copy code from a truncated read, so whitespace and indentation drift
 * constantly. Exact matching first, then a line-by-line normalised match, then
 * the closest region so the model can correct itself in one step instead of
 * re-reading the whole file.
 */

export interface EditMatch {
  start: number;
  end: number;
  /** The exact original text covered by the match. */
  matched: string;
  /** `exact` keeps the caller's bytes, `fuzzy` re-indents the replacement. */
  kind: 'exact' | 'fuzzy';
}

function normalizeLine(line: string): string {
  return line.replace(/\s+/g, ' ').trim();
}

function lineOffsets(content: string): Array<{ start: number; end: number; text: string }> {
  const result: Array<{ start: number; end: number; text: string }> = [];
  let cursor = 0;
  for (const text of content.split('\n')) {
    result.push({ start: cursor, end: cursor + text.length, text });
    cursor += text.length + 1;
  }
  return result;
}

export function findEditMatch(content: string, oldCode: string): EditMatch | null {
  if (!oldCode) return null;

  const exactIndex = content.indexOf(oldCode);
  if (exactIndex !== -1 && content.indexOf(oldCode, exactIndex + 1) === -1) {
    return { start: exactIndex, end: exactIndex + oldCode.length, matched: oldCode, kind: 'exact' };
  }

  const target = oldCode
    .split('\n')
    .map(normalizeLine)
    .filter((line) => line.length > 0);
  if (target.length === 0) return null;

  const lines = lineOffsets(content);
  const normalized = lines.map((line) => normalizeLine(line.text));
  const firstWanted = target[0];
  let match: EditMatch | null = null;

  for (let start = 0; start < normalized.length; start += 1) {
    if (normalized[start] !== firstWanted) continue;

    let wanted = 0;
    let cursor = start;
    let lastEnd = lines[start].end;
    while (wanted < target.length && cursor < normalized.length) {
      const current = normalized[cursor];
      if (current.length === 0) {
        cursor += 1;
        continue;
      }
      if (current !== target[wanted]) break;
      lastEnd = lines[cursor].end;
      wanted += 1;
      cursor += 1;
    }

    if (wanted !== target.length) continue;
    if (match) return null; // ambiguous: make the model disambiguate
    match = {
      start: lines[start].start,
      end: lastEnd,
      matched: content.slice(lines[start].start, lastEnd),
      kind: 'fuzzy',
    };
  }

  return match;
}

/**
 * Re-indents a replacement so it lines up with the block it replaces. The match
 * starts at the beginning of a line, so the anchor applies to every line —
 * unless the caller already indented its first line.
 */
export function reindentReplacement(matched: string, replacement: string): string {
  const anchor = /^[ \t]*/.exec(matched)?.[0] ?? '';
  if (!anchor || /^[ \t]/.test(replacement)) return replacement;
  return replacement
    .split('\n')
    .map((line) => (line.trim().length === 0 ? line : `${anchor}${line}`))
    .join('\n');
}

/** Closest region to the requested snippet, for a useful failure message. */
export function closestSnippet(content: string, oldCode: string, context = 3): string | null {
  const wanted = oldCode
    .split('\n')
    .map(normalizeLine)
    .find((line) => line.length > 3);
  if (!wanted) return null;

  const lines = lineOffsets(content);
  const wantedTokens = new Set(wanted.split(/[^A-Za-z0-9_$]+/).filter((token) => token.length > 2));

  let bestIndex = -1;
  let bestScore = 0;
  lines.forEach((line, index) => {
    const normalized = normalizeLine(line.text);
    if (normalized.length === 0) return;
    let score = 0;
    for (const token of normalized.split(/[^A-Za-z0-9_$]+/)) {
      if (wantedTokens.has(token)) score += 1;
    }
    if (score > bestScore) {
      bestScore = score;
      bestIndex = index;
    }
  });

  if (bestIndex === -1 || bestScore === 0) return null;

  const from = Math.max(0, bestIndex - context);
  const to = Math.min(lines.length, bestIndex + context + 1);
  return lines
    .slice(from, to)
    .map((line, index) => `${from + index + 1}: ${line.text}`)
    .join('\n');
}
