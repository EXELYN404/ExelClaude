import { afterAll, describe, expect, it } from 'vitest';
import { prisma } from '@/lib/db/client';

/**
 * The usage ledger must never be reachable with the public anon key. Supabase
 * exposes every public table through PostgREST, so RLS (plus revoked grants) is
 * the only thing that stops a browser from reading other accounts' rows.
 */
afterAll(async () => {
  await prisma.$disconnect();
});

async function tableSecurity(table: string) {
  const [row] = await prisma.$queryRawUnsafe<Array<{ rls: boolean; policies: number }>>(
    `select c.relrowsecurity as rls,
            (select count(*)::int from pg_policies p where p.schemaname = 'public' and p.tablename = c.relname) as policies
     from pg_class c
     join pg_namespace n on n.oid = c.relnamespace
     where n.nspname = 'public' and c.relname = $1`,
    table,
  );
  return row;
}

async function grantsFor(table: string, role: string) {
  const rows = await prisma.$queryRawUnsafe<Array<{ privilege_type: string }>>(
    `select privilege_type
     from information_schema.role_table_grants
     where table_schema = 'public' and table_name = $1 and grantee = $2`,
    table,
    role,
  );
  return rows.map((row) => row.privilege_type);
}

describe('usage ledger exposure', () => {
  it('has row level security enabled', async () => {
    const security = await tableSecurity('llm_usage_events');
    expect(security?.rls).toBe(true);
  });

  it('denies anon and authenticated every privilege', async () => {
    for (const role of ['anon', 'authenticated']) {
      expect(await grantsFor('llm_usage_events', role)).toEqual([]);
    }
  });

  it('keeps prisma migration bookkeeping private too', async () => {
    const security = await tableSecurity('_prisma_migrations');
    expect(security?.rls).toBe(true);
    for (const role of ['anon', 'authenticated']) {
      expect(await grantsFor('_prisma_migrations', role)).toEqual([]);
    }
  });

  it('still serves the app through the owner connection', async () => {
    const count = await prisma.llmUsageEvent.count();
    expect(count).toBeGreaterThanOrEqual(0);
  });
});
