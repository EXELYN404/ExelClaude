import 'server-only';

import type { User } from '@supabase/supabase-js';
import { prisma } from '@/lib/db/client';
import { createSupabaseServerClient } from '@/lib/supabase/server';

export class UnauthorizedError extends Error {
  readonly status = 401;
  constructor(message = 'Unauthorized') {
    super(message);
    this.name = 'UnauthorizedError';
  }
}

export class ForbiddenError extends Error {
  readonly status = 403;
  constructor(message = 'Forbidden') {
    super(message);
    this.name = 'ForbiddenError';
  }
}

export class NotFoundError extends Error {
  readonly status = 404;
  constructor(message = 'Not found') {
    super(message);
    this.name = 'NotFoundError';
  }
}

export function isHttpError(error: unknown): error is Error & { status: number } {
  return error instanceof Error && typeof (error as { status?: unknown }).status === 'number';
}

async function ensureUserRecord(user: User) {
  const metadata = (user.user_metadata ?? {}) as Record<string, unknown>;
  const githubLogin =
    (typeof metadata.user_name === 'string' && metadata.user_name) ||
    (typeof metadata.preferred_username === 'string' && metadata.preferred_username) ||
    null;
  const displayName =
    (typeof metadata.full_name === 'string' && metadata.full_name) ||
    (typeof metadata.name === 'string' && metadata.name) ||
    null;
  const avatarUrl =
    (typeof metadata.avatar_url === 'string' && metadata.avatar_url) || null;

  // A write on every request cost 2.5s per turn on the pooled database; the
  // profile only needs creating once.
  const existing = await prisma.user.findUnique({ where: { id: user.id } });
  if (existing) return existing;

  return prisma.user.upsert({
    where: { id: user.id },
    create: {
      id: user.id,
      email: user.email ?? null,
      githubLogin,
      displayName,
      avatarUrl,
    },
    update: {
      email: user.email ?? undefined,
      ...(githubLogin ? { githubLogin } : {}),
      ...(displayName ? { displayName } : {}),
      ...(avatarUrl ? { avatarUrl } : {}),
    },
  });
}

export async function getAuthUser(): Promise<User | null> {
  const startedAt = Date.now();
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.auth.getUser();
  console.log(`[Timing] auth ${Date.now() - startedAt}ms`);
  if (error) return null;
  return data.user ?? null;
}

export async function requireUser() {
  const user = await getAuthUser();
  if (!user) throw new UnauthorizedError();
  const profile = await ensureUserRecord(user);
  return { user, profile };
}

export async function requireProjectAccess(projectId: string) {
  const user = await getAuthUser();
  if (!user) throw new UnauthorizedError();
  // The profile upsert and the project lookup do not depend on each other.
  const startedAt = Date.now();
  const [profile, project] = await Promise.all([
    ensureUserRecord(user).then((value) => {
      console.log(`[Timing] profile ${Date.now() - startedAt}ms`);
      return value;
    }),
    prisma.project.findFirst({ where: { id: projectId, userId: user.id } }).then((value) => {
      console.log(`[Timing] project ${Date.now() - startedAt}ms`);
      return value;
    }),
  ]);
  if (!project) throw new NotFoundError('Project not found');
  return { user, profile, project };
}
