import { describe, expect, it } from 'vitest';
import { estimateCost, formatUsd, parsePricing, resolvePricing } from '@/lib/usage/cost';

describe('estimateCost', () => {
  it('reports a verified free model as exactly zero', () => {
    expect(estimateCost({ prompt: 0, completion: 0 }, 12_000, 3_000)).toEqual({
      costUsd: 0,
      source: 'verified-free',
    });
  });

  it('prices paid models from provider rates per token', () => {
    const estimate = estimateCost({ prompt: 0.000001, completion: 0.000002 }, 1_000, 500);
    expect(estimate.source).toBe('provider-pricing');
    expect(estimate.costUsd).toBeCloseTo(0.002, 8);
  });

  it('returns unknown instead of zero when pricing is missing', () => {
    expect(estimateCost(null, 1_000, 500)).toEqual({ costUsd: null, source: 'unknown' });
    expect(estimateCost({ prompt: null, completion: 0 }, 1_000, 500)).toEqual({
      costUsd: null,
      source: 'unknown',
    });
  });

  it('does not treat a partially free model as free', () => {
    const estimate = estimateCost({ prompt: 0, completion: 0.000002 }, 1_000, 500);
    expect(estimate.costUsd).toBeCloseTo(0.001, 8);
    expect(estimate.source).toBe('provider-pricing');
  });
});

describe('parsePricing', () => {
  it('reads string rates from the OpenRouter catalog', () => {
    expect(parsePricing({ prompt: '0', completion: '0.0000005' })).toEqual({
      prompt: 0,
      completion: 0.0000005,
    });
  });

  it('returns null when no usable rate is present', () => {
    expect(parsePricing(undefined)).toBeNull();
    expect(parsePricing({})).toBeNull();
    expect(parsePricing({ prompt: 'n/a' })).toBeNull();
  });
});

describe('formatUsd', () => {
  it('never renders an unknown cost as zero', () => {
    expect(formatUsd(null)).toBe('Unknown');
    expect(formatUsd(undefined)).toBe('Unknown');
    expect(formatUsd(0)).toBe('$0.00');
    expect(formatUsd(0.0004)).toBe('$0.0004');
    expect(formatUsd(0.25)).toBe('$0.250');
    expect(formatUsd(3.5)).toBe('$3.50');
  });
});

describe('resolvePricing', () => {
  const freeTier = new Set(['kilo-auto/free']);

  it('prefers the catalog rate when the model is listed there', () => {
    const catalog = { prompt: 0.000001, completion: 0.000002 };
    expect(resolvePricing(catalog, 'kilo-auto/free', freeTier)).toBe(catalog);
  });

  it('prices an unlisted free-tier model at zero', () => {
    expect(resolvePricing(null, 'kilo-auto/free', freeTier)).toEqual({ prompt: 0, completion: 0 });
  });

  it('stays unknown for a model outside the free tier', () => {
    expect(resolvePricing(null, 'some/paid-model', freeTier)).toBeNull();
    expect(resolvePricing(null, null, freeTier)).toBeNull();
  });
});
