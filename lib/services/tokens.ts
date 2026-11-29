import 'server-only';

import { prisma } from '@/lib/db/client';
import { decrypt, encrypt } from '@/lib/crypto';

const SUPPORTED_PROVIDERS = ['github', 'supabase', 'vercel'] as const;
export type ServiceProvider = (typeof SUPPORTED_PROVIDERS)[number];

export interface ServiceTokenRecord {
  id: string;
  provider: ServiceProvider;
  name: string;
  token: string; // masked preview only
  created_at: string;
  last_used: string | null;
}

function assertProvider(provider: string): asserts provider is ServiceProvider {
  if (!SUPPORTED_PROVIDERS.includes(provider as ServiceProvider)) {
    throw new Error('Invalid provider');
  }
}

function maskToken(token: string): string {
  if (token.length <= 8) return '••••••••';
  return `${token.slice(0, 4)}••••${token.slice(-4)}`;
}

function toResponse(model: {
  id: string;
  provider: string;
  name: string;
  token: string;
  createdAt: Date;
  lastUsed: Date | null;
}): ServiceTokenRecord {
  let preview = '••••••••';
  try {
    preview = maskToken(decrypt(model.token));
  } catch {
    preview = '••••••••';
  }

  return {
    id: model.id,
    provider: model.provider as ServiceProvider,
    name: model.name,
    token: preview,
    created_at: model.createdAt.toISOString(),
    last_used: model.lastUsed ? model.lastUsed.toISOString() : null,
  };
}

export async function createServiceToken(
  userId: string,
  provider: string,
  token: string,
  name: string,
): Promise<ServiceTokenRecord> {
  assertProvider(provider);

  const trimmed = token.trim();
  if (!trimmed) throw new Error('Token cannot be empty');

  const stored = await prisma.serviceToken.upsert({
    where: { userId_provider: { userId, provider } },
    create: {
      userId,
      provider,
      name: name.trim() || `${provider.charAt(0).toUpperCase()}${provider.slice(1)} Token`,
      token: encrypt(trimmed),
    },
    update: {
      name: name.trim() || `${provider.charAt(0).toUpperCase()}${provider.slice(1)} Token`,
      token: encrypt(trimmed),
    },
  });

  return toResponse(stored);
}

export async function getServiceToken(userId: string, provider: string): Promise<ServiceTokenRecord | null> {
  assertProvider(provider);

  const record = await prisma.serviceToken.findUnique({
    where: { userId_provider: { userId, provider } },
  });

  return record ? toResponse(record) : null;
}

export async function deleteServiceToken(userId: string, tokenId: string): Promise<boolean> {
  const result = await prisma.serviceToken.deleteMany({
    where: { id: tokenId, userId },
  });
  return result.count > 0;
}

export async function getPlainServiceToken(userId: string, provider: string): Promise<string | null> {
  assertProvider(provider);

  const record = await prisma.serviceToken.findUnique({
    where: { userId_provider: { userId, provider } },
  });

  if (!record) return null;
  return decrypt(record.token);
}

export async function touchServiceToken(userId: string, provider: string): Promise<void> {
  assertProvider(provider);

  await prisma.serviceToken.updateMany({
    where: { userId, provider },
    data: { lastUsed: new Date() },
  });
}
