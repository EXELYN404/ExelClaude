import { describe, expect, it } from 'vitest';
import { applySummary, buildSummarizationPrompt, shouldSummarize, splitForSummary, transcriptChars } from '@/lib/agent/condenser';

const msg = (role: string, content: string) => ({ role, content });

describe('condenser', () => {
  it('only triggers on a long transcript', () => {
    expect(shouldSummarize([msg('user', 'x'.repeat(50_000))])).toBe(false);
    const long = Array.from({ length: 12 }, () => msg('user', 'x'.repeat(3_000)));
    expect(shouldSummarize(long)).toBe(true);
    expect(transcriptChars(long)).toBe(36_000);
  });

  it('keeps the newest turns and folds the rest into a system note', () => {
    const history = [
      msg('system', 'rules'),
      ...Array.from({ length: 12 }, (_, index) => msg(index % 2 ? 'assistant' : 'user', `turn ${index}`)),
    ];
    const { older, recent } = splitForSummary(history, 4);
    expect(older).toHaveLength(8);
    expect(recent).toHaveLength(4);
    const condensed = applySummary(history, 'Sudah menulis src/a.ts', 4);
    expect(condensed[0]).toEqual(msg('system', 'rules'));
    expect(condensed[1].role).toBe('system');
    expect(String(condensed[1].content)).toContain('src/a.ts');
    expect(condensed).toHaveLength(6);
  });

  it('returns the history untouched for an empty summary', () => {
    const history = [msg('user', 'hi')];
    expect(applySummary(history, '   ')).toEqual(history);
  });

  it('asks for the facts that matter, not prose', () => {
    const prompt = buildSummarizationPrompt([msg('assistant', 'edited src/b.ts')]);
    expect(prompt).toContain('file yang sudah dibuat/diubah');
    expect(prompt).toContain('src/b.ts');
  });
});
