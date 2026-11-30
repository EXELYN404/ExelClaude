import 'server-only';

import { prisma } from '@/lib/db/client';
import { FREE_TIER_MODEL_IDS } from '@/lib/llm/providers';
import { getModelPricing } from '@/lib/llm/openrouter';
import { resolvePricing, type ModelPricing } from '@/lib/usage/cost';
import { buildUsageRow, type UsageRowInput } from '@/lib/usage/record';
import { DAY_MS, normalizeRange, type UsageRange } from '@/lib/usage/range';

export { DAY_MS, normalizeRange, type UsageRange };

export interface UsageSnapshot {
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
  requests: number;
  periodStart: Date;
  resetAt: Date;
}

function isExpired(periodStart: Date): boolean {
  return Date.now() - periodStart.getTime() >= DAY_MS;
}

async function getOrCreateUsage(userId: string) {
  const existing = await prisma.userUsage.findUnique({ where: { userId } });
  const now = new Date();

  if (!existing) {
    try {
      return await prisma.userUsage.create({
        data: { userId, periodStart: now },
      });
    } catch {
      const raced = await prisma.userUsage.findUnique({ where: { userId } });
      if (raced) return raced;
      throw new Error('Failed to initialize usage record');
    }
  }

  if (isExpired(existing.periodStart)) {
    return prisma.userUsage.update({
      where: { userId },
      data: {
        periodStart: now,
        inputTokens: 0,
        outputTokens: 0,
        requests: 0,
      },
    });
  }

  return existing;
}

/**
 * Rolling 24h counters for the signed-in user. Informational only: nothing in
 * the request path is blocked on these numbers.
 */
export async function getUsage(userId: string): Promise<UsageSnapshot> {
  const usage = await getOrCreateUsage(userId);
  const totalTokens = usage.inputTokens + usage.outputTokens;
  const resetAt = new Date(usage.periodStart.getTime() + DAY_MS);

  return {
    inputTokens: usage.inputTokens,
    outputTokens: usage.outputTokens,
    totalTokens,
    requests: usage.requests,
    periodStart: usage.periodStart,
    resetAt,
  };
}

export type UsageEventInput = UsageRowInput;

async function addToRollingCounters(userId: string, inputTokens: number, outputTokens: number) {
  // getOrCreateUsage resets an expired window, so the counters below only ever
  // describe the current 24h period.
  await getOrCreateUsage(userId);
  await prisma.userUsage.update({
    where: { userId },
    data: {
      inputTokens: { increment: inputTokens },
      outputTokens: { increment: outputTokens },
      requests: { increment: 1 },
    },
  });
}

/**
 * Persist one request in the usage ledger. The model that actually served the
 * request is stored, not just the one the user asked for, and cost is estimated
 * from that model's advertised rates at write time.
 */
export async function recordUsageEvent(input: UsageEventInput): Promise<void> {
  let catalogPricing: ModelPricing | null = null;
  if (input.actualModel) {
    try {
      catalogPricing = await getModelPricing(input.actualModel);
    } catch {
      catalogPricing = null;
    }
  }
  const pricing = resolvePricing(catalogPricing, input.actualModel, FREE_TIER_MODEL_IDS);

  const row = buildUsageRow(input, pricing);
  await prisma.llmUsageEvent.create({ data: row });
  await addToRollingCounters(row.userId, row.inputTokens, row.outputTokens);
}

export interface UsageSummary {
  range: { from: string; to: string };
  totals: {
    requests: number;
    succeeded: number;
    failed: number;
    inputTokens: number;
    outputTokens: number;
    totalTokens: number;
    estimatedCostUsd: number | null;
    eventsWithoutCost: number;
  };
  byModel: Array<{
    model: string;
    requests: number;
    inputTokens: number;
    outputTokens: number;
    totalTokens: number;
    estimatedCostUsd: number | null;
    eventsWithoutCost: number;
  }>;
  recent: Array<{
    id: string;
    createdAt: string;
    requestedModel: string | null;
    actualModel: string | null;
    inputTokens: number;
    outputTokens: number;
    totalTokens: number;
    costUsd: number | null;
    costSource: string;
    status: string;
  }>;
  coverageStart: string | null;
  generatedAt: string;
}

export interface UsageScopeFilter {
  /** `undefined`/`null` aggregates every account and is reserved for admins. */
  userId?: string | null;
}

/**
 * Aggregate the usage ledger. Callers must pass the scope they are allowed to
 * read; omitting `userId` widens the query to all accounts, so routes resolve
 * that decision through `resolveUsageScope` first.
 */
export async function getUsageSummary(
  range: UsageRange,
  scope: UsageScopeFilter = {},
): Promise<UsageSummary> {
  const where = {
    createdAt: { gte: range.from, lte: range.to },
    ...(scope.userId ? { userId: scope.userId } : {}),
  };

  const [totals, byModelRaw, recent, coverage, costRows, failed] = await Promise.all([
    prisma.llmUsageEvent.aggregate({
      where,
      _count: { _all: true },
      _sum: { inputTokens: true, outputTokens: true, totalTokens: true },
    }),
    prisma.llmUsageEvent.groupBy({
      by: ['actualModel'],
      where,
      _count: { _all: true },
      _sum: { inputTokens: true, outputTokens: true, totalTokens: true },
      orderBy: { _sum: { totalTokens: 'desc' } },
    }),
    prisma.llmUsageEvent.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      take: 25,
      select: {
        id: true,
        createdAt: true,
        requestedModel: true,
        actualModel: true,
        inputTokens: true,
        outputTokens: true,
        totalTokens: true,
        costUsd: true,
        costSource: true,
        status: true,
      },
    }),
    prisma.llmUsageEvent.findFirst({
      where: scope.userId ? { userId: scope.userId } : {},
      orderBy: { createdAt: 'asc' },
      select: { createdAt: true },
    }),
    prisma.llmUsageEvent.findMany({ where, select: { costUsd: true, actualModel: true } }),
    prisma.llmUsageEvent.count({ where: { ...where, status: 'failed' } }),
  ]);

  const missingCost = costRows.filter((row) => row.costUsd === null).length;
  const pricedTotal = costRows.reduce((sum, row) => sum + (row.costUsd === null ? 0 : Number(row.costUsd)), 0);

  const modelCosts = new Map<string, { total: number; missing: number }>();
  for (const row of costRows) {
    const key = row.actualModel ?? 'unknown';
    const bucket = modelCosts.get(key) ?? { total: 0, missing: 0 };
    if (row.costUsd === null) bucket.missing += 1;
    else bucket.total += Number(row.costUsd);
    modelCosts.set(key, bucket);
  }

  return {
    range: { from: range.from.toISOString(), to: range.to.toISOString() },
    totals: {
      requests: totals._count._all,
      succeeded: totals._count._all - failed,
      failed,
      inputTokens: totals._sum.inputTokens ?? 0,
      outputTokens: totals._sum.outputTokens ?? 0,
      totalTokens: totals._sum.totalTokens ?? 0,
      // All-unknown stays null so the UI never prints a fake $0.
      estimatedCostUsd: costRows.length > 0 && missingCost === costRows.length ? null : pricedTotal,
      eventsWithoutCost: missingCost,
    },
    byModel: byModelRaw.map((row) => {
      const key = row.actualModel ?? 'unknown';
      const costs = modelCosts.get(key) ?? { total: 0, missing: 0 };
      const requests = row._count._all;
      return {
        model: key,
        requests,
        inputTokens: row._sum.inputTokens ?? 0,
        outputTokens: row._sum.outputTokens ?? 0,
        totalTokens: row._sum.totalTokens ?? 0,
        estimatedCostUsd: costs.missing === requests ? null : costs.total,
        eventsWithoutCost: costs.missing,
      };
    }),
    recent: recent.map((row) => ({
      id: row.id,
      createdAt: row.createdAt.toISOString(),
      requestedModel: row.requestedModel,
      actualModel: row.actualModel,
      inputTokens: row.inputTokens,
      outputTokens: row.outputTokens,
      totalTokens: row.totalTokens,
      costUsd: row.costUsd === null ? null : Number(row.costUsd),
      costSource: row.costSource,
      status: row.status,
    })),
    coverageStart: coverage?.createdAt.toISOString() ?? null,
    generatedAt: new Date().toISOString(),
  };
}
