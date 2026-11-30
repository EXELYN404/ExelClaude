import { PrismaClient } from '@prisma/client';

// Prisma Client singleton. Construction is lazy so `next build` does not
// require DATABASE_URL at module-evaluation time.
const globalForPrisma = globalThis as unknown as { prisma?: PrismaClient };

function createClient(): PrismaClient {
  const host = (() => {
    try {
      return new URL((process.env.DATABASE_URL ?? '').replace(/^["']|["']$/g, '')).hostname;
    } catch {
      return 'unset';
    }
  })();
  console.log(`[DB] host=${host} fn-region=${process.env.VERCEL_REGION ?? 'local'}`);
  // .env files may keep the surrounding quotes, which Prisma rejects.
  const url = process.env.DATABASE_URL?.trim().replace(/^["']|["']$/g, '');
  return new PrismaClient({
    ...(url ? { datasources: { db: { url } } } : {}),
    log: process.env.NODE_ENV === 'development' ? ['error', 'warn'] : ['error'],
  });
}

function getClient(): PrismaClient {
  if (!globalForPrisma.prisma) {
    globalForPrisma.prisma = createClient();
  }
  return globalForPrisma.prisma;
}

export const prisma: PrismaClient = new Proxy({} as PrismaClient, {
  get(_target, property) {
    const client = getClient();
    const value = Reflect.get(client as object, property);
    return typeof value === 'function' ? value.bind(client) : value;
  },
});
