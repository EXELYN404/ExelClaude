import { describe, expect, it } from 'vitest';
import { getModelDisplayName, normalizeModelId } from '@/lib/constants/cliModels';
import { EXELYN_FREE_MODEL_ID, EXELYN_FREE_MODEL_NAME } from '@/lib/constants/exelyn';
import { AUTO_FREE_MODEL_ID } from '@/lib/constants/openrouter';

describe('normalizeModelId for the branded router', () => {
  it('keeps the Auto-Free model instead of falling back to Claude', () => {
    expect(normalizeModelId('openrouter', AUTO_FREE_MODEL_ID)).toBe(EXELYN_FREE_MODEL_ID);
    expect(normalizeModelId('openrouter', EXELYN_FREE_MODEL_ID)).toBe(EXELYN_FREE_MODEL_ID);
    expect(normalizeModelId('openrouter', '  ')).toBe(EXELYN_FREE_MODEL_ID);
  });

  it('passes a catalogue model through untouched', () => {
    expect(normalizeModelId('openrouter', 'meta-llama/llama-3.3-70b-instruct:free')).toBe(
      'meta-llama/llama-3.3-70b-instruct:free',
    );
  });

  it('names the Auto-Free model for the settings drawer', () => {
    expect(getModelDisplayName('openrouter', AUTO_FREE_MODEL_ID)).toBe(EXELYN_FREE_MODEL_NAME);
  });
});
