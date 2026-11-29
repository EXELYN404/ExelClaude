import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { prisma } from '@/lib/db/client';
import { getUsageSummary } from '@/lib/services/usage';
import { normalizeRange } from '@/lib/usage/range';
import {
  createTestAccount,
  deleteTestAccounts,
  seedUsageEvent,
  type TestAccount,
} from './support/accounts';

/**
 * Runs against the configured database: two real accounts, two real ledgers.
 * This is the check that the query layer itself cannot leak rows across users.
 */
const now = new Date();
const range = normalizeRange(new Date(now.getTime() - 60 * 60 * 1000), new Date(now.getTime() + 60 * 60 * 1000));

let accountA: TestAccount;
let accountB: TestAccount;
let userA: string;
let userB: string;

beforeAll(async () => {
  accountA = await createTestAccount('a');
  accountB = await createTestAccount('b');
  userA = accountA.id;
  userB = accountB.id;

  await seedUsageEvent({ userId: userA, model: 'vendor/model-a:free', inputTokens: 1000, outputTokens: 500 });
  await seedUsageEvent({
    userId: userA,
    model: 'vendor/model-a:free',
    inputTokens: 200,
    outputTokens: 100,
    status: 'failed',
  });
  await seedUsageEvent({ userId: userB, model: 'vendor/model-b:free', inputTokens: 7000, outputTokens: 3000 });
});

afterAll(async () => {
  await deleteTestAccounts([accountA, accountB]);
  await prisma.$disconnect();
});

describe('usage isolation between accounts', () => {
  it('returns only account A rows when scoped to A', async () => {
    const summary = await getUsageSummary(range, { userId: userA });

    expect(summary.totals.requests).toBe(2);
    expect(summary.totals.inputTokens).toBe(1200);
    expect(summary.totals.outputTokens).toBe(600);
    expect(summary.totals.totalTokens).toBe(1800);
    expect(summary.totals.failed).toBe(1);
    expect(summary.byModel.map((row) => row.model)).toEqual(['vendor/model-a:free']);
    expect(summary.recent).toHaveLength(2);
  });

  it('returns only account B rows when scoped to B', async () => {
    const summary = await getUsageSummary(range, { userId: userB });

    expect(summary.totals.requests).toBe(1);
    expect(summary.totals.totalTokens).toBe(10000);
    expect(summary.totals.failed).toBe(0);
    expect(summary.byModel.map((row) => row.model)).toEqual(['vendor/model-b:free']);
    expect(summary.recent.every((row) => row.actualModel === 'vendor/model-b:free')).toBe(true);
  });

  it('keeps A out of B and B out of A', async () => {
    const a = await getUsageSummary(range, { userId: userA });
    const b = await getUsageSummary(range, { userId: userB });

    expect(a.byModel.some((row) => row.model === 'vendor/model-b:free')).toBe(false);
    expect(b.byModel.some((row) => row.model === 'vendor/model-a:free')).toBe(false);
    expect(a.totals.totalTokens + b.totals.totalTokens).toBe(11800);
  });

  it('still aggregates every account when no scope is given (admin path)', async () => {
    const all = await getUsageSummary(range);
    expect(all.totals.totalTokens).toBeGreaterThanOrEqual(11800);
  });
});
