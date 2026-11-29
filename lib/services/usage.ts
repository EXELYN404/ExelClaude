import 'server-only';

import { prisma } from '@/lib/db/client';
import { DAILY_TOKEN_LIMIT } from '@/lib/llm/openrouter';

export const DAY_MS = 24 * 60 * 60 * 1000;

export interface UsageSnapshot {
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
  remainingTokens: number;
  limitTokens: number;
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

export async function getUsage(userId: string): Promise<UsageSnapshot> {
  const usage = await getOrCreateUsage(userId);
  const totalTokens = usage.inputTokens + usage.outputTokens;
  const resetAt = new Date(usage.periodStart.getTime() + DAY_MS);

  return {
    inputTokens: usage.inputTokens,
    outputTokens: usage.outputTokens,
    totalTokens,
    remainingTokens: Math.max(0, DAILY_TOKEN_LIMIT - totalTokens),
    limitTokens: DAILY_TOKEN_LIMIT,
    requests: usage.requests,
    periodStart: usage.periodStart,
    resetAt,
  };
}

export class QuotaExceededError extends Error {
  readonly status = 429;
  constructor(message = 'Daily token limit reached.') {
    super(message);
    this.name = 'QuotaExceededError';
  }
}

export async function assertQuota(userId: string, source: 'byok' | 'server'): Promise<void> {
  // Users on their own OpenRouter key spend their own account quota.
  if (source === 'byok') return;

  const usage = await getUsage(userId);
  if (usage.totalTokens >= usage.limitTokens) {
    const reset = usage.resetAt.toLocaleString();
    throw new QuotaExceededError(
      `You have used all ${DAILY_TOKEN_LIMIT.toLocaleString()} free tokens for today. ` +
        `Your quota resets at ${reset}. Add your own OpenRouter API key in Settings to keep going now.`,
    );
  }
}

export async function recordUsage(
  userId: string,
  inputTokens: number,
  outputTokens: number,
): Promise<void> {
  await getOrCreateUsage(userId);
  await prisma.userUsage.update({
    where: { userId },
    data: {
      inputTokens: { increment: Math.max(0, Math.round(inputTokens)) },
      outputTokens: { increment: Math.max(0, Math.round(outputTokens)) },
      requests: { increment: 1 },
    },
  });
}
