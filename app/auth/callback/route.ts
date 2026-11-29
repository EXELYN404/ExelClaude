import { NextResponse } from 'next/server';
import type { User } from '@supabase/supabase-js';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import { saveGithubCredential } from '@/lib/auth/provider-token';
import { prisma } from '@/lib/db/client';

function safeNextPath(value: string | null): string {
  if (!value || !value.startsWith('/') || value.startsWith('//')) return '/app';
  if (value === '/' || value === '/login' || value === '/register') return '/app';
  return value;
}

function redirectWithError(origin: string, message: string) {
  const url = new URL('/login', origin);
  url.searchParams.set('error', message);
  return NextResponse.redirect(url);
}

async function fetchGithubProfile(token: string) {
  try {
    const response = await fetch('https://api.github.com/user', {
      headers: {
        Accept: 'application/vnd.github+json',
        Authorization: `Bearer ${token}`,
        'User-Agent': 'EXELYN AI',
      },
    });
    if (!response.ok) return null;
    return (await response.json()) as {
      id?: number;
      login?: string;
      name?: string | null;
      avatar_url?: string | null;
    };
  } catch {
    return null;
  }
}

async function upsertUser(
  user: User,
  profile: { id?: number; login?: string; name?: string | null; avatar_url?: string | null } | null,
) {
  const metadata = (user.user_metadata ?? {}) as Record<string, unknown>;
  const login =
    profile?.login ||
    (typeof metadata.user_name === 'string' ? metadata.user_name : null) ||
    (typeof metadata.preferred_username === 'string' ? metadata.preferred_username : null);
  const displayName =
    profile?.name ||
    (typeof metadata.full_name === 'string' ? metadata.full_name : null) ||
    (typeof metadata.name === 'string' ? metadata.name : null);
  const avatarUrl =
    profile?.avatar_url || (typeof metadata.avatar_url === 'string' ? metadata.avatar_url : null);

  await prisma.user.upsert({
    where: { id: user.id },
    create: {
      id: user.id,
      email: user.email ?? null,
      githubLogin: login ?? null,
      displayName: displayName ?? null,
      avatarUrl: avatarUrl ?? null,
    },
    update: {
      email: user.email ?? undefined,
      ...(login ? { githubLogin: login } : {}),
      ...(displayName ? { displayName } : {}),
      ...(avatarUrl ? { avatarUrl } : {}),
    },
  });

  return { login: login ?? null, githubUserId: profile?.id ? String(profile.id) : null };
}

export async function GET(request: Request) {
  const requestUrl = new URL(request.url);
  const code = requestUrl.searchParams.get('code');
  const next = safeNextPath(requestUrl.searchParams.get('next'));

  if (requestUrl.searchParams.get('error')) {
    return redirectWithError(
      requestUrl.origin,
      requestUrl.searchParams.get('error_description') || 'GitHub sign-in was cancelled.',
    );
  }

  if (!code) {
    return redirectWithError(requestUrl.origin, 'Missing OAuth code.');
  }

  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.auth.exchangeCodeForSession(code);

  if (error || !data.session?.user) {
    console.error('[auth/callback] exchangeCodeForSession failed:', error);
    return redirectWithError(requestUrl.origin, error?.message || 'Could not complete sign-in.');
  }

  const session = data.session;
  const provider =
    (typeof session.user.app_metadata?.provider === 'string' && session.user.app_metadata.provider) ||
    session.user.identities?.[0]?.provider ||
    null;
  const githubToken = provider === 'github' ? session.provider_token : null;

  let profile: Awaited<ReturnType<typeof fetchGithubProfile>> = null;
  if (githubToken) {
    profile = await fetchGithubProfile(githubToken);
  }

  const identity = await upsertUser(session.user, profile);

  if (githubToken) {
    try {
      await saveGithubCredential(session.user.id, {
        accessToken: githubToken,
        refreshToken: session.provider_refresh_token ?? null,
        tokenType: 'bearer',
        scope: 'repo read:user',
        login: identity.login,
        githubUserId: identity.githubUserId,
      });
    } catch (credentialError) {
      console.error('[auth/callback] Failed to persist GitHub credential:', credentialError);
    }
  } else if (provider === 'github') {
    console.warn('[auth/callback] No provider_token returned by Supabase. Re-link GitHub to enable repository access.');
  }

  return NextResponse.redirect(new URL(next, requestUrl.origin));
}

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
