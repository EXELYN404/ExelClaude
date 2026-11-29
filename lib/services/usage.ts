import 'server-only';

import { prisma } from '@/lib/db/client';

export interface UsageSnapshot {
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
  requests: number;
  quotaTokens: number;
  periodStart: Date;
}

function monthStart(date = new Date()): Date {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), 1));
}

async function getOrCreateUsage(userId: string) {
  const existing = await prisma.userUsage.findUnique({ where: { userId } });
  const currentPeriod = monthStart();

  if (!existing) {
    return prisma.userUsage.create({
      data: { userId, periodStart: currentPeriod },
    });
  }

  if (existing.periodStart < currentPeriod) {
    return prisma.userUsage.update({
      where: { userId },
      data: {
        periodStart: currentPeriod,
        inputTokens: 0,
        outputTokens: 0,
        requests: 0,
      },
    });
  }

  return existing;
}

export async function getUsage(userId: string, quotaTokens: number): Promise<UsageSnapshot> {
  const usage = await getOrCreateUsage(userId);
  return {
    inputTokens: usage.inputTokens,
    outputTokens: usage.outputTokens,
    totalTokens: usage.inputTokens + usage.outputTokens,
    requests: usage.requests,
    quotaTokens,
    periodStart: usage.periodStart,
  };
}

export class QuotaExceededError extends Error {
  readonly status = 402;
  constructor(message = 'Monthly token quota exceeded. Add your own API key in settings to continue.') {
    super(message);
    this.name = 'QuotaExceededError';
  }
}

export async function assertQuota(
  userId: string,
  quotaTokens: number,
  source: 'byok' | 'server',
): Promise<void> {
  if (source === 'byok') return;
  const usage = await getUsage(userId, quotaTokens);
  if (usage.totalTokens >= quotaTokens) {
    throw new QuotaExceededError();
  }
}

export async function recordUsage(
  userId: string,
  inputTokens: number,
  outputTokens: number,
): Promise<void> {
  const currentPeriod = monthStart();
  await prisma.userUsage.upsert({
    where: { userId },
    create: {
      userId,
      periodStart: currentPeriod,
      inputTokens,
      outputTokens,
      requests: 1,
    },
    update: {
      inputTokens: { increment: inputTokens },
      outputTokens: { increment: outputTokens },
      requests: { increment: 1 },
    },
  });
}
