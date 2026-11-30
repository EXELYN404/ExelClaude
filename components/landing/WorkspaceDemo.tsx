'use client';

import { useEffect, useState } from 'react';
import {
  Bot,
  Check,
  ChevronDown,
  FilePlus2,
  FolderOpen,
  MessageSquare,
  Paperclip,
  SendHorizontal,
  Terminal as TerminalIcon,
} from 'lucide-react';
import { FaChartLine, FaCode, FaDesktop } from 'react-icons/fa';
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
  { id: 'preview', label: 'Preview', icon: <FaDesktop size={8} /> },
  { id: 'code', label: 'Code', icon: <FaCode size={8} /> },
  { id: 'usage', label: 'Usage', icon: <FaChartLine size={8} /> },
  { id: 'terminal', label: 'Terminal', icon: <TerminalIcon size={8} /> },
];

/**
 * Scripted replay of a real workspace session. Timing only — no WebContainer,
 * no network — so the landing page stays instant.
 */
function useDemoTimeline() {
  const [prompt, setPrompt] = useState('');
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
      setPrompt(PROMPT);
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

        await type(PROMPT, setPrompt, 34);
        if (cancelled) return;
        await wait(420);

        setSent(true);
        setPrompt('');
        setTab('code');
        await wait(650);

        setShowList(true);
        await wait(750);

        setShowWrite(true);
        setTab('terminal');
        for (let i = 0; i <= CODE.length; i += 4) {
          if (cancelled) return;
          setCodeChars(i);
          await wait(16);
        }
        setCodeChars(CODE.length);
        await wait(420);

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

  return { prompt, sent, showList, showWrite, showRun, codeChars, tab, setTab, leaving, done };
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
      <div className="flex items-center gap-1.5 px-2 py-1.5">
        <ChevronDown size={9} className="shrink-0 text-zinc-500" />
        <span className="shrink-0 text-zinc-400">{icon}</span>
        <span className="shrink-0 rounded border border-white/10 bg-white/[0.06] px-1 py-px font-mono text-[7px] uppercase tracking-wide text-zinc-300">
          {name}
        </span>
        <span className="truncate text-zinc-500">{summary}</span>
        <Check size={9} className="ml-auto shrink-0 text-emerald-400" />
      </div>
      {children && <div className="border-t border-white/[0.06]">{children}</div>}
    </div>
  );
}

function MiniPreview({ animate }: { animate: boolean }) {
  return (
    <div className="h-full overflow-hidden bg-[#070709] p-1.5">
      <div
        className={`flex h-full flex-col rounded-md border border-white/[0.07] bg-gradient-to-b from-white/[0.05] to-transparent p-2 ${
          animate ? 'animate-[demo-rise_420ms_ease-out]' : 'opacity-0'
        }`}
      >
        <div className="flex items-center justify-between">
          <span className="flex items-center gap-1 font-semibold text-zinc-100">
            <span className="h-1.5 w-1.5 rounded-full bg-white" /> Nebula
          </span>
          <span className="rounded-full bg-white px-1.5 py-0.5 text-[6px] font-medium text-black">
            Mulai gratis
          </span>
        </div>
        <div className="mt-3 space-y-1">
          <div className="text-[11px] font-semibold leading-tight text-white">Ship faster with Nebula</div>
          <div className="text-[7px] leading-relaxed text-zinc-400">
            Deploy in seconds, scale without thinking about servers.
          </div>
          <div className="flex gap-1 pt-1">
            <span className="rounded bg-white px-1.5 py-0.5 text-[6px] font-medium text-black">Get started</span>
            <span className="rounded border border-white/15 px-1.5 py-0.5 text-[6px] text-zinc-300">Docs</span>
          </div>
        </div>
        <div className="mt-3 grid grid-cols-3 gap-1">
          {['Deploy', 'Scale', 'Observe'].map((label) => (
            <div key={label} className="rounded border border-white/[0.07] bg-white/[0.03] p-1">
              <div className="mb-1 h-1 w-3 rounded-full bg-white/30" />
              <div className="text-[6px] text-zinc-400">{label}</div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

export function WorkspaceDemo() {
  const { prompt, sent, showList, showWrite, showRun, codeChars, tab, setTab, leaving, done } = useDemoTimeline();

  return (
    <div className="mx-auto w-full max-w-[380px]">
      <div className="relative rounded-[30px] border border-white/10 bg-gradient-to-b from-white/[0.07] to-white/[0.02] p-1.5 shadow-[0_50px_120px_-40px_rgba(0,0,0,0.95)]">
        <div className="pointer-events-none absolute inset-x-8 -top-6 h-16 rounded-full bg-white/10 blur-2xl" />
        <div
          className={`relative aspect-[9/16] overflow-hidden rounded-[24px] border border-white/[0.07] bg-[#070709] text-[9px] transition-opacity duration-500 ${
            leaving ? 'opacity-0' : 'opacity-100'
          }`}
        >
          <div className="flex h-full min-h-0 flex-col">
            <div className="flex shrink-0 items-center gap-1.5 border-b border-white/[0.07] px-2.5 py-2">
              <span className="text-[9px] font-semibold tracking-tight text-white">EXELYN AI</span>
              <span className="h-2.5 w-px bg-white/10" />
              <span className="truncate text-zinc-400">saas-landing</span>
              <span className="ml-auto flex h-4 w-4 items-center justify-center rounded-full border border-white/15 bg-white/[0.06] text-[6px] font-medium text-zinc-300">
                EX
              </span>
            </div>

            <div className="flex min-h-0 flex-1 flex-col justify-end gap-1.5 overflow-hidden px-2 py-2">
              {sent && (
                <div className="ml-auto max-w-[85%] animate-[demo-in_240ms_ease-out] rounded-lg bg-zinc-800/80 px-2 py-1.5 text-zinc-100">
                  {PROMPT}
                </div>
              )}

              <ToolCard visible={showList} icon={<FolderOpen size={9} />} name="LIST FILES" summary="project root" />

              <ToolCard
                visible={showWrite}
                icon={<FilePlus2 size={9} />}
                name="WRITE FILE"
                summary={`Wrote ${FILE}`}
              >
                <div className="relative max-h-[96px] overflow-hidden">
                  <CodeBlock
                    code={CODE}
                    language="tsx"
                    visibleChars={codeChars}
                    showCopy={false}
                    maxHeight={96}
                    className="rounded-none border-0"
                  />
                  <span className="pointer-events-none absolute inset-x-0 bottom-0 h-5 bg-gradient-to-t from-[#0B0B0E] to-transparent" />
                </div>
              </ToolCard>

              <ToolCard
                visible={showRun}
                icon={<TerminalIcon size={9} />}
                name="RUN COMMAND"
                summary="npm run dev"
              >
                <div className="space-y-0.5 bg-black/50 px-2 py-1.5 font-mono text-[7px] leading-relaxed text-zinc-400">
                  <div>
                    <span className="text-zinc-500">$</span> npm run dev
                  </div>
                  <div className="text-emerald-400">ready in 1.2s</div>
                  <div className="text-zinc-500">localhost:3000</div>
                </div>
              </ToolCard>

              {done && (
                <div className="animate-[demo-in_300ms_ease-out] text-zinc-300">
                  Landing page siap. Preview sudah berjalan di panel kanan.
                </div>
              )}
            </div>

            <div className="shrink-0 px-2 pb-2">
              <div className="rounded-xl border border-white/10 bg-[#0B0B0E] p-1.5">
                <div className="flex min-h-[26px] items-start gap-1 px-1 text-zinc-300">
                  {prompt ? (
                    <span className="break-words">
                      {prompt}
                      <span className="ml-px inline-block h-2.5 w-px animate-pulse bg-zinc-200 align-middle" />
                    </span>
                  ) : (
                    <span className="text-zinc-500">Ask EXELYN AI...</span>
                  )}
                </div>
                <div className="mt-1.5 flex items-center gap-1">
                  <div className="flex items-center rounded-full border border-white/10 bg-white/[0.06] p-0.5">
                    <span className="flex items-center gap-0.5 rounded-full bg-zinc-700 px-1.5 py-0.5 text-[7px] font-medium text-zinc-100">
                      <Bot size={7} /> Agent
                    </span>
                    <span className="flex items-center gap-0.5 rounded-full px-1.5 py-0.5 text-[7px] font-medium text-zinc-400">
                      <MessageSquare size={7} /> Chat
                    </span>
                  </div>
                  <Paperclip size={9} className="ml-auto text-zinc-500" />
                  <span className="flex items-center gap-0.5 rounded-md border border-white/10 bg-white/[0.04] px-1 py-0.5 text-[7px] text-zinc-300">
                    EXELYN Auto-Free <ChevronDown size={6} />
                  </span>
                  <span className="flex h-4 w-4 items-center justify-center rounded-full bg-white/90 text-black">
                    <SendHorizontal size={8} />
                  </span>
                </div>
              </div>
            </div>

            <div className="flex h-[44%] shrink-0 flex-col border-t border-white/10">
              <div className="flex shrink-0 items-center gap-1 border-b border-white/10 px-2 py-1.5">
                <div className="flex items-center rounded-md border border-white/10 bg-white/[0.04] p-0.5">
                  {TABS.map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      tabIndex={-1}
                      aria-pressed={tab === item.id}
                      onClick={() => setTab(item.id)}
                      className={`flex items-center gap-0.5 rounded px-1.5 py-0.5 text-[7px] font-medium transition-colors ${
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
              </div>
              <div className="min-h-0 flex-1 overflow-hidden">
                {tab === 'terminal' ? (
                  <div className="flex h-full flex-col bg-[#070709]">
                    <div className="flex shrink-0 items-center gap-1 border-b border-white/[0.06] px-2 py-1 font-mono text-[7px] text-zinc-400">
                      <FilePlus2 size={7} className="text-emerald-300" />
                      <span className="truncate">{FILE}</span>
                      <span className="shrink-0 rounded border border-white/10 bg-white/5 px-1 text-[6px] uppercase text-zinc-400">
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
                      <span className="pointer-events-none absolute inset-x-0 bottom-0 h-6 bg-gradient-to-t from-[#070709] to-transparent" />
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
                  <div className="space-y-1 p-2 text-zinc-400">
                    {[
                      ['Requests', '128'],
                      ['Input tokens', '48.2k'],
                      ['Output tokens', '12.7k'],
                    ].map(([label, value]) => (
                      <div
                        key={label}
                        className="flex items-center justify-between rounded border border-white/[0.07] px-1.5 py-1"
                      >
                        <span>{label}</span>
                        <span className="text-zinc-200">{value}</span>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="h-full">
                    {done ? (
                      <MiniPreview animate />
                    ) : (
                      <div className="flex h-full items-center justify-center text-[8px] text-zinc-600">
                        Preview menunggu build selesai…
                      </div>
                    )}
                  </div>
                )}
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
