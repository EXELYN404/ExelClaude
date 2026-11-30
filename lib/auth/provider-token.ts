import 'server-only';

import { prisma } from '@/lib/db/client';
import { decrypt, encrypt } from '@/lib/crypto';

export const GITHUB_PROVIDER = 'github';

export interface GithubCredentialInput {
  accessToken: string;
  refreshToken?: string | null;
  tokenType?: string | null;
  scope?: string | null;
  expiresIn?: number | null;
  login?: string | null;
  githubUserId?: string | null;
}

export interface GithubTokenResult {
  token: string;
  login: string | null;
  scopes: string[];
  source: 'user';
}

function computeExpiry(expiresIn?: number | null): Date | null {
  if (!expiresIn || !Number.isFinite(expiresIn) || expiresIn <= 0) return null;
  return new Date(Date.now() + expiresIn * 1000);
}

export async function saveGithubCredential(userId: string, input: GithubCredentialInput) {
  if (!input.accessToken) throw new Error('GitHub access token is required');

  const record = await prisma.userCredential.upsert({
    where: { userId_provider: { userId, provider: GITHUB_PROVIDER } },
    create: {
      userId,
      provider: GITHUB_PROVIDER,
      accessToken: encrypt(input.accessToken),
      refreshToken: input.refreshToken ? encrypt(input.refreshToken) : null,
      tokenType: input.tokenType ?? 'bearer',
      scope: input.scope ?? null,
      githubLogin: input.login ?? null,
      githubUserId: input.githubUserId ?? null,
      expiresAt: computeExpiry(input.expiresIn),
    },
    update: {
      accessToken: encrypt(input.accessToken),
      ...(input.refreshToken ? { refreshToken: encrypt(input.refreshToken) } : {}),
      tokenType: input.tokenType ?? 'bearer',
      ...(input.scope ? { scope: input.scope } : {}),
      ...(input.login ? { githubLogin: input.login } : {}),
      ...(input.githubUserId ? { githubUserId: input.githubUserId } : {}),
      expiresAt: computeExpiry(input.expiresIn),
    },
  });

  if (input.login) {
    await prisma.user.update({
      where: { id: userId },
      data: { githubLogin: input.login },
    });
  }

  return record;
}

export interface GithubConnectionInfo {
  connected: boolean;
  source: 'oauth' | 'pat' | null;
  login: string | null;
  scopes: string[];
  /** True when the stored OAuth grant lacks repo write access and must be re-authorized. */
  needsReauth: boolean;
}

/** Connection summary for the Integrations screen; never exposes the token. */
export async function describeGithubConnection(userId: string): Promise<GithubConnectionInfo> {
  const credential = await prisma.userCredential.findUnique({
    where: { userId_provider: { userId, provider: GITHUB_PROVIDER } },
  });

  if (credential) {
    const scopes = (credential.scope ?? '').split(/[,\s]+/).filter(Boolean);
    return {
      connected: true,
      source: 'oauth',
      login: credential.githubLogin,
      scopes,
      needsReauth: scopes.length > 0 && !scopes.includes('repo'),
    };
  }

  const manual = await prisma.serviceToken.findUnique({
    where: { userId_provider: { userId, provider: GITHUB_PROVIDER } },
  });
  if (manual) {
    return { connected: true, source: 'pat', login: null, scopes: [], needsReauth: false };
  }

  return { connected: false, source: null, login: null, scopes: [], needsReauth: false };
}

export async function hasGithubCredential(userId: string): Promise<boolean> {
  const [oauth, manual] = await Promise.all([
    prisma.userCredential.count({ where: { userId, provider: GITHUB_PROVIDER } }),
    prisma.serviceToken.count({ where: { userId, provider: GITHUB_PROVIDER } }),
  ]);
  return oauth > 0 || manual > 0;
}

async function refreshGithubToken(refreshToken: string) {
  const clientId = process.env.GITHUB_OAUTH_CLIENT_ID;
  const clientSecret = process.env.GITHUB_OAUTH_CLIENT_SECRET;
  if (!clientId || !clientSecret) {
    throw new Error(
      'GitHub token expired and refresh credentials are not configured (GITHUB_OAUTH_CLIENT_ID / GITHUB_OAUTH_CLIENT_SECRET).',
    );
  }

  const response = await fetch('https://github.com/login/oauth/access_token', {
    method: 'POST',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
    body: JSON.stringify({
      client_id: clientId,
      client_secret: clientSecret,
      grant_type: 'refresh_token',
      refresh_token: refreshToken,
    }),
  });

  if (!response.ok) {
    throw new Error(`GitHub token refresh failed with status ${response.status}`);
  }

  const data = (await response.json()) as {
    access_token?: string;
    refresh_token?: string;
    expires_in?: number;
    scope?: string;
    token_type?: string;
    error?: string;
    error_description?: string;
  };

  if (!data.access_token) {
    throw new Error(data.error_description || data.error || 'GitHub token refresh returned no access token');
  }

  return data;
}

/**
 * Return a usable GitHub token for the user, refreshing it when possible.
 * The token never leaves the server.
 */
export async function getGithubToken(userId: string): Promise<GithubTokenResult | null> {
  const credential = await prisma.userCredential.findUnique({
    where: { userId_provider: { userId, provider: GITHUB_PROVIDER } },
  });

  if (!credential) {
    // Manual PATs saved from Settings are a supported fallback to OAuth.
    const manual = await prisma.serviceToken.findUnique({
      where: { userId_provider: { userId, provider: GITHUB_PROVIDER } },
    });
    if (!manual) return null;
    return { token: decrypt(manual.token), login: null, scopes: [], source: 'user' };
  }

  let accessToken = decrypt(credential.accessToken);
  const expiresSoon =
    credential.expiresAt && credential.expiresAt.getTime() - Date.now() < 60_000;

  if (expiresSoon && credential.refreshToken) {
    const refreshed = await refreshGithubToken(decrypt(credential.refreshToken));
    accessToken = refreshed.access_token!;
    await saveGithubCredential(userId, {
      accessToken,
      refreshToken: refreshed.refresh_token ?? decrypt(credential.refreshToken),
      tokenType: refreshed.token_type ?? credential.tokenType,
      scope: refreshed.scope ?? credential.scope,
      expiresIn: refreshed.expires_in ?? null,
      login: credential.githubLogin,
      githubUserId: credential.githubUserId,
    });
  }

  return {
    token: accessToken,
    login: credential.githubLogin,
    scopes: (credential.scope ?? '').split(/[,\s]+/).filter(Boolean),
    source: 'user',
  };
}

export async function deleteGithubCredential(userId: string): Promise<void> {
  await prisma.userCredential.deleteMany({
    where: { userId, provider: GITHUB_PROVIDER },
  });
}
