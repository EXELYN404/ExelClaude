import { describe, expect, it } from 'vitest';
import { modelLabel } from '@/lib/usage/labels';

describe('modelLabel', () => {
  it('names the branded router instead of its internal ids', () => {
    expect(modelLabel('exelyn-auto-free')).toBe('EXELYN Auto-Free');
    expect(modelLabel('openrouter/auto-free')).toBe('EXELYN Auto-Free');
  });

  it('names the upstream free routers', () => {
    expect(modelLabel('kilo-auto/free')).toBe('Kilo Auto-Free');
  });

  it('falls back to the model name for anything else', () => {
    expect(modelLabel('meta-llama/llama-3.3-70b-instruct:free')).toBe('llama-3.3-70b-instruct');
    expect(modelLabel(null)).toBe('Unknown model');
  });
});
