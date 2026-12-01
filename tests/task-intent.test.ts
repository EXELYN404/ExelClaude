import { describe, expect, it } from 'vitest';
import { BRAIN_PRIORITY, detectTaskIntent } from '@/lib/llm/task-intent';

describe('detectTaskIntent', () => {
  it('routes chat mode to the fast brain', () => {
    expect(detectTaskIntent({ mode: 'chat', message: 'halo, apa kabar?' })).toBe('fast-chat');
  });

  it('routes code keywords to the code specialist', () => {
    for (const message of [
      'fix the navbar bug',
      'perbaiki error di halaman login',
      'ubah kode tailwind ini',
      'refactor component Button',
      'the api returns 500, please fix',
    ]) {
      expect(detectTaskIntent({ mode: 'agent', message })).toBe('code-specialist');
    }
  });

  it('treats a failed command or a read_file step as debugging', () => {
    expect(
      detectTaskIntent({ mode: 'agent', message: 'lanjutkan', lastToolFailed: true }),
    ).toBe('code-specialist');
    expect(
      detectTaskIntent({ mode: 'agent', message: 'lanjutkan', recentTools: ['read_file'] }),
    ).toBe('code-specialist');
  });

  it('routes new project work to the architect brain', () => {
    expect(
      detectTaskIntent({ mode: 'agent', message: 'buatkan landing page SaaS modern' }),
    ).toBe('agent-architect');
    expect(detectTaskIntent({ mode: 'agent', message: 'rencanakan struktur aplikasi toko' })).toBe(
      'agent-architect',
    );
  });
});

describe('BRAIN_PRIORITY', () => {
  it('keeps every brain in every profile, only reordering them', () => {
    const profiles = Object.values(BRAIN_PRIORITY);
    const brains = new Set(profiles[0]);
    for (const order of profiles) {
      expect(order).toHaveLength(brains.size);
      expect(new Set(order).size).toBe(brains.size);
      expect([...order].sort()).toEqual([...brains].sort());
    }
    // OpenCode Zen leads when it is configured (its free ids are the branded
    // EXELYN Auto-Free models), and the self-hosted HF Space comes right
    // behind it as the first fallback. Kilo follows: its free router has no
    // daily cap, so it is the upstream that cannot run out mid-turn. An
    // unconfigured provider never enters the chain, so later layers still take
    // over when a key is missing.
    for (const order of profiles) {
      expect(order[0]).toBe('opencode-zen');
      expect(order[1]).toBe('pollinations');
      expect(order[2]).toBe('hf-space');
      expect(order[3]).toBe('kilo');
    }
  });
});
