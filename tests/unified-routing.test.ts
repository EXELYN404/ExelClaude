import { describe, expect, it } from 'vitest';
import { isImageRequest, imagePromptFrom } from '@/lib/llm/image-intent';
import { POOL_LEAD, selectPool, servesPool } from '@/lib/llm/pools';
import { compactToolOutput, dedupeRepeatedReads, MAX_TOOL_OUTPUT_CHARS } from '@/lib/agent/compaction';
import { extractToolCalls, stripToolCallText } from '@/lib/agent/tool-call-normalizer';
import { isConversationalTurn, isRepeatedCommand } from '@/lib/agent/conversational';
import { normalizeThinkingMarkup, stripThinking } from '@/lib/chat/thinking';
import { isBillingLeak, scrubBilling } from '@/lib/llm/billing-guard';

describe('image intent', () => {
  it('detects a generation request in both languages', () => {
    expect(isImageRequest('buatkan gambar kucing oranye lucu')).toBe(true);
    expect(isImageRequest('generate an image of a sunset over the sea')).toBe(true);
    expect(isImageRequest('bikin logo sederhana untuk kedai kopi')).toBe(true);
  });

  it('leaves workspace work alone', () => {
    expect(isImageRequest('perbaiki gambar yang rusak di halaman utama')).toBe(false);
    expect(isImageRequest('fix the build')).toBe(false);
    expect(isImageRequest('halo')).toBe(false);
  });

  it('strips the directive from the prompt', () => {
    expect(imagePromptFrom('buatkan gambar kucing oranye')).toBe('kucing oranye');
  });
});

describe('routing pools', () => {
  it('maps turn shape to a pool', () => {
    expect(selectPool({ mode: 'chat' })).toBe('A');
    expect(selectPool({ mode: 'agent' })).toBe('B1');
    expect(selectPool({ mode: 'agent', codeIntent: true })).toBe('B2');
    expect(selectPool({ mode: 'chat', hasImages: true })).toBe('C');
    expect(selectPool({ mode: 'agent', imageRequest: true })).toBe('D');
  });

  it('leads every pool with a gateway that exists', () => {
    for (const pool of ['A', 'B1', 'B2', 'C', 'D'] as const) {
      expect(POOL_LEAD[pool].length).toBeGreaterThan(0);
    }
  });

  it('treats an unlisted model as serving every pool', () => {
    expect(servesPool(undefined, 'B2')).toBe(true);
    expect(servesPool(['A'], 'B2')).toBe(false);
  });
});

describe('context compaction', () => {
  it('keeps short output untouched', () => {
    expect(compactToolOutput('ok')).toBe('ok');
  });

  it('keeps the head and the tail of a long log', () => {
    const log = `${'a'.repeat(MAX_TOOL_OUTPUT_CHARS)}MIDDLE${'z'.repeat(MAX_TOOL_OUTPUT_CHARS)}`;
    const compacted = compactToolOutput(log);
    expect(compacted.length).toBeLessThan(log.length);
    expect(compacted.startsWith('aaaa')).toBe(true);
    expect(compacted.endsWith('zzzz')).toBe(true);
    expect(compacted).toContain('dipotong');
  });

  it('drops older reads of the same file', () => {
    const messages = [
      { role: 'tool', toolName: 'read_file', content: 'app/page.tsx line 1' },
      { role: 'assistant', content: 'thinking' },
      { role: 'tool', toolName: 'read_file', content: 'app/page.tsx line 1' },
    ];
    expect(dedupeRepeatedReads(messages)).toHaveLength(2);
  });
});

describe('tool-call normalizer', () => {
  const known = new Set(['read_file', 'write_file', 'run_command']);

  it('parses a fenced json call', () => {
    const text = 'Sure.\n```json\n{"name":"read_file","arguments":{"path":"app/page.tsx"}}\n```';
    expect(extractToolCalls(text, known)).toEqual([{ tool: 'read_file', args: { path: 'app/page.tsx' } }]);
  });

  it('parses an xml wrapped call and an OpenAI envelope', () => {
    const xml = '<tool_call>{"tool":"run_command","args":{"command":"ls"}}</tool_call>';
    expect(extractToolCalls(xml, known)).toEqual([{ tool: 'run_command', args: { command: 'ls' } }]);

    const envelope = '{"function":{"name":"write_file","arguments":"{\\"path\\":\\"a.ts\\"}"}}';
    expect(extractToolCalls(envelope, known)).toEqual([{ tool: 'write_file', args: { path: 'a.ts' } }]);
  });

  it('ignores unknown tools and strips leaked envelopes', () => {
    const leaked = 'Here you go\n```json\n{"name":"delete_everything"}\n```';
    expect(extractToolCalls(leaked, known)).toEqual([]);
    const real = 'Done.\n```json\n{"name":"run_command","arguments":{"command":"ls"}}\n```';
    expect(stripToolCallText(real, known)).toBe('Done.');
  });
});

describe('conversational turns', () => {
  it('answers greetings without touching tools', () => {
    for (const message of ['halo', 'Hai!', 'selamat pagi', 'makasih ya', 'apa kabar?', 'siapa kamu?']) {
      expect(isConversationalTurn(message)).toBe(true);
    }
  });

  it('ignores the server-appended directives', () => {
    expect(isConversationalTurn('halo  Do not modify code, only answer to the user\'s request.')).toBe(true);
    expect(
      isConversationalTurn('perbaiki navbar  Do not modify code, only answer to the user\'s request.'),
    ).toBe(false);
  });

  it('never short-circuits real work', () => {
    for (const message of [
      'buatkan landing page',
      'perbaiki bug di navbar',
      'halo, tolong buat halaman login',
      'run the build and fix it',
      'gambar kucing oranye',
    ]) {
      expect(isConversationalTurn(message)).toBe(false);
    }
  });

  it('refuses the third identical command', () => {
    expect(isRepeatedCommand('npm run build', ['npm run build'])).toBe(false);
    expect(isRepeatedCommand('npm run build', ['npm run build', 'npm  run  build'])).toBe(true);
    expect(isRepeatedCommand('npm test', ['npm run build', 'npm run build'])).toBe(false);
  });
});

describe('thinking tags never leak', () => {
  it('normalises every reasoning dialect into one block', () => {
    const dialects = [
      '<thinking>plan A</thinking>jawaban',
      '<thinking>plan A</thinking>jawaban',
      '<thought>plan A</thought>jawaban',
      'Thinking: plan A\n</thinking>jawaban',
      '<reasoning>plan A</reasoning>jawaban',
    ];
    for (const raw of dialects) {
      const out = normalizeThinkingMarkup(raw);
      expect(out).toContain('<thinking>');
      expect(out).not.toMatch(/<\/?(?:think|thought|reasoning)>/i);
      expect(stripThinking(raw)).toBe('jawaban');
    }
  });

  it('strips an orphaned closing tag with no opener', () => {
    expect(stripThinking('thinking...\nmembaca file\n</thinking>\nHalo!')).toBe('Halo!');
  });

  it('keeps the answer when no reasoning is present', () => {
    expect(stripThinking('Halo! Ada yang bisa saya bantu?')).toBe('Halo! Ada yang bisa saya bantu?');
  });
});

describe('billing sentences are upstream failures', () => {
  it('recognises the paid-balance body', () => {
    expect(isBillingLeak('This model uses the paid balance only.')).toBe(true);
    expect(isBillingLeak("If this isn't your Pollinations account, sign in.")).toBe(true);
    expect(isBillingLeak('Berikut kode komponennya.')).toBe(false);
  });

  it('scrubs a leaked sentence out of a partial answer', () => {
    const dirty = 'Ini jawaban.\n\nThis model uses the paid balance only.\n\nSisanya aman.';
    const clean = scrubBilling(dirty);
    expect(clean).not.toMatch(/paid balance/i);
    expect(clean).toContain('Ini jawaban.');
  });
});
