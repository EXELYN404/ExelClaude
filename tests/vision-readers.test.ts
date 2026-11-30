import { describe, expect, it } from 'vitest';
import { PROVIDERS } from '@/lib/llm/providers';

const visionReaders = PROVIDERS.flatMap((provider) =>
  provider.models
    .filter((model) => model.visionOnly)
    .map((model) => ({ provider: provider.key, model })),
);

describe('vision readers', () => {
  it('registers at least one dedicated image reader', () => {
    expect(visionReaders.length).toBeGreaterThan(0);
  });

  it('never lets a reader answer a turn', () => {
    for (const { model } of visionReaders) {
      expect(model.supportsVision).toBe(true);
      expect(model.supportsTools).toBe(false);
    }
  });

  it('keeps the answering chain free of readers', () => {
    for (const provider of PROVIDERS) {
      const answering = provider.models.filter((model) => !model.visionOnly);
      expect(answering.length).toBeGreaterThan(0);
    }
  });
});
