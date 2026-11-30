'use client';

import { useEffect, useRef, useState } from 'react';
import Image from 'next/image';
import {
  Bot,
  Check,
  ChevronDown,
  Download,
  FilePlus2,
  FolderOpen,
  Loader2,
  MessageSquare,
  Paperclip,
  SendHorizontal,
  Settings,
  Square,
  Terminal as TerminalIcon,
  Wrench,
} from 'lucide-react';
import { FaChartLine, FaCode, FaDesktop, FaRedo } from 'react-icons/fa';
import { CodeBlock } from '@/components/code/CodeBlock';

const PROMPT = 'Buatkan landing page SaaS modern dengan dark mode';
const FILE = 'app/page.tsx';

const CODE = `export default function Page() {
  return (
    <main className="min-h-screen bg-[#070709] text-white">
      <nav className="flex items-center justify-between p-6">
        <span className="font-semibold">Nebula</span>
      </nav>
      <h1 className="px-6 text-5xl font-semibold">
        Ship faster with Nebula
      </h1>
    </main>
  );
}`;

type Tab = 'preview' | 'code' | 'usage' | 'terminal';

const TABS: Array<{ id: Tab; label: string; icon: React.ReactNode }> = [
  { id: 'preview', label: 'Preview', icon: <FaDesktop size={11} /> },
  { id: 'code', label: 'Code', icon: <FaCode size={11} /> },
  { id: 'usage', label: 'Usage', icon: <FaChartLine size={11} /> },
  { id: 'terminal', label: 'Terminal', icon: <TerminalIcon size={11} /> },
];

const NAV = [
  { label: 'Models', icon: <Bot size={11} /> },
  { label: 'Keys', icon: <Wrench size={11} /> },
  { label: 'Environment', icon: <Settings size={11} /> },
  { label: 'Knowledge', icon: <FolderOpen size={11} /> },
  { label: 'Settings', icon: <Settings size={11} /> },
];

/** Scripted replay of a real workspace session: timing only, no WebContainer, no network. */
function useDemoTimeline() {
  const [prompt, setPrompt] = useState('');
  const [connecting, setConnecting] = useState(false);
  const [sent, setSent] = useState(false);
  const [showList, setShowList] = useState(false);
  const [showWrite, setShowWrite] = useState(false);
  const [showRun, setShowRun] = useState(false);
  const [codeChars, setCodeChars] = useState(0);
  const [tab, setTab] = useState<Tab>('preview');
  const [leaving, setLeaving] = useState(false);
  const [done, setDone] = useState(false);

  useEffect(() => {
    const reduce =
      typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduce) {
      setPrompt('');
      setSent(true);
      setShowList(true);
      setShowWrite(true);
      setShowRun(true);
      setCodeChars(CODE.length);
      setTab('preview');
      setDone(true);
      return;
    }

    let cancelled = false;
    const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

    const type = async (text: string, apply: (value: string) => void, msPerChar: number) => {
      for (let i = 1; i <= text.length; i += 1) {
        if (cancelled) return;
        apply(text.slice(0, i));
        await wait(msPerChar);
      }
    };

    const reset = () => {
      setPrompt('');
      setConnecting(false);
      setSent(false);
      setShowList(false);
      setShowWrite(false);
      setShowRun(false);
      setCodeChars(0);
      setTab('preview');
      setLeaving(false);
      setDone(false);
    };

    const run = async () => {
      await wait(700);
      while (!cancelled) {
        reset();
        await wait(500);

        await type(PROMPT, setPrompt, 30);
        if (cancelled) return;
        await wait(400);

        setSent(true);
        setPrompt('');
        setConnecting(true);
        await wait(900);
        setConnecting(false);
        setTab('code');
        await wait(500);

        setShowList(true);
        await wait(800);

        setShowWrite(true);
        setTab('terminal');
        for (let i = 0; i <= CODE.length; i += 4) {
          if (cancelled) return;
          setCodeChars(i);
          await wait(16);
        }
        setCodeChars(CODE.length);
        await wait(450);

        setShowRun(true);
        await wait(900);
        setTab('preview');
        setDone(true);

        await wait(4200);
        if (cancelled) return;
        setLeaving(true);
        await wait(450);
      }
    };

    void run();
    return () => {
      cancelled = true;
    };
  }, []);

  return { prompt, connecting, sent, showList, showWrite, showRun, codeChars, tab, setTab, leaving, done };
}

function ToolCard({
  icon,
  name,
  summary,
  children,
  visible,
}: {
  icon: React.ReactNode;
  name: string;
  summary: string;
  children?: React.ReactNode;
  visible: boolean;
}) {
  if (!visible) return null;
  return (
    <div className="animate-[demo-in_260ms_ease-out] overflow-hidden rounded-lg border border-white/[0.08] bg-white/[0.03]">
      <div className="flex items-center gap-1.5 px-2.5 py-1.5">
        <ChevronDown size={10} className="shrink-0 text-zinc-500" />
        <span className="shrink-0 text-zinc-400">{icon}</span>
        <span className="shrink-0 rounded border border-white/10 bg-white/[0.06] px-1 py-px font-mono text-[9px] uppercase tracking-wide text-zinc-300">
          {name}
        </span>
        <span className="truncate text-[10px] text-zinc-500">{summary}</span>
        <Check size={10} className="ml-auto shrink-0 text-emerald-400" />
      </div>
      {children && <div className="border-t border-white/[0.06]">{children}</div>}
    </div>
  );
}

function RenderedSite() {
  return (
    <div className="flex h-full flex-col bg-[#070709] p-2.5">
      <div className="flex min-h-0 flex-1 animate-[demo-rise_420ms_ease-out] flex-col overflow-hidden rounded-lg border border-white/[0.07] bg-gradient-to-b from-white/[0.05] to-transparent p-3">
        <div className="flex items-center justify-between">
          <span className="flex items-center gap-1.5 text-[13px] font-semibold text-zinc-100">
            <span className="h-2 w-2 rounded-full bg-white" /> Nebula
          </span>
          <span className="rounded-full bg-white px-2.5 py-1 text-[10px] font-medium text-black">Mulai gratis</span>
        </div>
        <div className="mt-4 space-y-2">
          <div className="text-[21px] font-semibold leading-tight tracking-tight text-white">
            Ship faster with Nebula
          </div>
          <div className="max-w-[70%] text-[11px] leading-relaxed text-zinc-400">
            Deploy in seconds, scale without thinking about servers. Built for teams that ship every day.
          </div>
          <div className="flex gap-2 pt-2">
            <span className="rounded-md bg-white px-3 py-1.5 text-[10px] font-medium text-black">Get started</span>
            <span className="rounded-md border border-white/15 px-3 py-1.5 text-[10px] text-zinc-300">Docs</span>
          </div>
        </div>
        <div className="mt-auto grid shrink-0 grid-cols-3 gap-2 pt-4">
          {['Deploy', 'Scale', 'Observe'].map((label) => (
            <div key={label} className="rounded-lg border border-white/[0.07] bg-white/[0.03] p-2">
              <div className="mb-2 h-1.5 w-6 rounded-full bg-white/30" />
              <div className="text-[10px] text-zinc-300">{label}</div>
              <div className="mt-1 h-1 w-10 rounded-full bg-white/10" />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

export function WorkspaceDemo() {
  const shellRef = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(0.9);
  const { prompt, connecting, sent, showList, showWrite, showRun, codeChars, tab, setTab, leaving, done } =
    useDemoTimeline();

  useEffect(() => {
    const element = shellRef.current;
    if (!element) return;
    const update = () => setScale(element.clientWidth / 960);
    update();
    const observer = new ResizeObserver(update);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  return (
    <div className="mx-auto w-full max-w-[920px]">
      <div className="relative rounded-2xl border border-white/10 bg-gradient-to-b from-white/[0.08] to-white/[0.02] p-1.5 shadow-[0_50px_120px_-40px_rgba(0,0,0,0.95)]">
        <div className="pointer-events-none absolute inset-x-24 -top-6 h-16 rounded-full bg-white/10 blur-2xl" />
        <div
          ref={shellRef}
          className={`relative aspect-[16/9] overflow-hidden rounded-xl border border-white/[0.07] bg-[#070709] transition-opacity duration-500 ${
            leaving ? 'opacity-0' : 'opacity-100'
          }`}
        >
          <div className="origin-top-left" style={{ width: 960, height: 540, transform: `scale(${scale})` }}>
            <div className="flex h-full flex-col">
              <div className="flex h-11 shrink-0 items-center gap-2.5 border-b border-white/[0.07] px-4">
                <Image src="/exelyn-logo.svg" alt="EXELYN AI" width={104} height={23} className="h-[23px] w-auto" />
                <span className="h-3.5 w-px bg-white/10" />
                <span className="truncate text-[11px] text-zinc-400">saas-landing</span>
                <div className="ml-auto flex items-center gap-2 rounded-lg border border-white/10 bg-white/[0.03] px-2 py-1">
                  <span className="flex h-5 w-5 items-center justify-center rounded-full bg-zinc-700 text-[8px] font-semibold text-zinc-100">
                    EX
                  </span>
                  <span className="text-[10px] text-zinc-300">you@exelyn.ai</span>
                </div>
              </div>

              <div className="flex min-h-0 flex-1">
                <div className="flex w-[176px] shrink-0 flex-col border-r border-white/[0.07] p-2">
                  <div className="flex items-center justify-between px-1 py-1">
                    <span className="text-[8px] font-medium uppercase tracking-[0.18em] text-zinc-500">
                      Conversations
                    </span>
                    <MessageSquare size={10} className="text-zinc-500" />
                  </div>
                  <div className="mt-1 flex h-8 items-center justify-center gap-1.5 rounded-lg border border-white/10 bg-white/[0.03] text-[10px] font-medium text-zinc-200">
                    <MessageSquare size={10} /> New chat
                  </div>
                  <div className="mt-2 flex items-center gap-1.5 rounded-lg bg-white/[0.05] px-2 py-1.5">
                    <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-emerald-400" />
                    <span className="truncate text-[10px] text-zinc-200">saas-landing</span>
                    <span className="ml-auto shrink-0 text-[8px] text-zinc-500">now</span>
                  </div>
                  <div className="mt-auto space-y-0.5 pt-3">
                    <div className="px-1 pb-1 text-[8px] font-medium uppercase tracking-[0.18em] text-zinc-500">
                      Navigation
                    </div>
                    {NAV.map((item) => (
                      <div
                        key={item.label}
                        className="flex items-center gap-2 rounded-md px-1.5 py-1 text-[10px] text-zinc-400"
                      >
                        {item.icon}
                        <span>{item.label}</span>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="flex w-[332px] shrink-0 flex-col border-r border-white/[0.07]">
                  <div className="flex min-h-0 flex-1 flex-col justify-end gap-2 overflow-hidden px-3 py-3">
                    {sent && (
                      <div className="ml-auto max-w-[88%] animate-[demo-in_240ms_ease-out] rounded-xl bg-zinc-800/80 px-2.5 py-2 text-[11px] leading-relaxed text-zinc-100">
                        {PROMPT}
                      </div>
                    )}

                    <ToolCard
                      visible={showList}
                      icon={<FolderOpen size={10} />}
                      name="LIST FILES"
                      summary="project root"
                    />

                    <ToolCard
                      visible={showWrite}
                      icon={<FilePlus2 size={10} />}
                      name="WRITE FILE"
                      summary={`Wrote ${FILE}`}
                    >
                      <div className="relative max-h-[92px] overflow-hidden">
                        <CodeBlock
                          code={CODE}
                          language="tsx"
                          visibleChars={codeChars}
                          showCopy={false}
                          maxHeight={92}
                          className="rounded-none border-0"
                        />
                        <span className="pointer-events-none absolute inset-x-0 bottom-0 h-8 bg-gradient-to-t from-[#0C0C0F] via-[#0C0C0F]/80 to-transparent" />
                      </div>
                    </ToolCard>

                    <ToolCard
                      visible={showRun}
                      icon={<TerminalIcon size={10} />}
                      name="RUN COMMAND"
                      summary="npm run dev"
                    >
                      <div className="space-y-0.5 bg-black/50 px-2.5 py-2 font-mono text-[9px] leading-relaxed text-zinc-400">
                        <div>
                          <span className="text-zinc-500">$</span> npm run dev
                        </div>
                        <div className="text-emerald-400">ready in 1.2s</div>
                        <div className="text-zinc-500">localhost:3000</div>
                      </div>
                    </ToolCard>

                    {done && (
                      <div className="animate-[demo-in_300ms_ease-out] text-[11px] leading-relaxed text-zinc-300">
                        Landing page selesai dibuat. Preview sudah berjalan di panel sebelah kanan.
                      </div>
                    )}
                  </div>

                  <div className="shrink-0 px-3 pb-3">
                    {connecting && (
                      <div className="mb-1.5 flex items-center gap-1.5 rounded-md border border-white/[0.07] bg-white/[0.03] px-2 py-1 text-[9px] text-zinc-400">
                        <Loader2 size={9} className="animate-spin text-emerald-400" />
                        Menghubungkan model...
                        <span className="ml-auto tabular-nums text-zinc-500">1s</span>
                      </div>
                    )}
                    <div className="rounded-xl border border-white/10 bg-[#0B0B0E] p-2">
                      <div className="flex h-7 items-start px-0.5 text-[11px] text-zinc-300">
                        {prompt ? (
                          <span className="break-words leading-relaxed">
                            {prompt}
                            <span className="ml-px inline-block h-3 w-px animate-pulse bg-zinc-200 align-middle" />
                          </span>
                        ) : (
                          <span className="text-zinc-500">Chat with EXELYN AI...</span>
                        )}
                      </div>
                      <div className="mt-1 flex items-center gap-1.5">
                        <div className="flex items-center rounded-full border border-white/10 bg-white/[0.06] p-0.5">
                          <span className="flex items-center gap-1 rounded-full bg-zinc-700 px-2 py-0.5 text-[9px] font-medium text-zinc-100">
                            <Bot size={9} /> Agent
                          </span>
                          <span className="flex items-center gap-1 rounded-full px-2 py-0.5 text-[9px] font-medium text-zinc-400">
                            <MessageSquare size={9} /> Chat
                          </span>
                        </div>
                        <Paperclip size={11} className="ml-auto text-zinc-500" />
                        <span className="flex h-6 items-center gap-1 rounded-md border border-white/10 bg-white/[0.04] px-1.5 text-[9px] text-zinc-300">
                          EXELYN Auto-Free <ChevronDown size={8} />
                        </span>
                        <span className="flex h-6 w-6 items-center justify-center rounded-full bg-white/90 text-black">
                          {sent && !done ? <Square size={8} /> : <SendHorizontal size={10} />}
                        </span>
                      </div>
                    </div>
                  </div>
                </div>

                <div className="min-w-0 flex-1 p-2">
                  <div className="flex h-full min-h-0 flex-col overflow-hidden rounded-xl border border-white/10 bg-[#0B0B0E]">
                    <div className="flex h-11 shrink-0 items-center justify-between gap-2 border-b border-white/10 px-3">
                      <div className="flex items-center rounded-lg border border-white/10 bg-white/[0.04] p-0.5">
                        {TABS.map((item) => (
                          <button
                            key={item.id}
                            type="button"
                            tabIndex={-1}
                            aria-pressed={tab === item.id}
                            onClick={() => setTab(item.id)}
                            className={`flex h-7 items-center gap-1.5 rounded-md px-2.5 text-[11px] font-medium transition-colors ${
                              tab === item.id
                                ? 'bg-white/10 text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.12)]'
                                : 'text-zinc-400'
                            }`}
                          >
                            {item.icon}
                            <span>{item.label}</span>
                          </button>
                        ))}
                      </div>
                      <div className="flex items-center gap-2.5 text-zinc-500">
                        <FaRedo size={11} />
                        <Download size={11} />
                        <Settings size={12} />
                      </div>
                    </div>

                    <div className="min-h-0 flex-1 overflow-hidden">
                      {tab === 'terminal' ? (
                        <div className="flex h-full flex-col">
                          <div className="flex shrink-0 items-center gap-1.5 border-b border-white/[0.06] px-3 py-1.5 font-mono text-[9px] text-zinc-400">
                            <FilePlus2 size={9} className="text-emerald-300" />
                            <span className="truncate">{FILE}</span>
                            <span className="shrink-0 rounded border border-white/10 bg-white/5 px-1 text-[8px] uppercase text-zinc-400">
                              writing
                            </span>
                            <span className="ml-auto tabular-nums text-zinc-500">
                              {Math.round((codeChars / CODE.length) * 100)}%
                            </span>
                          </div>
                          <div className="relative min-h-0 flex-1 overflow-hidden">
                            <CodeBlock
                              code={CODE}
                              language="tsx"
                              visibleChars={codeChars}
                              showCopy={false}
                              maxHeight={2000}
                              className="rounded-none border-0"
                            />
                            <span className="pointer-events-none absolute inset-x-0 bottom-0 h-8 bg-gradient-to-t from-[#0B0B0E] to-transparent" />
                          </div>
                        </div>
                      ) : tab === 'code' ? (
                        <div className="h-full overflow-hidden">
                          <CodeBlock
                            code={CODE}
                            language="tsx"
                            showCopy={false}
                            maxHeight={2000}
                            className="rounded-none border-0"
                          />
                        </div>
                      ) : tab === 'usage' ? (
                        <div className="space-y-1.5 p-3 text-[10px] text-zinc-400">
                          {[
                            ['Requests', '128'],
                            ['Input tokens', '48.2k'],
                            ['Output tokens', '12.7k'],
                            ['Cost', '$0.00'],
                          ].map(([label, value]) => (
                            <div
                              key={label}
                              className="flex items-center justify-between rounded-md border border-white/[0.07] px-2 py-1.5"
                            >
                              <span>{label}</span>
                              <span className="text-zinc-200">{value}</span>
                            </div>
                          ))}
                        </div>
                      ) : done ? (
                        <RenderedSite />
                      ) : (
                        <div className="flex h-full flex-col items-center justify-center px-6 text-center">
                          <Image
                            src="/exelyn-icon.svg"
                            alt=""
                            width={56}
                            height={56}
                            className="h-14 w-14 opacity-90"
                          />
                          <div className="mt-4 text-[15px] font-bold text-zinc-100">Preview Not Running</div>
                          <div className="mt-1.5 max-w-[280px] text-[10px] leading-relaxed text-zinc-400">
                            Start your development server to see live changes
                          </div>
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
      <style jsx>{`
        @keyframes demo-in {
          from {
            opacity: 0;
            transform: translateY(4px);
          }
          to {
            opacity: 1;
            transform: translateY(0);
          }
        }
        @keyframes demo-rise {
          from {
            opacity: 0;
            transform: translateY(8px);
          }
          to {
            opacity: 1;
            transform: translateY(0);
          }
        }
      `}</style>
    </div>
  );
}

export default WorkspaceDemo;
