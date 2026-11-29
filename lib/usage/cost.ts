/**
 * Cost estimation for usage reporting. Pure so it can be unit tested without a
 * database or provider access.
 */

export interface ModelPricing {
  /** USD per prompt token, as advertised by the provider. */
  prompt: number | null;
  /** USD per completion token, as advertised by the provider. */
  completion: number | null;
}

export type CostSource = 'verified-free' | 'provider-pricing' | 'unknown';

export interface CostEstimate {
  costUsd: number | null;
  source: CostSource;
}

function toNumber(value: unknown): number | null {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Number.parseFloat(value);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

export function parsePricing(pricing: Record<string, unknown> | undefined | null): ModelPricing | null {
  if (!pricing) return null;
  const prompt = toNumber(pricing.prompt);
  const completion = toNumber(pricing.completion);
  if (prompt === null && completion === null) return null;
  return { prompt, completion };
}

/**
 * Estimate the USD cost of one request.
 *
 * - A model advertised at exactly zero for both directions is reported as a
 *   verified free model, so the dashboard can show a real $0.
 * - Anything else is priced per token. Missing rates stay `null`; callers must
 *   render "unknown" rather than inventing a zero.
 */
export function estimateCost(
  pricing: ModelPricing | null | undefined,
  inputTokens: number,
  outputTokens: number,
): CostEstimate {
  if (!pricing) return { costUsd: null, source: 'unknown' };

  const { prompt, completion } = pricing;
  if (prompt === 0 && completion === 0) return { costUsd: 0, source: 'verified-free' };
  if (prompt === null || completion === null) return { costUsd: null, source: 'unknown' };

  const cost = Math.max(0, inputTokens) * prompt + Math.max(0, outputTokens) * completion;
  return { costUsd: cost, source: 'provider-pricing' };
}

export function formatUsd(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return 'Unknown';
  if (value === 0) return '$0.00';
  if (value < 0.01) return `$${value.toFixed(4)}`;
  if (value < 1) return `$${value.toFixed(3)}`;
  return `$${value.toFixed(2)}`;
}
