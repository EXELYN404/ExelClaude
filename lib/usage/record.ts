/**
 * Builds the usage-ledger row for one request. Pure: pricing is passed in so
 * tests can cover the mapping without touching the provider or the database.
 */

import { estimateCost, type CostSource, type ModelPricing } from '@/lib/usage/cost';

export interface UsageRowInput {
  userId: string;
  projectId?: string | null;
  requestId?: string | null;
  provider?: string;
  requestedModel?: string | null;
  actualModel?: string | null;
  inputTokens: number;
  outputTokens: number;
  status: 'succeeded' | 'failed';
  errorCode?: string | null;
  durationMs?: number | null;
}

export interface UsageRow {
  userId: string;
  projectId: string | null;
  requestId: string | null;
  provider: string;
  requestedModel: string | null;
  actualModel: string | null;
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
  costUsd: number | null;
  costSource: CostSource;
  status: string;
  errorCode: string | null;
  durationMs: number | null;
}

export function buildUsageRow(input: UsageRowInput, pricing: ModelPricing | null): UsageRow {
  const inputTokens = Math.max(0, Math.round(input.inputTokens || 0));
  const outputTokens = Math.max(0, Math.round(input.outputTokens || 0));
  const estimate = estimateCost(pricing, inputTokens, outputTokens);

  return {
    userId: input.userId,
    projectId: input.projectId ?? null,
    requestId: input.requestId ?? null,
    provider: input.provider ?? 'openrouter',
    requestedModel: input.requestedModel ?? null,
    // The model that actually served the request, never the requested one.
    actualModel: input.actualModel ?? null,
    inputTokens,
    outputTokens,
    totalTokens: inputTokens + outputTokens,
    costUsd: estimate.costUsd,
    costSource: estimate.source,
    status: input.status,
    errorCode: input.errorCode ? input.errorCode.slice(0, 120) : null,
    durationMs: input.durationMs ?? null,
  };
}
