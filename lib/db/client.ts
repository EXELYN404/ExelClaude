import { PrismaClient } from '@prisma/client';

// Prisma Client singleton. Construction is lazy so `next build` does not
// require DATABASE_URL at module-evaluation time.
const globalForPrisma = globalThis as unknown as { prisma?: PrismaClient };

function createClient(): PrismaClient {
  // Supavisor's transaction pooler (port 6543) costs ~1s per statement, while
  // session mode (port 5432, the same credentials in DIRECT_URL) answers in one
  // round trip. Every turn pays this before the model is even called.
  // .env files may keep the surrounding quotes, which Prisma rejects.
  const directUrl = process.env.DIRECT_URL?.trim().replace(/^["']|["']$/g, '');
  return new PrismaClient({
    ...(directUrl ? { datasources: { db: { url: directUrl } } } : {}),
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
