import { randomUUID } from 'node:crypto';
import { prisma } from '@/lib/db/client';

export interface TestAccount {
  id: string;
  email: string;
}

/**
 * `app_users.id` references `auth.users(id)`, so test accounts are created
 * through the auth table (its trigger mirrors the profile row).
 */
export async function createTestAccount(label: string): Promise<TestAccount> {
  const id = randomUUID();
  const email = `usage-test-${label}-${id.slice(0, 8)}@example.test`;

  await prisma.$executeRawUnsafe(`insert into auth.users (id, email) values ($1::uuid, $2)`, id, email);
  // The auth trigger usually mirrors the profile row; upsert covers both setups.
  await prisma.user.upsert({ where: { id }, create: { id, email }, update: {} });

  return { id, email };
}

export async function deleteTestAccounts(accounts: Array<TestAccount | undefined>): Promise<void> {
  const ids = accounts.filter((account): account is TestAccount => Boolean(account)).map((account) => account.id);
  if (ids.length === 0) return;

  await prisma.llmUsageEvent.deleteMany({ where: { userId: { in: ids } } });
  await prisma.userUsage.deleteMany({ where: { userId: { in: ids } } });
  await prisma.user.deleteMany({ where: { id: { in: ids } } });
  await prisma.$executeRawUnsafe(`delete from auth.users where id = any($1::uuid[])`, ids);
}

export interface SeedEventInput {
  userId: string;
  model: string;
  inputTokens: number;
  outputTokens: number;
  status?: 'succeeded' | 'failed';
}

export async function seedUsageEvent({
  userId,
  model,
  inputTokens,
  outputTokens,
  status = 'succeeded',
}: SeedEventInput): Promise<void> {
  await prisma.llmUsageEvent.create({
    data: {
      userId,
      requestedModel: 'openrouter/auto-free',
      actualModel: model,
      inputTokens,
      outputTokens,
      totalTokens: inputTokens + outputTokens,
      costUsd: 0,
      costSource: 'verified-free',
      status,
    },
  });
}
