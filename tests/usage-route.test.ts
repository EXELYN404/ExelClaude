import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { prisma } from '@/lib/db/client';
import {
  createTestAccount,
  deleteTestAccounts,
  seedUsageEvent,
  type TestAccount,
} from './support/accounts';

/**
 * Exercises the HTTP handlers themselves. Only the session boundary is mocked
 * (`requireUser`); the scope decision, the query and the JSON payload are real,
 * so this catches a handler that trusts a client-supplied userId.
 */
const session = { user: { id: '', email: '' } };

vi.mock('@/lib/auth/guards', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/auth/guards')>();
  return { ...actual, requireUser: async () => ({ user: session.user }) };
});

const { GET: selfSummary } = await import('@/app/api/usage/summary/route');
const { GET: adminSummary } = await import('@/app/api/usage/admin/summary/route');

let accountA: TestAccount;
let accountB: TestAccount;

async function call(handler: (request: Request) => Promise<Response>, url: string) {
  const response = await handler(new Request(url));
  const body = await response.json();
  return { status: response.status, body };
}

beforeEach(() => {
  session.user = { id: accountA.id, email: accountA.email };
});

beforeAll(async () => {
  accountA = await createTestAccount('route-a');
  accountB = await createTestAccount('route-b');

  await seedUsageEvent({ userId: accountA.id, model: 'vendor/model-a:free', inputTokens: 1000, outputTokens: 500 });
  await seedUsageEvent({ userId: accountB.id, model: 'vendor/model-b:free', inputTokens: 7000, outputTokens: 3000 });

  session.user = { id: accountA.id, email: accountA.email };
});

afterAll(async () => {
  await deleteTestAccounts([accountA, accountB]);
  await prisma.$disconnect();
  vi.unstubAllEnvs();
});

describe('GET /api/usage/summary', () => {
  it('returns the caller totals', async () => {
    const { status, body } = await call(selfSummary, 'http://localhost/api/usage/summary?range=7d');
    expect(status).toBe(200);
    expect(body.totals.totalTokens).toBe(1500);
    expect(body.scope).toEqual({ userId: accountA.id, crossTenant: false });
  });

  it('ignores userId, allUsers and range-overriding attempts to read another account', async () => {
    const attempts = [
      `http://localhost/api/usage/summary?range=7d&userId=${accountB.id}`,
      `http://localhost/api/usage/summary?range=7d&allUsers=1`,
      `http://localhost/api/usage/summary?range=7d&userId=${accountB.id}&allUsers=1`,
    ];

    for (const url of attempts) {
      const { status, body } = await call(selfSummary, url);
      expect(status).toBe(200);
      expect(body.totals.totalTokens).toBe(1500);
      expect(body.byModel.map((row: { model: string }) => row.model)).toEqual(['vendor/model-a:free']);
      expect(body.scope.userId).toBe(accountA.id);
    }
  });

  it('serves the other account its own rows after switching sessions', async () => {
    session.user = { id: accountB.id, email: accountB.email };
    const { body } = await call(selfSummary, `http://localhost/api/usage/summary?range=7d&userId=${accountA.id}`);
    expect(body.totals.totalTokens).toBe(10000);
    expect(body.byModel.map((row: { model: string }) => row.model)).toEqual(['vendor/model-b:free']);
    expect(body.scope.userId).toBe(accountB.id);
  });
});

describe('GET /api/usage/admin/summary', () => {
  it('rejects a non-administrator even when they ask for their own data', async () => {
    vi.stubEnv('ADMIN_EMAILS', '');
    vi.stubEnv('ADMIN_USER_IDS', '');
    const { status } = await call(adminSummary, 'http://localhost/api/usage/admin/summary?allUsers=1');
    expect(status).toBe(403);
  });

  it('lets a configured administrator read another account', async () => {
    vi.stubEnv('ADMIN_EMAILS', accountA.email);
    const { status, body } = await call(
      adminSummary,
      `http://localhost/api/usage/admin/summary?range=7d&userId=${accountB.id}`,
    );
    expect(status).toBe(200);
    expect(body.totals.totalTokens).toBe(10000);
    expect(body.scope).toEqual({ userId: accountB.id, crossTenant: true });
    vi.unstubAllEnvs();
  });

  it('lets a configured administrator aggregate every account', async () => {
    vi.stubEnv('ADMIN_EMAILS', accountA.email);
    const { body } = await call(adminSummary, 'http://localhost/api/usage/admin/summary?range=7d&allUsers=1');
    expect(body.totals.totalTokens).toBeGreaterThanOrEqual(11_500);
    expect(body.scope).toEqual({ userId: null, crossTenant: true });
    vi.unstubAllEnvs();
  });
});
