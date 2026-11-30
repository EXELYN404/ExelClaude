'use client';

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { Session, User } from '@supabase/supabase-js';
import { createSupabaseBrowserClient } from '@/lib/supabase/client';

interface AuthContextType {
  user: User | null;
  session: Session | null;
  loading: boolean;
  error: string | null;
  signInWithGitHub: (nextPath?: string) => Promise<void>;
  signInWithGoogle: (nextPath?: string) => Promise<void>;
  signInWithPassword: (email: string, password: string) => Promise<void>;
  signOut: () => Promise<void>;
  refresh: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export function useAuth(): AuthContextType {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Supabase hands the GitHub token to the browser session; mirror it server-side
  // so repository access survives a page reload.
  const storedProviderToken = useRef<string | null>(null);
  const persistProviderToken = useCallback((session: Session | null) => {
    const token = session?.provider_token;
    if (!token || storedProviderToken.current === token) return;
    storedProviderToken.current = token;
    void fetch('/api/auth/github-token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token }),
    }).catch(() => undefined);
  }, []);

  useEffect(() => {
    let cancelled = false;
    let unsubscribe: (() => void) | undefined;

    try {
      const supabase = createSupabaseBrowserClient();

      supabase.auth
        .getSession()
        .then(({ data, error: sessionError }) => {
          if (cancelled) return;
          if (sessionError) setError(sessionError.message);
          setSession(data.session ?? null);
          setUser(data.session?.user ?? null);
          persistProviderToken(data.session ?? null);
        })
        .finally(() => {
          if (!cancelled) setLoading(false);
        });

      const { data } = supabase.auth.onAuthStateChange((_event, nextSession) => {
        setSession(nextSession);
        setUser(nextSession?.user ?? null);
        setLoading(false);
        persistProviderToken(nextSession);
      });
      unsubscribe = () => data.subscription.unsubscribe();
    } catch (clientError) {
      setError(clientError instanceof Error ? clientError.message : 'Supabase is not configured');
      setLoading(false);
    }

    return () => {
      cancelled = true;
      unsubscribe?.();
    };
  }, [persistProviderToken]);

  const refresh = useCallback(async () => {
    const supabase = createSupabaseBrowserClient();
    const { data } = await supabase.auth.getSession();
    setSession(data.session ?? null);
    setUser(data.session?.user ?? null);
  }, []);

  const signInWithOAuth = useCallback(async (provider: 'github' | 'google', nextPath = '/app') => {
    const supabase = createSupabaseBrowserClient();
    const callback = new URL('/auth/callback', window.location.origin);
    callback.searchParams.set('next', nextPath);
    const { error: oauthError } = await supabase.auth.signInWithOAuth({
      provider,
      options: {
        ...(provider === 'github' ? { scopes: 'repo read:user user:email' } : {}),
        redirectTo: callback.toString(),
      },
    });
    if (oauthError) throw oauthError;
  }, []);

  const signInWithGitHub = useCallback((nextPath = '/app') => signInWithOAuth('github', nextPath), [signInWithOAuth]);
  const signInWithGoogle = useCallback((nextPath = '/app') => signInWithOAuth('google', nextPath), [signInWithOAuth]);

  const signInWithPassword = useCallback(async (email: string, password: string) => {
    const supabase = createSupabaseBrowserClient();
    const { error: signInError } = await supabase.auth.signInWithPassword({ email, password });
    if (signInError) throw signInError;
  }, []);

  const signOut = useCallback(async () => {
    const supabase = createSupabaseBrowserClient();
    await supabase.auth.signOut();
    window.location.href = '/login';
  }, []);

  const value = useMemo(
    () => ({ user, session, loading, error, signInWithGitHub, signInWithGoogle, signInWithPassword, signOut, refresh }),
    [user, session, loading, error, signInWithGitHub, signInWithGoogle, signInWithPassword, signOut, refresh],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
