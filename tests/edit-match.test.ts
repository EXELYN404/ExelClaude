import { describe, expect, it } from 'vitest';
import { closestSnippet, findEditMatch, reindentReplacement } from '@/lib/agent/edit-match';

const FILE = `import { useState } from 'react';

export function Counter() {
    const [count, setCount] = useState(0);
    return <button onClick={() => setCount(count + 1)}>{count}</button>;
}
`;

describe('findEditMatch', () => {
  it('matches verbatim snippets exactly', () => {
    const match = findEditMatch(FILE, 'const [count, setCount] = useState(0);');
    expect(match?.kind).toBe('exact');
    expect(match?.matched).toBe('const [count, setCount] = useState(0);');
  });

  it('falls back to whitespace-insensitive line matching', () => {
    const drifted =
      'export   function Counter() {\n  const [count,  setCount] = useState(0);\n\n  return <button onClick={() => setCount(count + 1)}>{count}</button>;\n}';
    const match = findEditMatch(FILE, drifted);
    expect(match?.kind).toBe('fuzzy');
    expect(match?.matched).toContain('useState(0)');
    expect(match?.matched.startsWith('export function Counter()')).toBe(true);
  });

  it('refuses ambiguous snippets so the model must add context', () => {
    const duplicated = 'const a = 1;\nconst a = 1;\n';
    expect(findEditMatch(duplicated, 'const a = 1;')).toBeNull();
  });

  it('returns null when nothing similar exists', () => {
    expect(findEditMatch(FILE, 'export function Missing() {\n  return null;\n}')).toBeNull();
  });
});

describe('reindentReplacement', () => {
  it('aligns new lines with the indentation of the replaced block', () => {
    const matched = '    const a = 1;\n    const b = 2;';
    expect(reindentReplacement(matched, 'const a = 3;\nconst b = 4;')).toBe(
      '    const a = 3;\n    const b = 4;',
    );
  });

  it('leaves unindented matches untouched', () => {
    expect(reindentReplacement('const a = 1;', 'const a = 2;')).toBe('const a = 2;');
  });
});

describe('closestSnippet', () => {
  it('returns the nearest region with line numbers', () => {
    const snippet = closestSnippet(FILE, 'export function Countr() {\n  return null;\n}');
    expect(snippet).toContain('export function Counter()');
    expect(snippet).toMatch(/^\d+: /m);
  });

  it('gives up when nothing overlaps', () => {
    expect(closestSnippet(FILE, 'zzz qqq')).toBeNull();
  });
});
