/**
 * POST /api/auth/github-token
 *
 * Persists the GitHub OAuth token Supabase hands to the browser session. The
 * callback route already stores it on first sign-in; this covers later sessions
 * (page refresh, token refresh) so repository access survives a reload.
 */

import { NextResponse } from 'next/server';
import { requireUser } from '@/lib/auth/guards';
import { saveGithubCredential } from '@/lib/auth/provider-token';

interface Body {
  token?: unknown;
}

export async function POST(request: Request) {
  try {
    const { user } = await requireUser();
    const body = (await request.json().catch(() => ({}))) as Body;
    const token = typeof body.token === 'string' ? body.token.trim() : '';
    if (!token) {
      return NextResponse.json({ success: false, error: 'token is required' }, { status: 400 });
    }

    const response = await fetch('https://api.github.com/user', {
      headers: {
        Accept: 'application/vnd.github+json',
        Authorization: `Bearer ${token}`,
        'User-Agent': 'EXELYN AI',
      },
    });
    if (!response.ok) {
      return NextResponse.json({ success: false, error: 'GitHub rejected the token' }, { status: 401 });
    }

    const profile = (await response.json()) as { id?: number; login?: string };
    const scopes = response.headers.get('x-oauth-scopes') ?? '';

    await saveGithubCredential(user.id, {
      accessToken: token,
      tokenType: 'bearer',
      scope: scopes || null,
      login: profile.login ?? null,
      githubUserId: profile.id ? String(profile.id) : null,
    });

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error('[API] Failed to persist GitHub token:', error);
    return NextResponse.json({ success: false, error: 'Failed to persist GitHub token' }, { status: 500 });
  }
}

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
