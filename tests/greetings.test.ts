import { describe, expect, it } from 'vitest';
import { dayPartFor, greetingPool, type GreetingState } from '@/lib/i18n/greetings';

const at = (iso: string) => new Date(iso);

describe('dayPartFor', () => {
  it('maps weekday hours to day parts', () => {
    expect(dayPartFor(at('2026-03-02T07:00:00'))).toBe('morning');
    expect(dayPartFor(at('2026-03-02T12:00:00'))).toBe('midday');
    expect(dayPartFor(at('2026-03-02T15:00:00'))).toBe('afternoon');
    expect(dayPartFor(at('2026-03-02T20:00:00'))).toBe('evening');
    expect(dayPartFor(at('2026-03-02T02:00:00'))).toBe('lateNight');
  });

  it('puts weekends first so Saturday never reads as a workday morning', () => {
    expect(dayPartFor(at('2026-03-07T09:00:00'))).toBe('weekend');
    expect(dayPartFor(at('2026-03-08T21:00:00'))).toBe('weekend');
  });
});

describe('greetingPool', () => {
  const states: GreetingState[] = ['guest', 'new', 'returning', 'repo'];
  const parts = ['morning', 'midday', 'afternoon', 'evening', 'lateNight', 'weekend'] as const;

  it('offers at least thirty distinct lines per language', () => {
    for (const locale of ['en', 'id'] as const) {
      const lines = new Set<string>();
      for (const state of states) {
        for (const part of parts) {
          for (const line of greetingPool({ locale, state, part, name: 'Rizky', repo: 'exelyn-ai' })) {
            lines.add(line);
          }
        }
      }
      expect(lines.size).toBeGreaterThanOrEqual(30);
    }
  });

  it('fills the name and repo placeholders', () => {
    const lines = greetingPool({ locale: 'en', state: 'repo', part: 'morning', name: 'Rizky', repo: 'exelyn-ai' });
    expect(lines.length).toBeGreaterThan(0);
    expect(lines.every((line) => !line.includes('{name}') && !line.includes('{repo}'))).toBe(true);
    expect(lines.some((line) => line.includes('Rizky'))).toBe(true);
  });

  it('never leaves a raw placeholder or empty line', () => {
    for (const locale of ['en', 'id'] as const) {
      for (const state of states) {
        const lines = greetingPool({ locale, state, part: 'evening', name: 'Ayu', repo: null });
        expect(lines.length).toBeGreaterThan(0);
        expect(lines.every((line) => line.trim().length > 0 && !line.includes('{'))).toBe(true);
      }
    }
  });
});
