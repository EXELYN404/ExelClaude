'use client';

import { useEffect, useState } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import Threads from '@/components/ui/Threads';
import {
  ArrowRight,
  ArrowUpRight,
  Boxes,
  Check,
  ChevronRight,
  Cloud,
  Code2,
  CornerDownLeft,
  Database,
  GitBranch,
  Github,
  Globe2,
  Image as ImageIcon,
  KeyRound,
  Layers,
  Menu,
  Play,
  Rocket,
  ShieldCheck,
  Terminal,
  Workflow,
  X,
  Zap,
} from 'lucide-react';

const navLinks = [
  { href: '#features', label: 'Features' },
  { href: '#capabilities', label: 'Capabilities' },
  { href: '#workflow', label: 'Workflow' },
];

const models = [
  { name: 'Claude', icon: '/claude.png' },
  { name: 'Codex', icon: '/oai.png' },
  { name: 'Cursor', icon: '/cursor.png' },
  { name: 'Qwen', icon: '/qwen.png' },
  { name: 'GLM', icon: '/glm.svg' },
];

const prompts = [
  {
    text: 'Build a multi-tenant CRM with Supabase auth, teams, and row-level security.',
    step: 'Writing auth, RLS, and workspace schema',
    files: ['app/page.tsx', 'lib/auth/guards.ts', 'supabase/migrations/001_rls.sql'],
  },
  {
    text: 'Create a SaaS analytics dashboard with charts, billing, and invite flows.',
    step: 'Composing dashboard routes and Stripe billing',
    files: ['app/dashboard/page.tsx', 'components/charts/revenue.tsx', 'lib/billing.ts'],
  },
  {
    text: 'Ship a fast portfolio with MDX writing, dark mode, and image previews.',
    step: 'Generating MDX pipeline and preview assets',
    files: ['app/writing/page.tsx', 'lib/mdx.ts', 'public/og/portfolio.png'],
  },
];

const steps = [
  {
    number: '01',
    title: 'Describe the product',
    description: 'Write the outcome you want, attach a reference image, and choose a model profile.',
  },
  {
    number: '02',
    title: 'Agent builds in the cloud',
    description: 'EXELYN reads, writes, and deletes files in your project — then boots them in a browser-native WebContainer.',
  },
  {
    number: '03',
    title: 'Preview and iterate',
    description: 'Your project boots in the browser and streams a live preview URL. Keep refining in chat.',
  },
  {
    number: '04',
    title: 'Push and deploy',
    description: 'Commit to your own GitHub repository, then connect Supabase and Vercel from the workspace.',
  },
];

function RevealObserver() {
  useEffect(() => {
    const elements = Array.from(document.querySelectorAll<HTMLElement>('[data-reveal]'));
    if (!elements.length) return;

    if (!('IntersectionObserver' in window)) {
      elements.forEach((element) => element.classList.add('is-visible'));
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (!entry.isIntersecting) return;
          entry.target.classList.add('is-visible');
          observer.unobserve(entry.target);
        });
      },
      { threshold: 0.12, rootMargin: '0px 0px -8% 0px' },
    );

    elements.forEach((element) => observer.observe(element));
    return () => observer.disconnect();
  }, []);

  return null;
}

function Logo({ className = 'h-8 w-auto' }: { className?: string }) {
  return <Image src="/exelyn-logo.svg" alt="EXELYN AI" width={180} height={40} className={className} priority />;
}

function WindowChrome() {
  return (
    <div className="flex items-center gap-1.5">
      <span className="h-2.5 w-2.5 rounded-full bg-white/15" />
      <span className="h-2.5 w-2.5 rounded-full bg-white/10" />
      <span className="h-2.5 w-2.5 rounded-full bg-white/10" />
    </div>
  );
}

function AgentPreview() {
  const [index, setIndex] = useState(0);
  const [tab, setTab] = useState<'agent' | 'files' | 'preview'>('agent');
  const [paused, setPaused] = useState(false);
  const current = prompts[index];

  useEffect(() => {
    if (paused) return;
    const timer = window.setInterval(() => setIndex((value) => (value + 1) % prompts.length), 4800);
    return () => window.clearInterval(timer);
  }, [paused]);

  return (
    <div
      className="glass-panel-strong relative overflow-hidden rounded-[26px] p-2.5 sm:p-3"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
    >
      <div className="pointer-events-none absolute -inset-x-20 -top-24 h-52 bg-[radial-gradient(ellipse_at_center,rgba(255,255,255,0.12),transparent_68%)] blur-2xl" />
      <div className="relative overflow-hidden rounded-[20px] border border-white/[0.07] bg-[#070708]/90">
        <div className="flex items-center justify-between border-b border-white/[0.07] px-3.5 py-3">
          <div className="flex items-center gap-3">
            <WindowChrome />
            <span className="hidden text-[11px] font-medium tracking-wide text-zinc-500 sm:inline">exelyn / workspace</span>
          </div>
          <div className="flex items-center gap-1 rounded-full border border-white/10 bg-white/[0.03] p-1">
            {(['agent', 'files', 'preview'] as const).map((item) => (
              <button
                key={item}
                type="button"
                onClick={() => setTab(item)}
                className={`rounded-full px-2.5 py-1 text-[10px] font-medium capitalize transition ${
                  tab === item
                    ? 'bg-white/10 text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.12)]'
                    : 'text-zinc-500 hover:text-zinc-300'
                }`}
              >
                {item}
              </button>
            ))}
          </div>
        </div>

        <div className="grid gap-3 p-3.5 sm:grid-cols-[1.15fr_0.85fr] sm:p-4">
          <div className="min-h-[250px] rounded-2xl border border-white/[0.07] bg-black/25 p-3.5">
            {tab === 'agent' && (
              <div key={index} >
                <div className="flex items-center gap-2 text-[10px] font-medium uppercase tracking-[0.18em] text-zinc-500">
                  <span className="pulse-dot h-1.5 w-1.5 rounded-full bg-white" />
                  Agent run
                </div>
                <p className="mt-3 text-[13px] leading-6 text-zinc-200">{current.text}</p>
                <div className="mt-4 space-y-2.5">
                  {['Read the workspace', 'Scaffold the app shell', current.step, 'Run preview and sync files'].map(
                    (label, stepIndex) => (
                      <div key={label} className="flex items-center gap-2.5 text-[11px]">
                        <span
                          className={`flex h-4 w-4 shrink-0 items-center justify-center rounded-full border ${
                            stepIndex < 2
                              ? 'border-white/20 bg-white/10 text-white'
                              : stepIndex === 2
                                ? 'border-white/25 bg-white/5 text-white'
                                : 'border-white/10 text-zinc-600'
                          }`}
                        >
                          {stepIndex < 2 ? (
                            <Check size={9} />
                          ) : stepIndex === 2 ? (
                            <span className="h-1 w-1 rounded-full bg-white" />
                          ) : null}
                        </span>
                        <span className={stepIndex <= 2 ? 'text-zinc-300' : 'text-zinc-600'}>{label}</span>
                      </div>
                    ),
                  )}
                </div>
                <div className="mt-4 rounded-lg border border-white/[0.06] bg-white/[0.02] px-2.5 py-2 font-mono text-[10px] text-zinc-500">
                  <span className="text-zinc-300">write_file</span> app/page.tsx
                  <span className="mx-2 text-zinc-700">·</span>
                  <span className="text-zinc-300">run_command</span> npm run dev
                </div>
              </div>
            )}

            {tab === 'files' && (
              <div key={`files-${index}`} className="font-mono text-[11px]">
                <div className="mb-2 flex items-center gap-2 text-zinc-500">
                  <Layers size={12} /> project files
                </div>
                <div className="space-y-1.5">
                  {current.files.map((file, fileIndex) => (
                    <div
                      key={file}
                      className={`flex items-center gap-2 rounded-md px-2 py-1.5 ${
                        fileIndex === 0 ? 'bg-white/[0.07] text-zinc-100' : 'text-zinc-500'
                      }`}
                    >
                      <Code2 size={11} />
                      <span className="truncate">{file}</span>
                    </div>
                  ))}
                  <div className="flex items-center gap-2 px-2 py-1.5 text-zinc-600">
                    <span className="h-1 w-1 rounded-full bg-zinc-700" />
                    <span>+ 14 generated files</span>
                  </div>
                </div>
              </div>
            )}

            {tab === 'preview' && (
              <div key={`preview-${index}`} className="overflow-hidden rounded-lg border border-white/[0.08] bg-white/[0.02]">
                <div className="flex items-center justify-between border-b border-white/[0.06] px-2.5 py-2">
                  <div className="flex items-center gap-1.5 text-[9px] text-zinc-500">
                    <Globe2 size={10} /> preview.e2b.dev
                  </div>
                  <span className="flex items-center gap-1 rounded-full border border-white/10 px-1.5 py-0.5 text-[8px] text-zinc-300">
                    <span className="h-1 w-1 rounded-full bg-white" /> live
                  </span>
                </div>
                <div className="p-3">
                  <div className="h-2 w-16 rounded-full bg-white/20" />
                  <div className="mt-3 h-5 w-4/5 rounded bg-white/10" />
                  <div className="mt-2 h-5 w-3/5 rounded bg-white/[0.07]" />
                  <div className="mt-3 flex gap-1.5">
                    <div className="h-5 w-16 rounded bg-white/80" />
                    <div className="h-5 w-14 rounded border border-white/10" />
                  </div>
                  <div className="mt-3 grid grid-cols-3 gap-1.5">
                    {[0, 1, 2].map((item) => (
                      <div key={item} className="h-10 rounded border border-white/[0.06] bg-white/[0.03]" />
                    ))}
                  </div>
                </div>
              </div>
            )}
          </div>

          <div className="flex flex-col gap-3">
            <div className="rounded-2xl border border-white/[0.07] bg-white/[0.02] p-3">
              <div className="flex items-center gap-2 text-[10px] uppercase tracking-[0.18em] text-zinc-500">
                <GitBranch size={11} /> delivery
              </div>
              <div className="mt-2.5 space-y-2 font-mono text-[10px]">
                <div className="flex items-center justify-between gap-2 text-zinc-500">
                  <span>branch</span>
                  <span className="text-zinc-300">main</span>
                </div>
                <div className="flex items-center justify-between gap-2 text-zinc-500">
                  <span>commit</span>
                  <span className="text-zinc-300">a91f0c2</span>
                </div>
                <div className="flex items-center gap-1.5 text-zinc-400">
                  <Check size={10} className="text-white" /> ready to push
                </div>
              </div>
            </div>
            <div className="rounded-2xl border border-white/[0.07] bg-white/[0.02] p-3">
              <div className="flex items-center gap-2 text-[10px] uppercase tracking-[0.18em] text-zinc-500">
                <ShieldCheck size={11} /> isolated
              </div>
              <p className="mt-2 text-[10px] leading-4 text-zinc-400">
                WebContainer that runs inside your own browser tab.
              </p>
            </div>
          </div>
        </div>

        <div className="border-t border-white/[0.07] p-3">
          <div className="flex items-center gap-2 rounded-xl border border-white/10 bg-black/30 px-3 py-2.5">
            <span className="flex h-5 w-5 items-center justify-center rounded-md border border-white/10 bg-white/[0.04]">
              <CornerDownLeft size={10} className="text-zinc-300" />
            </span>
            <span key={`prompt-${index}`} className="caret min-w-0 flex-1 truncate text-[11px] text-zinc-400">
              {current.text}
            </span>
            <span className="hidden rounded border border-white/10 px-1.5 py-0.5 font-mono text-[9px] text-zinc-500 sm:inline">
              ⌘↵
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}

function FeatureCard({
  icon: Icon,
  title,
  description,
  className = '',
  children,
  delay = 0,
}: {
  icon: React.ComponentType<{ size?: number; className?: string }>;
  title: string;
  description: string;
  className?: string;
  children?: React.ReactNode;
  delay?: number;
}) {
  return (
    <article
      data-reveal
      className={`reveal glass-panel sheen group relative flex flex-col overflow-hidden rounded-3xl p-5 transition duration-500 hover:-translate-y-1 hover:border-white/20 hover:shadow-[inset_0_1px_0_rgba(255,255,255,0.16),0_30px_70px_-30px_rgba(0,0,0,1)] sm:p-6 ${className}`}
      style={{ transitionDelay: `${delay}ms` }}
    >
      <div className="mb-4 flex h-9 w-9 items-center justify-center rounded-xl border border-white/15 bg-white/[0.06] text-zinc-200 shadow-[inset_0_1px_0_rgba(255,255,255,0.12)]">
        <Icon size={16} />
      </div>
      <h3 className="text-[15px] font-semibold tracking-tight text-zinc-100">{title}</h3>
      <p className="mt-2 max-w-md text-[12.5px] leading-5 text-zinc-400">{description}</p>
      {children ? <div className="mt-5">{children}</div> : null}
    </article>
  );
}

function TerminalVisual() {
  return (
    <div className="rounded-xl border border-white/[0.08] bg-black/30 p-3 font-mono text-[10px] leading-5">
      <div className="flex items-center gap-1.5 text-zinc-600">
        <Terminal size={10} /> agent.tools
      </div>
      <div className="mt-2 space-y-1">
        <p><span className="text-zinc-500">01</span> <span className="text-zinc-200">write_file</span> <span className="text-zinc-500">app/page.tsx</span></p>
        <p><span className="text-zinc-500">02</span> <span className="text-zinc-200">write_file</span> <span className="text-zinc-500">lib/supabase.ts</span></p>
        <p><span className="text-zinc-500">03</span> <span className="text-zinc-200">run_command</span> <span className="text-zinc-500">npm run build</span></p>
        <p className="flex items-center gap-1.5 text-zinc-400"><span className="pulse-dot h-1 w-1 rounded-full bg-white" /> preview ready on :3000</p>
      </div>
    </div>
  );
}

function BrowserVisual() {
  return (
    <div className="overflow-hidden rounded-xl border border-white/[0.08] bg-white/[0.02]">
      <div className="flex items-center justify-between border-b border-white/[0.06] px-3 py-2">
        <div className="flex items-center gap-1.5 text-[9px] text-zinc-500"><Globe2 size={9} /> sandbox / preview</div>
        <span className="rounded-full border border-white/10 px-1.5 py-0.5 text-[8px] text-zinc-300">live</span>
      </div>
      <div className="p-3">
        <div className="h-2 w-20 rounded-full bg-white/20" />
        <div className="mt-3 h-4 w-3/4 rounded bg-white/10" />
        <div className="mt-2 h-4 w-1/2 rounded bg-white/[0.06]" />
        <div className="mt-4 grid grid-cols-3 gap-1.5">
          {[0, 1, 2].map((item) => <div key={item} className="h-9 rounded border border-white/[0.06] bg-white/[0.03]" />)}
        </div>
      </div>
    </div>
  );
}

function GitVisual() {
  return (
    <div className="space-y-2 rounded-xl border border-white/[0.08] bg-black/25 p-3 font-mono text-[10px]">
      <div className="flex items-center gap-2 text-zinc-400"><Github size={11} /> you/your-repo</div>
      <div className="h-px bg-white/[0.06]" />
      <div className="flex items-center justify-between text-zinc-500"><span>branch</span><span className="text-zinc-300">main</span></div>
      <div className="flex items-center justify-between text-zinc-500"><span>changes</span><span className="text-zinc-300">17 files</span></div>
      <div className="flex items-center gap-1.5 text-zinc-300"><Check size={10} /> commit + push</div>
    </div>
  );
}

function ModelVisual() {
  return (
    <div className="flex flex-wrap gap-1.5">
      {models.map((model) => (
        <span key={model.name} className="inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-white/[0.04] px-2.5 py-1 text-[10px] font-medium text-zinc-300">
          <Image src={model.icon} alt="" width={11} height={11} className="h-3 w-3 object-contain grayscale opacity-80" />
          {model.name}
        </span>
      ))}
      <span className="rounded-full border border-dashed border-white/10 px-2.5 py-1 text-[10px] text-zinc-600">BYOK</span>
    </div>
  );
}

function ServiceVisual() {
  return (
    <div className="grid grid-cols-3 gap-2">
      {[
        { icon: Database, label: 'Supabase' },
        { icon: Rocket, label: 'Vercel' },
        { icon: Github, label: 'GitHub' },
      ].map(({ icon: Icon, label }) => (
        <div key={label} className="flex flex-col items-center gap-1.5 rounded-xl border border-white/[0.07] bg-white/[0.025] px-2 py-3 text-[9px] text-zinc-400">
          <Icon size={13} className="text-zinc-200" />
          {label}
        </div>
      ))}
    </div>
  );
}

function UsageVisual() {
  return (
    <div className="rounded-xl border border-white/[0.08] bg-black/25 p-3">
      <div className="flex items-center justify-between text-[10px] text-zinc-500"><span>tokens today</span><span className="text-zinc-300">128,540</span></div>
      <div className="mt-2 flex items-end gap-1">
        {[38, 62, 45, 78, 56, 88, 70].map((height, index) => (
          <span key={index} className="flex-1 rounded-sm bg-gradient-to-t from-zinc-600 to-white/80" style={{ height: `${height * 0.24}px` }} />
        ))}
      </div>
      <div className="mt-2 flex items-center gap-1.5 text-[9px] text-zinc-500"><KeyRound size={9} /> encrypted BYOK available</div>
    </div>
  );
}

export default function LandingPage() {
  const [menuOpen, setMenuOpen] = useState(false);

  return (
    <div className="relative min-h-screen overflow-hidden bg-[#050507] text-zinc-100 selection:bg-white/20 selection:text-white">
      <RevealObserver />

      <div className="pointer-events-none fixed inset-0" aria-hidden="true">
        <Threads
          color={[1, 1, 1]}
          accentColor={[0.45, 0.45, 0.48]}
          lineCount={44}
          speed={0.35}
          amplitude={1.45}
          distance={0.4}
          waves={1.05}
          split={0.04}
          fray={0.5}
          thickness={0.55}
          softness={1.25}
          angle={25}
          taper={0.85}
          brightness={1.2}
          fade={0.22}
          opacity={0.28}
        />
      </div>

      <div className="pointer-events-none fixed inset-0 z-[1]">
        <div className="absolute inset-0 bg-[radial-gradient(ellipse_80%_50%_at_50%_-10%,rgba(255,255,255,0.09),transparent_62%)]" />
        <div className="exelyn-grid absolute inset-x-0 top-0 h-[680px] opacity-60" />
        <div className="absolute left-1/2 top-24 h-[420px] w-[620px] -translate-x-1/2 rounded-full bg-white/[0.035] blur-[130px]" />
        <div className="absolute inset-0 bg-[radial-gradient(ellipse_46%_42%_at_50%_46%,rgba(5,5,7,0.72),rgba(5,5,7,0.18)_58%,transparent_78%)]" />
      </div>

      <header className="fixed inset-x-0 top-4 z-50 px-4">
        <div className="glass-panel mx-auto flex max-w-6xl items-center justify-between rounded-2xl px-3 py-2.5 sm:px-4">
          <Link href="/" className="flex items-center gap-2" aria-label="EXELYN AI home">
            <Logo className="h-7 w-auto sm:h-8" />
          </Link>

          <nav className="hidden items-center gap-1 md:flex" aria-label="Main navigation">
            {navLinks.map((link) => (
              <a key={link.href} href={link.href} className="rounded-lg px-3 py-2 text-[12px] font-medium text-zinc-400 transition hover:bg-white/[0.05] hover:text-zinc-100">
                {link.label}
              </a>
            ))}
          </nav>

          <div className="hidden items-center gap-2 sm:flex">
            <Link href="/login" className="rounded-full border border-white/10 bg-white/[0.03] px-4 py-2 text-[12px] font-medium text-zinc-300 transition hover:border-white/20 hover:bg-white/[0.07] hover:text-white">
              Sign in
            </Link>
            <Link href="/register" className="sheen rounded-full bg-zinc-100 px-4 py-2 text-[12px] font-semibold text-zinc-950 shadow-[inset_0_1px_0_rgba(255,255,255,0.8),0_8px_24px_-10px_rgba(255,255,255,0.5)] transition hover:bg-white">
              Get started
            </Link>
          </div>

          <button
            type="button"
            onClick={() => setMenuOpen((value) => !value)}
            className="flex h-9 w-9 items-center justify-center rounded-lg border border-white/10 text-zinc-300 md:hidden"
            aria-label="Toggle menu"
            aria-expanded={menuOpen}
          >
            {menuOpen ? <X size={16} /> : <Menu size={16} />}
          </button>
        </div>

        {menuOpen ? (
          <div className="glass-panel mx-auto mt-2 max-w-6xl rounded-2xl p-3 md:hidden">
            <nav className="flex flex-col" aria-label="Mobile navigation">
              {navLinks.map((link) => (
                <a key={link.href} href={link.href} onClick={() => setMenuOpen(false)} className="rounded-lg px-3 py-2.5 text-sm text-zinc-300 hover:bg-white/[0.05]">
                  {link.label}
                </a>
              ))}
              <div className="mt-2 grid grid-cols-2 gap-2 border-t border-white/10 pt-3">
                <Link href="/login" className="rounded-full border border-white/10 px-4 py-2 text-center text-sm text-zinc-300">Sign in</Link>
                <Link href="/register" className="rounded-full bg-zinc-100 px-4 py-2 text-center text-sm font-semibold text-zinc-950">Get started</Link>
              </div>
            </nav>
          </div>
        ) : null}
      </header>

      <main className="relative z-10">
        <section className="relative px-4 pb-16 pt-32 sm:pt-40">
          <div className="mx-auto max-w-6xl">
            <div className="mx-auto max-w-3xl text-center">
              <div className="hero-enter inline-flex items-center gap-2 rounded-full border border-white/10 bg-white/[0.035] px-3 py-1.5 text-[10px] font-medium uppercase tracking-[0.16em] text-zinc-400 shadow-[inset_0_1px_0_rgba(255,255,255,0.08)]">
                <span className="pulse-dot h-1.5 w-1.5 rounded-full bg-white" />
                Multi-tenant AI app builder
              </div>
              <h1 className="hero-enter mt-6 text-balance text-[42px] font-semibold leading-[0.98] tracking-[-0.055em] text-white sm:text-6xl lg:text-7xl" style={{ animationDelay: '80ms' }}>
                Build, preview, and ship
                <span className="silver-text block">in one prompt.</span>
              </h1>
              <p className="hero-enter mx-auto mt-6 max-w-2xl text-balance text-[14px] leading-6 text-zinc-400 sm:text-base sm:leading-7" style={{ animationDelay: '160ms' }}>
                EXELYN AI turns an idea into a working app. The agent writes code, streams every step, boots a live preview in your browser, and pushes the result to your own GitHub repository.
              </p>
              <div className="hero-enter mt-8 flex flex-col items-center justify-center gap-3 sm:flex-row" style={{ animationDelay: '240ms' }}>
                <Link href="/register" className="sheen group flex w-full items-center justify-center gap-2 rounded-full bg-zinc-100 px-6 py-3 text-sm font-semibold text-zinc-950 shadow-[inset_0_1px_0_rgba(255,255,255,0.8),0_14px_40px_-16px_rgba(255,255,255,0.55)] transition hover:bg-white sm:w-auto">
                  Start building free <ArrowRight size={15} className="transition group-hover:translate-x-0.5" />
                </Link>
                <Link href="/login" className="flex w-full items-center justify-center gap-2 rounded-full border border-white/12 bg-white/[0.035] px-6 py-3 text-sm font-medium text-zinc-200 backdrop-blur-xl transition hover:border-white/20 hover:bg-white/[0.07] sm:w-auto">
                  Sign in <ArrowUpRight size={14} className="text-zinc-500" />
                </Link>
              </div>
              <p className="hero-enter mt-4 text-[11px] text-zinc-500" style={{ animationDelay: '320ms' }}>
                Instant access. No credit card. Your code stays in your GitHub.
              </p>
            </div>

            <div className="relative mx-auto mt-14 max-w-5xl sm:mt-20">
              <div className="float-slower pointer-events-none absolute -left-10 top-1/3 hidden rounded-2xl border border-white/10 bg-zinc-950/70 px-3 py-2 text-[10px] text-zinc-400 shadow-2xl backdrop-blur-xl lg:block">
                <span className="flex items-center gap-1.5"><GitBranch size={10} /> pushed to main</span>
              </div>
              <div className="float-slow pointer-events-none absolute -right-8 top-16 hidden rounded-2xl border border-white/10 bg-zinc-950/70 px-3 py-2 text-[10px] text-zinc-400 shadow-2xl backdrop-blur-xl lg:block">
                <span className="flex items-center gap-1.5"><Zap size={10} /> 38s to preview</span>
              </div>
              <div className="hero-enter" style={{ animationDelay: '380ms' }}>
                <AgentPreview />
              </div>
              <div className="pointer-events-none absolute inset-x-10 -bottom-10 h-24 rounded-full bg-white/[0.05] blur-3xl" />
            </div>

            <div className="mt-12 flex flex-wrap items-center justify-center gap-x-6 gap-y-3 text-[10px] uppercase tracking-[0.18em] text-zinc-500">
              <span>Claude</span><span>Codex</span><span>Cursor</span><span>Qwen</span><span>GLM</span>
              <span className="hidden h-3 w-px bg-white/10 sm:block" />
              <span>GitHub</span><span>Supabase</span><span>Vercel</span><span>WebContainers</span>
            </div>
          </div>
        </section>

        <section id="features" className="relative scroll-mt-28 px-4 py-20 sm:py-28">
          <div className="mx-auto max-w-6xl">
            <div data-reveal className="reveal max-w-2xl">
              <p className="text-[10px] font-medium uppercase tracking-[0.2em] text-zinc-500">Inside the workspace</p>
              <h2 className="mt-3 text-balance text-3xl font-semibold tracking-[-0.045em] text-white sm:text-4xl">
                A complete build loop, not a chat toy.
              </h2>
              <p className="mt-4 text-sm leading-6 text-zinc-400">
                Every surface is connected: the agent, the workspace, the preview, your repository, and the services that run it.
              </p>
            </div>

            <div className="mt-10 grid gap-3 lg:grid-cols-6">
              <FeatureCard icon={Terminal} title="Agentic code generation" description="A tool-calling agent reads files, writes complete implementations, deletes stale code, and runs commands inside the workspace." className="lg:col-span-4" delay={0}>
                <TerminalVisual />
              </FeatureCard>
              <FeatureCard icon={Cloud} title="Live cloud preview" description="WebContainers boot your app inside the browser tab and attach the dev server to the preview panel. Start, stop, and inspect it from the workspace." className="lg:col-span-2" delay={80}>
                <BrowserVisual />
              </FeatureCard>
              <FeatureCard icon={Github} title="GitHub-native delivery" description="Link an existing repo or create a new one. EXELYN commits and pushes with your own OAuth token." className="lg:col-span-2" delay={0}>
                <GitVisual />
              </FeatureCard>
              <FeatureCard icon={Boxes} title="Five model profiles" description="Route work through Claude, Codex, Cursor, Qwen, or GLM. Switch profiles per project without changing your workflow." className="lg:col-span-2" delay={80}>
                <ModelVisual />
              </FeatureCard>
              <FeatureCard icon={Database} title="Services, connected" description="Bring Supabase and Vercel into the same workspace. Create projects, sync environment variables, and deploy." className="lg:col-span-2" delay={160}>
                <ServiceVisual />
              </FeatureCard>
              <FeatureCard icon={KeyRound} title="Your keys. Your usage." description="Use the built-in key or bring your own provider key. Every request is metered with the model that served it. Credentials are encrypted with AES-256-GCM." className="lg:col-span-3" delay={0}>
                <UsageVisual />
              </FeatureCard>
              <FeatureCard icon={Workflow} title="History that stays useful" description="Every project keeps its chat sessions, generated files, environment variables, assets, and service connections in one place." className="lg:col-span-3" delay={80}>
                <div className="grid grid-cols-2 gap-2">
                  {[
                    { icon: Layers, label: 'Project files' },
                    { icon: ShieldCheck, label: 'Private by user' },
                    { icon: ImageIcon, label: 'Image prompts' },
                    { icon: Play, label: 'Preview controls' },
                  ].map(({ icon: Icon, label }) => (
                    <div key={label} className="flex items-center gap-2 rounded-lg border border-white/[0.06] bg-white/[0.02] px-2.5 py-2 text-[10px] text-zinc-400">
                      <Icon size={11} className="text-zinc-300" /> {label}
                    </div>
                  ))}
                </div>
              </FeatureCard>
            </div>
          </div>
        </section>

        <section id="capabilities" className="relative scroll-mt-28 px-4 py-20 sm:py-28">
          <div className="mx-auto grid max-w-6xl gap-10 lg:grid-cols-[0.9fr_1.1fr] lg:items-center">
            <div data-reveal className="reveal">
              <p className="text-[10px] font-medium uppercase tracking-[0.2em] text-zinc-500">Built for real projects</p>
              <h2 className="mt-3 text-balance text-3xl font-semibold tracking-[-0.045em] text-white sm:text-4xl">
                From a blank prompt to a repository you own.
              </h2>
              <p className="mt-4 max-w-lg text-sm leading-6 text-zinc-400">
                EXELYN is multi-tenant from the first request. Projects, chat history, encrypted credentials, usage records, and service connections are scoped to your account and protected with Supabase Row Level Security.
              </p>
              <div className="mt-6 space-y-3">
                {[
                  'Your GitHub provider token is encrypted server-side.',
                  'Server LLM usage is metered per user, per month.',
                  'Every project runs in its own browser sandbox.',
                  'No local CLI, no SQLite file, no shared filesystem.',
                ].map((item) => (
                  <div key={item} className="flex items-start gap-2.5 text-[12px] text-zinc-400">
                    <span className="mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full border border-white/15 bg-white/[0.05]">
                      <Check size={9} className="text-zinc-200" />
                    </span>
                    {item}
                  </div>
                ))}
              </div>
            </div>

            <div data-reveal className="reveal grid gap-3 sm:grid-cols-2" style={{ transitionDelay: '100ms' }}>
              {[
                { icon: Code2, title: 'Files that persist', copy: 'Generated files mirror into Postgres so the next session can pick up where the last one stopped.' },
                { icon: Globe2, title: 'Preview on demand', copy: 'Start a preview only when you need it. The container lives in your tab and is torn down on stop.' },
                { icon: GitBranch, title: 'Repo linking', copy: 'Choose an existing repository, create a fresh one, or connect a branch from the GitHub modal.' },
                { icon: Rocket, title: 'Deploy-ready output', copy: 'Push a working Next.js project, then connect Vercel and Supabase without leaving the app.' },
              ].map(({ icon: Icon, title, copy }) => (
                <div key={title} className="glass-panel sheen rounded-2xl p-4 transition duration-500 hover:-translate-y-0.5 hover:border-white/20">
                  <div className="mb-3 flex h-8 w-8 items-center justify-center rounded-lg border border-white/10 bg-white/[0.05]">
                    <Icon size={14} className="text-zinc-200" />
                  </div>
                  <h3 className="text-[13px] font-semibold text-zinc-100">{title}</h3>
                  <p className="mt-1.5 text-[11.5px] leading-5 text-zinc-400">{copy}</p>
                </div>
              ))}
            </div>
          </div>
        </section>

        <section id="workflow" className="relative scroll-mt-28 px-4 py-20 sm:py-28">
          <div className="mx-auto max-w-6xl">
            <div data-reveal className="reveal flex flex-col justify-between gap-5 sm:flex-row sm:items-end">
              <div>
                <p className="text-[10px] font-medium uppercase tracking-[0.2em] text-zinc-500">The workflow</p>
                <h2 className="mt-3 text-3xl font-semibold tracking-[-0.045em] text-white sm:text-4xl">Four steps. One workspace.</h2>
              </div>
              <Link href="/register" className="group flex items-center gap-2 text-[12px] font-medium text-zinc-300 transition hover:text-white">
                Open your workspace <ChevronRight size={14} className="transition group-hover:translate-x-0.5" />
              </Link>
            </div>

            <div className="mt-10 grid gap-3 md:grid-cols-2 lg:grid-cols-4">
              {steps.map((step, index) => (
                <div key={step.number} data-reveal className="reveal glass-panel group relative rounded-2xl p-5 transition duration-500 hover:-translate-y-1 hover:border-white/20" style={{ transitionDelay: `${index * 70}ms` }}>
                  <div className="flex items-center justify-between">
                    <span className="font-mono text-[10px] text-zinc-600">{step.number}</span>
                    {index < steps.length - 1 ? <ArrowRight size={12} className="text-zinc-700 transition group-hover:text-zinc-400" /> : <Check size={12} className="text-zinc-400" />}
                  </div>
                  <h3 className="mt-8 text-[14px] font-semibold text-zinc-100">{step.title}</h3>
                  <p className="mt-2 text-[11.5px] leading-5 text-zinc-400">{step.description}</p>
                </div>
              ))}
            </div>
          </div>
        </section>

        <section className="relative px-4 pb-24 pt-8 sm:pb-32">
          <div data-reveal className="reveal glass-panel-strong relative mx-auto max-w-5xl overflow-hidden rounded-[32px] px-6 py-14 text-center sm:px-12 sm:py-20">
            <div className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-white/40 to-transparent" />
            <div className="pointer-events-none absolute left-1/2 top-0 h-56 w-[560px] -translate-x-1/2 rounded-full bg-white/[0.07] blur-[100px]" />
            <div className="relative">
              <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-2xl border border-white/15 bg-white/[0.06] shadow-[inset_0_1px_0_rgba(255,255,255,0.16)]">
                <Boxes size={18} className="text-zinc-100" />
              </div>
              <h2 className="mx-auto mt-6 max-w-2xl text-balance text-3xl font-semibold tracking-[-0.05em] text-white sm:text-5xl">
                Your next app is one prompt away.
              </h2>
              <p className="mx-auto mt-4 max-w-xl text-sm leading-6 text-zinc-400">
                Sign in with GitHub or create an account with email. No OTP, no email verification — your workspace is ready immediately.
              </p>
              <div className="mt-8 flex flex-col items-center justify-center gap-3 sm:flex-row">
                <Link href="/register" className="sheen flex w-full items-center justify-center gap-2 rounded-full bg-zinc-100 px-6 py-3 text-sm font-semibold text-zinc-950 transition hover:bg-white sm:w-auto">
                  Create free account <ArrowRight size={15} />
                </Link>
                <Link href="/login" className="flex w-full items-center justify-center gap-2 rounded-full border border-white/12 bg-white/[0.035] px-6 py-3 text-sm font-medium text-zinc-200 transition hover:bg-white/[0.07] sm:w-auto">
                  Sign in
                </Link>
              </div>
            </div>
          </div>
        </section>
      </main>

      <footer className="relative z-10 border-t border-white/[0.07] px-4 py-10">
        <div className="mx-auto flex max-w-6xl flex-col gap-8 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <Logo className="h-8 w-auto" />
            <p className="mt-3 max-w-xs text-[11px] leading-5 text-zinc-500">A multi-tenant AI app builder for people who want to ship, not manage local tooling.</p>
          </div>
          <div className="grid grid-cols-2 gap-8 sm:grid-cols-3">
            <div>
              <p className="text-[10px] font-medium uppercase tracking-[0.16em] text-zinc-500">Product</p>
              <div className="mt-3 flex flex-col gap-2 text-[11px] text-zinc-400">
                <a href="#features" className="hover:text-zinc-200">Features</a>
                <a href="#capabilities" className="hover:text-zinc-200">Capabilities</a>
                <a href="#workflow" className="hover:text-zinc-200">Workflow</a>
              </div>
            </div>
            <div>
              <p className="text-[10px] font-medium uppercase tracking-[0.16em] text-zinc-500">Account</p>
              <div className="mt-3 flex flex-col gap-2 text-[11px] text-zinc-400">
                <Link href="/login" className="hover:text-zinc-200">Sign in</Link>
                <Link href="/register" className="hover:text-zinc-200">Create account</Link>
                <Link href="/app" className="hover:text-zinc-200">Workspace</Link>
              </div>
            </div>
            <div>
              <p className="text-[10px] font-medium uppercase tracking-[0.16em] text-zinc-500">Stack</p>
              <div className="mt-3 flex flex-col gap-2 text-[11px] text-zinc-400">
                <span>Supabase</span><span>Vercel</span><span>GitHub</span><span>WebContainers</span>
              </div>
            </div>
          </div>
        </div>
        <div className="mx-auto mt-10 flex max-w-6xl flex-col gap-2 border-t border-white/[0.06] pt-5 text-[10px] text-zinc-500 sm:flex-row sm:items-center sm:justify-between">
          <span>© 2026 EXELYN. All rights reserved.</span>
          <span>Built with Supabase, Vercel, and a lot of prompts.</span>
        </div>
      </footer>
    </div>
  );
}
