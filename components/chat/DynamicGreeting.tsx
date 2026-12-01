'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { useAuth } from '@/contexts/AuthContext';
import { useTranslation } from '@/contexts/I18nContext';
import { dictionaries, type MessageKey } from '@/lib/i18n/dictionaries';

const API_BASE = process.env.NEXT_PUBLIC_API_BASE ?? '';
const RECENT_KEY = 'exelyn.greeting.recent';
const RECENT_LIMIT = 5;

type DayPart = 'morning' | 'afternoon' | 'evening' | 'night' | 'weekend';
type Scenario = 'guest' | 'new' | 'returning' | 'repo';

interface ProjectSummary {
  id: string;
  name: string;
  services?: {
    github?: { connected?: boolean; metadata?: Record<string, unknown> | null };
  };
}

function dayPartFor(date: Date): DayPart {
  const day = date.getDay();
  if (day === 0 || day === 6) return 'weekend';
  const hour = date.getHours();
  if (hour >= 5 && hour < 12) return 'morning';
  if (hour >= 12 && hour < 17) return 'afternoon';
  if (hour >= 17 && hour < 22) return 'evening';
  return 'night';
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

function rememberRecent(id: string): void {
  try {
    const next = [id, ...readRecent().filter((entry) => entry !== id)].slice(0, RECENT_LIMIT);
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
  const { t } = useTranslation();
  const { user, loading: authLoading } = useAuth();
  const [mounted, setMounted] = useState(false);
  const [now, setNow] = useState<Date | null>(null);
  const [projects, setProjects] = useState<ProjectSummary[] | null>(null);
  const [githubLogin, setGithubLogin] = useState<string | null>(null);
  const [greetingId, setGreetingId] = useState<MessageKey | null>(null);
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

  const scenario: Scenario = !user
    ? 'guest'
    : projects === null
      ? 'returning'
      : projects.length === 0
        ? 'new'
        : activeRepo
          ? 'repo'
          : 'returning';

  const dayPart: DayPart = now ? dayPartFor(now) : 'morning';

  const pool = useMemo<MessageKey[]>(() => {
    if (scenario === 'guest') return ['greeting.guest.1', 'greeting.guest.2', 'greeting.guest.3'];
    if (scenario === 'repo') return ['greeting.repo.1', 'greeting.repo.2', 'greeting.repo.3'];
    const prefix = scenario === 'new' ? 'greeting.new' : 'greeting.returning';
    const part = dayPart === 'weekend' ? 'weekend' : dayPart;
    return [
      `${prefix}.${part}.1`,
      `${prefix}.${part}.2`,
      `${prefix}.${part}.3`,
    ].filter((key): key is MessageKey => key in dictionaries.en) as MessageKey[];
  }, [scenario, dayPart]);

  // Pick a greeting the user has not seen in the last five rolls. The signature
  // re-rolls when the scenario, the day part or an explicit "new chat" changes.
  useEffect(() => {
    if (!mounted) return;
    const signature = `${scenario}|${dayPart}|${seed}`;
    if (lastSignature.current === signature) return;
    lastSignature.current = signature;
    const recent = readRecent();
    const fresh = pool.filter((key) => !recent.includes(key));
    const candidates = fresh.length > 0 ? fresh : pool;
    const chosen = candidates[Math.floor(Math.random() * candidates.length)] ?? pool[0];
    if (!chosen) return;
    rememberRecent(chosen);
    setGreetingId(chosen);
  }, [mounted, seed, pool, scenario, dayPart]);

  const greetingText = greetingId
    ? t(greetingId, { name, repo: activeRepo ?? 'the repository' })
    : '';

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
  const ready = mounted && dataReady && greetingText.length > 0;

  return (
    <div className="mb-8 min-h-[104px] text-center">
      <motion.h1
        initial={{ opacity: 0, y: 8 }}
        animate={ready ? { opacity: 1, y: 0 } : { opacity: 0, y: 8 }}
        transition={{ duration: 0.45, ease: [0.22, 1, 0.36, 1] }}
        className="mx-auto max-w-2xl text-balance text-[19px] font-normal leading-[1.35] tracking-[-0.022em] text-zinc-100 sm:text-[23px]"
        aria-live="polite"
      >
        {greetingText}
      </motion.h1>
      <motion.p
        initial={{ opacity: 0 }}
        animate={ready ? { opacity: 1 } : { opacity: 0 }}
        transition={{ duration: 0.45, delay: 0.12 }}
        className="mx-auto mt-2.5 flex max-w-2xl items-center justify-center gap-2 text-[12px] text-zinc-500"
      >
        {statusText ? <span>{statusText}</span> : null}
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
