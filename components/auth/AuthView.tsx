'use client';

import { useEffect, useState } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { ArrowLeft, ArrowRight, Eye, EyeOff, Loader2, ShieldCheck } from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import { useTranslation } from '@/contexts/I18nContext';
import LanguageSwitcher from '@/components/i18n/LanguageSwitcher';
import { describeAuthError } from '@/lib/auth/errors';
import Threads from '@/components/ui/Threads';

type AuthMode = 'login' | 'register';
type BusyState = 'password' | 'google' | 'github' | null;

function GoogleIcon() {
  return (
    <svg viewBox="0 0 48 48" width="18" height="18" aria-hidden="true">
      <path fill="#FFC107" d="M43.611 20.083H42V20H24v8h11.303C33.654 32.657 29.223 36 24 36c-6.627 0-12-5.373-12-12s5.373-12 12-12c3.059 0 5.842 1.154 7.961 3.039l5.657-5.657C34.046 6.053 29.268 4 24 4 12.955 4 4 12.955 4 24s8.955 20 20 20 20-8.955 20-20c0-1.341-.138-2.65-.389-3.917z" />
      <path fill="#FF3D00" d="M6.306 14.691l6.571 4.819C14.655 15.108 18.961 12 24 12c3.059 0 5.842 1.154 7.961 3.039l5.657-5.657C34.046 6.053 29.268 4 24 4 16.318 4 9.656 8.337 6.306 14.691z" />
      <path fill="#4CAF50" d="M24 44c5.166 0 9.86-1.977 13.409-5.192l-6.19-5.238C29.211 35.091 26.715 36 24 36c-5.202 0-9.619-3.317-11.283-7.946l-6.522 5.025C9.505 39.556 16.227 44 24 44z" />
      <path fill="#1976D2" d="M43.611 20.083H42V20H24v8h11.303a12.04 12.04 0 0 1-4.087 5.571l.003-.002 6.19 5.238C36.971 39.205 44 34 44 24c0-1.341-.138-2.65-.389-3.917z" />
    </svg>
  );
}

function GitHubIcon() {
  return (
    <svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor" aria-hidden="true">
      <path d="M12 .5C5.73.5.5 5.73.5 12a11.5 11.5 0 0 0 7.86 10.92c.58.1.79-.25.79-.56v-2c-3.2.7-3.88-1.37-3.88-1.37-.53-1.34-1.3-1.7-1.3-1.7-1.06-.72.08-.71.08-.71 1.17.08 1.79 1.2 1.79 1.2 1.04 1.78 2.73 1.27 3.4.97.1-.75.4-1.27.73-1.56-2.55-.29-5.23-1.28-5.23-5.7 0-1.26.45-2.29 1.19-3.1-.12-.29-.52-1.46.11-3.05 0 0 .97-.31 3.18 1.18a11 11 0 0 1 5.8 0c2.2-1.49 3.17-1.18 3.17-1.18.63 1.59.23 2.76.11 3.05.74.81 1.19 1.84 1.19 3.1 0 4.43-2.69 5.4-5.25 5.69.41.36.78 1.06.78 2.14v3.17c0 .31.21.67.8.56A11.5 11.5 0 0 0 23.5 12C23.5 5.73 18.27.5 12 .5Z" />
    </svg>
  );
}

export default function AuthView({ mode }: { mode: AuthMode }) {
  const { signInWithGitHub, signInWithGoogle, signInWithPassword } = useAuth();
  const { t } = useTranslation();
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState<BusyState>(null);
  const [error, setError] = useState<string | null>(null);

  const isRegister = mode === 'register';

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const message = params.get('error');
    if (message) setError(message);
  }, []);

  const finish = () => {
    // Full navigation so the server-rendered workspace metadata and session cookie apply.
    window.location.assign('/app');
  };

  const handleOAuth = async (provider: 'google' | 'github') => {
    setError(null);
    setBusy(provider);
    try {
      if (provider === 'google') await signInWithGoogle('/app');
      else await signInWithGitHub('/app');
    } catch (oauthError) {
      setError(describeAuthError(oauthError instanceof Error ? oauthError.message : null, provider));
      setBusy(null);
    }
  };

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError(null);

    if (!email.trim() || !password) {
      setError('Enter your email and password.');
      return;
    }
    if (password.length < 8) {
      setError(t('auth.error.passwordLength'));
      return;
    }

    setBusy('password');
    try {
      if (isRegister) {
        const response = await fetch('/api/auth/register', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email: email.trim(), password, name: name.trim() || undefined }),
        });
        const payload = await response.json().catch(() => null);
        if (!response.ok) {
          throw new Error(payload?.error || 'Could not create your account.');
        }
      }

      await signInWithPassword(email.trim(), password);
      finish();
    } catch (authError) {
      setError(authError instanceof Error ? authError.message : t('auth.error.generic'));
      setBusy(null);
    }
  };

  const title = isRegister ? t('auth.title.register') : t('auth.title.login');
  const subtitle = isRegister ? t('auth.subtitle.register') : t('auth.subtitle.login');

  return (
    <div className="relative flex min-h-screen overflow-hidden bg-[#050507] px-4 py-4 text-zinc-100 sm:py-5">
      <div className="absolute right-4 top-4 z-20">
        <LanguageSwitcher />
      </div>
      <div className="pointer-events-none fixed inset-0" aria-hidden="true">
        <Threads
          color={[1, 1, 1]}
          accentColor={[0.45, 0.45, 0.48]}
          lineCount={38}
          speed={0.3}
          amplitude={1.35}
          distance={0.4}
          waves={1.05}
          split={0.04}
          fray={0.5}
          thickness={0.55}
          softness={1.25}
          angle={25}
          taper={0.85}
          brightness={1.15}
          fade={0.24}
          opacity={0.24}
        />
      </div>

      <div className="pointer-events-none fixed inset-0 z-[1]">
        <div className="absolute inset-0 bg-[radial-gradient(ellipse_70%_55%_at_50%_-8%,rgba(255,255,255,0.1),transparent_60%)]" />
        <div className="absolute inset-0 bg-[radial-gradient(ellipse_45%_40%_at_85%_80%,rgba(161,161,170,0.08),transparent_70%)]" />
        <div className="exelyn-grid absolute inset-0 opacity-45" />
        <div className="absolute left-1/2 top-16 h-[380px] w-[560px] -translate-x-1/2 rounded-full bg-white/[0.035] blur-[120px]" />
        <div className="absolute inset-0 bg-[radial-gradient(ellipse_46%_42%_at_50%_46%,rgba(5,5,7,0.6),rgba(5,5,7,0.15)_58%,transparent_78%)]" />
      </div>

      <div className="relative z-10 mx-auto flex w-full max-w-5xl flex-col">
        <div className="flex items-center justify-between">
          <Link href="/" className="flex items-center gap-2">
            <Image src="/exelyn-logo.svg" alt="EXELYN AI" width={180} height={40} className="h-8 w-auto" priority />
          </Link>
          <Link href="/" className="flex items-center gap-1.5 rounded-full border border-white/10 bg-white/[0.03] px-3 py-2 text-[11px] text-zinc-400 transition hover:border-white/20 hover:text-zinc-100">
            <ArrowLeft size={12} /> Back to home
          </Link>
        </div>

        <div className="flex flex-1 items-center justify-center py-4 sm:py-5">
          <div className="w-full max-w-[420px]">
            <div className="glass-panel-strong relative overflow-hidden rounded-[26px] p-4 sm:p-6">
              <div className="pointer-events-none absolute inset-x-8 top-0 h-px bg-gradient-to-r from-transparent via-white/45 to-transparent" />
              <div className="pointer-events-none absolute -right-16 -top-20 h-44 w-44 rounded-full bg-white/[0.06] blur-3xl" />

              <div className="relative">
                <div className="grid grid-cols-2 rounded-xl border border-white/10 bg-black/25 p-0.5">
                  <Link
                    href="/login"
                    className={`rounded-lg px-3 py-1.5 text-center text-[11.5px] font-medium transition ${
                      !isRegister
                        ? 'bg-white/10 text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.12)]'
                        : 'text-zinc-500 hover:text-zinc-200'
                    }`}
                  >
                    {t('auth.tab.signIn')}
                  </Link>
                  <Link
                    href="/register"
                    className={`rounded-lg px-3 py-1.5 text-center text-[11.5px] font-medium transition ${
                      isRegister
                        ? 'bg-white/10 text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.12)]'
                        : 'text-zinc-500 hover:text-zinc-200'
                    }`}
                  >
                    {t('auth.tab.register')}
                  </Link>
                </div>

                <div className="mt-4">
                  <div className="text-[9.5px] font-medium uppercase tracking-[0.18em] text-zinc-500">{t('auth.label.account')}</div>
                  <h1 className="mt-2 text-[22px] font-semibold leading-tight tracking-[-0.04em] text-white">{title}</h1>
                  <p className="mt-1.5 text-[12px] leading-5 text-zinc-500">{subtitle}</p>
                </div>

                {error ? (
                  <div className="mt-3 rounded-xl border border-red-500/20 bg-red-500/[0.07] px-3 py-2 text-[11.5px] leading-5 text-red-300">
                    {error}
                  </div>
                ) : null}

                <form onSubmit={handleSubmit} className="mt-4 space-y-2.5">
                  {isRegister ? (
                    <label className="block">
                      <span className="mb-1 block text-[10.5px] font-medium text-zinc-400">{t('auth.label.name')}</span>
                      <input
                        value={name}
                        onChange={(event) => setName(event.target.value)}
                        autoComplete="name"
                        maxLength={80}
                        placeholder={t('auth.placeholder.name')}
                        className="w-full rounded-lg border border-white/10 bg-white/[0.035] px-3 py-2 text-[13px] text-zinc-100 outline-none transition placeholder:text-zinc-600 focus:border-white/25 focus:bg-white/[0.05] focus:ring-4 focus:ring-white/[0.04]"
                      />
                    </label>
                  ) : null}

                  <label className="block">
                    <span className="mb-1 block text-[10.5px] font-medium text-zinc-400">{t('auth.label.email')}</span>
                    <input
                      type="email"
                      value={email}
                      onChange={(event) => setEmail(event.target.value)}
                      autoComplete="email"
                      required
                      placeholder={t('auth.placeholder.email')}
                      className="w-full rounded-lg border border-white/10 bg-white/[0.035] px-3 py-2 text-[13px] text-zinc-100 outline-none transition placeholder:text-zinc-600 focus:border-white/25 focus:bg-white/[0.05] focus:ring-4 focus:ring-white/[0.04]"
                    />
                  </label>

                  <label className="block">
                    <span className="mb-1 block text-[10.5px] font-medium text-zinc-400">{t('auth.label.password')}</span>
                    <span className="relative block">
                      <input
                        type={showPassword ? 'text' : 'password'}
                        value={password}
                        onChange={(event) => setPassword(event.target.value)}
                        autoComplete={isRegister ? 'new-password' : 'current-password'}
                        required
                        minLength={8}
                        placeholder={isRegister ? t('auth.placeholder.passwordRegister') : t('auth.placeholder.passwordLogin')}
                        className="w-full rounded-lg border border-white/10 bg-white/[0.035] px-3 py-2 pr-10 text-[13px] text-zinc-100 outline-none transition placeholder:text-zinc-600 focus:border-white/25 focus:bg-white/[0.05] focus:ring-4 focus:ring-white/[0.04]"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword((value) => !value)}
                        className="absolute right-2 top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-lg text-zinc-500 transition hover:bg-white/[0.05] hover:text-zinc-200"
                        aria-label={showPassword ? t('auth.hidePassword') : t('auth.showPassword')}
                      >
                        {showPassword ? <EyeOff size={14} /> : <Eye size={14} />}
                      </button>
                    </span>
                  </label>

                  <button
                    type="submit"
                    disabled={busy !== null}
                    className="sheen flex w-full items-center justify-center gap-2 rounded-lg bg-zinc-100 px-4 py-2 text-[13px] font-semibold text-zinc-950 shadow-[inset_0_1px_0_rgba(255,255,255,0.8),0_10px_30px_-14px_rgba(255,255,255,0.6)] transition hover:bg-white disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    {busy === 'password' ? <Loader2 size={15} className="animate-spin" /> : null}
                    {isRegister ? t('auth.submit.register') : t('auth.submit.login')}
                    {busy !== 'password' ? <ArrowRight size={14} /> : null}
                  </button>
                </form>

                <div className="my-3.5 flex items-center gap-3">
                  <span className="h-px flex-1 bg-white/[0.08]" />
                  <span className="text-[9px] uppercase tracking-[0.14em] text-zinc-500">{t('auth.orContinueWith')}</span>
                  <span className="h-px flex-1 bg-white/[0.08]" />
                </div>

                <div className="grid gap-2 sm:grid-cols-2">
                  <button
                    type="button"
                    onClick={() => handleOAuth('google')}
                    disabled={busy !== null}
                    className="sheen flex items-center justify-center gap-2 rounded-lg border border-white/10 bg-white/[0.035] px-3 py-2 text-[11.5px] font-medium text-zinc-200 transition hover:border-white/20 hover:bg-white/[0.06] disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    {busy === 'google' ? <Loader2 size={15} className="animate-spin" /> : <GoogleIcon />}
                    Google
                  </button>
                  <button
                    type="button"
                    onClick={() => handleOAuth('github')}
                    disabled={busy !== null}
                    className="sheen flex items-center justify-center gap-2 rounded-lg border border-white/10 bg-white/[0.035] px-3 py-2 text-[11.5px] font-medium text-zinc-200 transition hover:border-white/20 hover:bg-white/[0.06] disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    {busy === 'github' ? <Loader2 size={15} className="animate-spin" /> : <GitHubIcon />}
                    GitHub
                  </button>
                </div>

                <div className="mt-3.5 flex items-start gap-2 rounded-lg border border-white/[0.07] bg-black/20 px-3 py-2 text-[9.5px] leading-4 text-zinc-400">
                  <ShieldCheck size={13} className="mt-0.5 shrink-0 text-zinc-400" />
                  <span>{t('auth.security')}</span>
                </div>

                <p className="mt-3.5 text-center text-[10.5px] text-zinc-500">
                  {isRegister ? t('auth.haveAccount') : t('auth.newHere')}{' '}
                  <Link href={isRegister ? '/login' : '/register'} className="font-medium text-zinc-300 underline-offset-4 hover:text-white hover:underline">
                    {isRegister ? t('auth.link.signIn') : t('auth.link.create')}
                  </Link>
                </p>
              </div>
            </div>

            <p className="mt-3 text-center text-[9.5px] text-zinc-500">
              {t('auth.terms')}
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
