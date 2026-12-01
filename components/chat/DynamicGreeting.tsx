'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { useAuth } from '@/contexts/AuthContext';
import { useTranslation } from '@/contexts/I18nContext';
import { dayPartFor, greetingPool, type GreetingState } from '@/lib/i18n/greetings';

const API_BASE = process.env.NEXT_PUBLIC_API_BASE ?? '';
const RECENT_KEY = 'exelyn.greeting.recent';
const RECENT_LIMIT = 8;

interface ProjectSummary {
  id: string;
  name: string;
  services?: {
    github?: { connected?: boolean; metadata?: Record<string, unknown> | null };
  };
}

function readRecent(): string[] {
  try {
    const raw = window.sessionStorage.getItem(RECENT_KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.filter((item): item is string => typeof item === 'string') : [];
  } catch {
    return [];
  }
}

function rememberRecent(line: string): void {
  try {
    const next = [line, ...readRecent().filter((entry) => entry !== line)].slice(0, RECENT_LIMIT);
    window.sessionStorage.setItem(RECENT_KEY, JSON.stringify(next));
  } catch {
    // Anti-repeat memory is a nicety; the greeting still renders without it.
  }
}

function displayNameFor(user: ReturnType<typeof useAuth>['user']): string {
  const metadata = (user?.user_metadata ?? {}) as Record<string, unknown>;
  const candidates = [metadata.full_name, metadata.name, metadata.user_name, metadata.preferred_username];
  for (const candidate of candidates) {
    if (typeof candidate === 'string' && candidate.trim()) {
      return candidate.trim().split(/\s+/)[0];
    }
  }
  const email = user?.email ?? '';
  return email ? email.split('@')[0] : 'builder';
}

function repoNameFor(project: ProjectSummary | undefined): string | null {
  const metadata = project?.services?.github?.metadata;
  if (!metadata) return null;
  const candidate = metadata.repo_name ?? metadata.repo ?? metadata.name;
  return typeof candidate === 'string' && candidate.trim() ? candidate.trim() : null;
}

interface DynamicGreetingProps {
  /** Bump this to re-roll the greeting (e.g. when the user starts a new chat). */
  seed?: number;
}

export function DynamicGreeting({ seed = 0 }: DynamicGreetingProps) {
  const { t, locale } = useTranslation();
  const { user, loading: authLoading } = useAuth();
  const [mounted, setMounted] = useState(false);
  const [now, setNow] = useState<Date | null>(null);
  const [projects, setProjects] = useState<ProjectSummary[] | null>(null);
  const [githubLogin, setGithubLogin] = useState<string | null>(null);
  const [greeting, setGreeting] = useState('');
  const lastSignature = useRef('');

  useEffect(() => {
    setMounted(true);
    setNow(new Date());
    const timer = window.setInterval(() => setNow(new Date()), 60_000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    if (!user) {
      setProjects(null);
      setGithubLogin(null);
      return;
    }
    let cancelled = false;
    void (async () => {
      try {
        const [projectsResponse, githubResponse] = await Promise.all([
          fetch(`${API_BASE}/api/projects`, { cache: 'no-store' }),
          fetch(`${API_BASE}/api/github/status`, { cache: 'no-store' }),
        ]);
        if (cancelled) return;
        if (projectsResponse.ok) {
          const payload = await projectsResponse.json();
          const items: unknown = Array.isArray(payload?.data) ? payload.data : payload;
          setProjects(
            Array.isArray(items)
              ? items
                  .filter((item): item is ProjectSummary => Boolean(item && typeof item === 'object'))
                  .map((item) => ({
                    id: String((item as ProjectSummary).id ?? ''),
                    name: String((item as ProjectSummary).name ?? ''),
                    services: (item as ProjectSummary).services,
                  }))
              : [],
          );
        } else {
          setProjects([]);
        }
        if (githubResponse.ok) {
          const payload = await githubResponse.json();
          const login = payload?.connection?.login;
          setGithubLogin(typeof login === 'string' && login ? login : null);
        }
      } catch {
        if (!cancelled) setProjects([]);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [user]);

  const name = useMemo(() => displayNameFor(user), [user]);
  const activeRepo = useMemo(() => {
    if (!projects || projects.length === 0) return null;
    const withRepo = projects.find((project) => repoNameFor(project));
    return repoNameFor(withRepo) ?? null;
  }, [projects]);

  const state: GreetingState = !user
    ? 'guest'
    : projects === null
      ? 'returning'
      : projects.length === 0
        ? 'new'
        : activeRepo
          ? 'repo'
          : 'returning';

  const part = now ? dayPartFor(now) : 'morning';

  const pool = useMemo(
    () => greetingPool({ locale, state, part, name, repo: activeRepo }),
    [locale, state, part, name, activeRepo],
  );

  // Skip anything shown in the last few rolls. The signature re-rolls only when
  // the context actually changed, so a re-render never swaps the line.
  useEffect(() => {
    if (!mounted || pool.length === 0) return;
    const signature = `${state}|${part}|${locale}|${seed}`;
    if (lastSignature.current === signature) return;
    lastSignature.current = signature;
    const recent = readRecent();
    const fresh = pool.filter((line) => !recent.includes(line));
    const candidates = fresh.length > 0 ? fresh : pool;
    const chosen = candidates[Math.floor(Math.random() * candidates.length)] ?? pool[0];
    rememberRecent(chosen);
    setGreeting(chosen);
  }, [mounted, seed, pool, state, part, locale]);

  const statusText = (() => {
    if (!user) return t('greeting.status.guest');
    if (projects && projects.length === 0) return t('greeting.status.new');
    if (activeRepo) return t('greeting.status.repo', { repo: activeRepo });
    if (githubLogin) return t('greeting.status.github', { login: githubLogin });
    if (projects && projects.length > 0) {
      return t('greeting.status.conversations', { count: projects.length });
    }
    return null;
  })();

  // Wait for the project list so a first-time builder never flashes a
  // "welcome back" line before the data lands.
  const dataReady = !authLoading && (user ? projects !== null : true);
  const ready = mounted && dataReady && greeting.length > 0;

  return (
    <div className="mb-6 text-center">
      <motion.h1
        initial={{ opacity: 0, y: 10 }}
        animate={ready ? { opacity: 1, y: 0 } : { opacity: 0, y: 10 }}
        transition={{ duration: 0.55, ease: [0.22, 1, 0.36, 1] }}
        className="font-editorial mx-auto max-w-2xl px-4 text-balance text-2xl font-normal leading-tight tracking-[-0.02em] text-[#F4F3EE] antialiased sm:px-0 sm:text-3xl md:text-4xl"
        aria-live="polite"
      >
        {greeting}
      </motion.h1>
      <motion.p
        initial={{ opacity: 0 }}
        animate={ready ? { opacity: 1 } : { opacity: 0 }}
        transition={{ duration: 0.45, delay: 0.1 }}
        className="mx-auto mt-3 flex max-w-2xl flex-wrap items-center justify-center gap-x-2 gap-y-1 text-[12.5px] text-zinc-500"
      >
        {statusText ? (
          <span className="inline-flex items-center gap-2">
            <span
              className="h-1.5 w-1.5 shrink-0 rounded-full bg-emerald-400 shadow-[0_0_10px_rgba(52,211,153,0.55)]"
              aria-hidden="true"
            />
            <span>{statusText}</span>
          </span>
        ) : null}
        {!user && !authLoading ? (
          <span className="rounded-full border border-white/10 bg-white/[0.04] px-2 py-0.5 text-[11px] text-zinc-400">
            @EXELYN404
          </span>
        ) : null}
      </motion.p>
    </div>
  );
}

export default DynamicGreeting;
