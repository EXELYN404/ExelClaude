'use client';

import { useEffect, useRef, useState } from 'react';
import { useAuth } from '@/contexts/AuthContext';
import { useTranslation } from '@/contexts/I18nContext';

export default function UserMenu() {
  const { user, loading, signOut } = useAuth();
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onClick = (event: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', onClick);
    return () => document.removeEventListener('mousedown', onClick);
  }, []);

  if (loading) {
    return <div className="h-9 w-9 animate-pulse rounded-full bg-zinc-800" aria-label={t('common.loadingAccount')} />;
  }

  if (!user) {
    return (
      <a
        href="/login"
        className="rounded-lg bg-zinc-800 px-3 py-2 text-sm font-medium text-white transition hover:bg-zinc-700"
      >
        {t('common.signIn')}
      </a>
    );
  }

  const metadata = (user.user_metadata ?? {}) as Record<string, unknown>;
  const login =
    (typeof metadata.user_name === 'string' && metadata.user_name) ||
    (typeof metadata.preferred_username === 'string' && metadata.preferred_username) ||
    user.email ||
    'Account';
  const avatar = typeof metadata.avatar_url === 'string' ? metadata.avatar_url : null;
  const initials = login.slice(0, 2).toUpperCase();

  return (
    <div className="relative" ref={containerRef}>
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        className="flex items-center gap-2 rounded-full border border-white/10 bg-white/[0.04] px-2 py-1.5 text-sm text-zinc-300 backdrop-blur-xl transition hover:border-white/20 hover:bg-white/[0.08] hover:text-white"
        aria-haspopup="menu"
        aria-expanded={open}
      >
        {avatar ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={avatar} alt={login} className="h-6 w-6 rounded-full" />
        ) : (
          <span className="flex h-6 w-6 items-center justify-center rounded-full bg-zinc-800 text-[10px] font-semibold text-white">
            {initials}
          </span>
        )}
        <span className="hidden max-w-[10rem] truncate sm:inline">{login}</span>
      </button>

      {open && (
        <div
          role="menu"
          className="absolute right-0 z-50 mt-2 w-56 overflow-hidden rounded-xl border border-white/10 bg-[#09090B]/90 shadow-[0_24px_60px_-24px_rgba(0,0,0,0.95)] backdrop-blur-2xl"
        >
          <div className="border-b border-white/10 px-4 py-3">
            <p className="truncate text-sm font-medium text-zinc-100">{login}</p>
            <p className="truncate text-xs text-zinc-400">{user.email}</p>
          </div>
          <button
            type="button"
            onClick={() => {
              setOpen(false);
              void signOut();
            }}
            className="w-full px-4 py-2.5 text-left text-sm text-zinc-300 transition hover:bg-white/[0.06]"
          >
            {t('common.signOut')}
          </button>
        </div>
      )}
    </div>
  );
}
