import React from 'react';
import { Img, staticFile } from 'remotion';
import {
  BarChart3,
  BookOpen,
  Bot,
  Brain,
  Check,
  ChevronDown,
  ChevronRight,
  CircleDot,
  Code2,
  Download,
  FileCode2,
  FilePlus2,
  FileText,
  FolderTree,
  Github,
  Image as ImageIcon,
  KeyRound,
  ListChecks,
  Loader2,
  MessageSquare,
  MessageSquarePlus,
  Monitor,
  PanelLeftClose,
  Play,
  RefreshCw,
  Search,
  SendHorizontal,
  Settings2,
  SlidersHorizontal,
  Sparkles,
  Square,
  Terminal,
  TerminalSquare,
  Wand2,
} from 'lucide-react';
import { COLORS, FONT_MONO, FONT_SANS, SYNTAX } from '../theme';
import { PROMPT, UI } from '../layout';
import { PreviewSite } from './PreviewSite';

export type Tab = 'preview' | 'code' | 'usage' | 'terminal';

export interface AppState {
  promptText: string;
  sent: boolean;
  thinkingVisible: boolean;
  thinkingProgress: number;
  thinkingExpanded: boolean;
  toolCards: number;
  activeTab: Tab;
  codeChars: number;
  terminalLines: number;
  previewVisible: boolean;
  previewProgress: number;
  running: boolean;
  agentMessageChars: number;
}

/* ------------------------------------------------------------------ code view */

type Token = { t: string; c: string };

const KEYWORDS = new Set([
  'import', 'from', 'export', 'default', 'function', 'const', 'let', 'return',
  'if', 'else', 'type', 'interface', 'as', 'new', 'await', 'async', 'true',
  'false', 'null', 'undefined',
]);

function tokenize(line: string): Token[] {
  const out: Token[] = [];
  let i = 0;
  const push = (t: string, c: string) => out.push({ t, c });
  while (i < line.length) {
    const rest = line.slice(i);
    const comment = rest.match(/^(\/\/.*|\/\*.*)/);
    if (comment) { push(comment[0], SYNTAX.comment); i += comment[0].length; continue; }
    const str = rest.match(/^("[^"]*"|'[^']*'|`[^`]*`)/);
    if (str) { push(str[0], SYNTAX.string); i += str[0].length; continue; }
    const jsxClose = rest.match(/^<\/?[A-Za-z][\w.]*/);
    if (jsxClose) { push(jsxClose[0], SYNTAX.tag); i += jsxClose[0].length; continue; }
    const num = rest.match(/^\d+(\.\d+)?/);
    if (num) { push(num[0], SYNTAX.number); i += num[0].length; continue; }
    const word = rest.match(/^[A-Za-z_$][\w$]*/);
    if (word) {
      const w = word[0];
      const after = rest.slice(w.length);
      if (KEYWORDS.has(w)) push(w, SYNTAX.keyword);
      else if (/^[A-Z]/.test(w)) push(w, SYNTAX.type);
      else if (/^\s*\(/.test(after)) push(w, SYNTAX.fn);
      else push(w, SYNTAX.plain);
      i += w.length;
      continue;
    }
    const punct = rest.match(/^[{}()[\].,;:=<>+\-*/!?&|]+/);
    if (punct) { push(punct[0], SYNTAX.punct); i += punct[0].length; continue; }
    push(line[i], SYNTAX.plain);
    i += 1;
  }
  return out;
}

const CODE = `import { Nav } from '@/components/Nav';
import { Hero } from '@/components/Hero';
import { Features } from '@/components/Features';
import { CTA } from '@/components/CTA';

export const metadata = {
  title: 'EXELYN AI — Build with AI',
  description: 'SaaS landing page, dark liquid glass',
};

export default function Page() {
  return (
    <main className="relative min-h-screen overflow-hidden bg-[#07070a]">
      <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(60%_40%_at_50%_0%,rgba(139,92,246,0.28),transparent)]" />
      <Nav />
      <Hero />
      <Features />
      <CTA />
      <Footer />
    </main>
  );
}

function Footer() {
  return (
    <footer className="mx-auto flex max-w-6xl items-center justify-between px-6 py-14">
      <Logo />
      <span className="text-xs text-zinc-500">© 2026 EXELYN AI</span>
    </footer>
  );
}`.split('\n');

const CODE_TOKENS = CODE.map(tokenize);
export const CODE_TOTAL = CODE.join('\n').length;

function CodeView({ chars }: { chars: number }) {
  let remaining = chars;
  return (
    <div style={{ display: 'flex', height: '100%', fontFamily: FONT_MONO, fontSize: 12.5 }}>
      <div style={{ width: 186, borderRight: `1px solid ${COLORS.border}`, padding: '10px 0', color: COLORS.textDim }}>
        <div style={{ padding: '0 12px 8px', fontSize: 10, letterSpacing: 1.2, color: COLORS.textFaint }}>EXPLORER</div>
        {[
          { label: 'app', folder: true, depth: 0 },
          { label: 'page.tsx', active: true, depth: 1 },
          { label: 'globals.css', depth: 1 },
          { label: 'components', folder: true, depth: 0 },
          { label: 'Hero.tsx', depth: 1 },
          { label: 'Features.tsx', depth: 1 },
          { label: 'CTA.tsx', depth: 1 },
          { label: 'Nav.tsx', depth: 1 },
          { label: 'package.json', depth: 0 },
        ].map((item) => (
          <div
            key={item.label}
            style={{
              display: 'flex', alignItems: 'center', gap: 6,
              height: 24, paddingLeft: 12 + item.depth * 14, paddingRight: 8,
              background: item.active ? 'rgba(255,255,255,0.06)' : 'transparent',
              color: item.active ? COLORS.text : COLORS.textDim,
              fontSize: 11.5,
            }}
          >
            {item.folder ? <FolderTree size={12} color={COLORS.textFaint} /> : <FileCode2 size={12} color={item.active ? COLORS.blue : COLORS.textFaint} />}
            <span>{item.label}</span>
          </div>
        ))}
      </div>
      <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, height: 34, padding: '0 12px', borderBottom: `1px solid ${COLORS.border}`, fontSize: 11.5, color: COLORS.textDim }}>
          <FileCode2 size={12} color={COLORS.blue} />
          <span style={{ color: COLORS.text }}>app/page.tsx</span>
          <span style={{ marginLeft: 'auto', display: 'flex', alignItems: 'center', gap: 5, color: COLORS.emerald }}>
            <Check size={11} /> saved
          </span>
        </div>
        <div style={{ padding: '10px 0', overflow: 'hidden' }}>
          {CODE_TOKENS.map((line, idx) => {
            const lineLen = CODE[idx].length + 1;
            const visible = Math.max(0, Math.min(lineLen, remaining));
            remaining -= lineLen;
            return (
              <div key={idx} style={{ display: 'flex', height: 19 }}>
                <span style={{ width: 38, textAlign: 'right', paddingRight: 10, color: '#3f3f46', fontSize: 11 }}>{idx + 1}</span>
                <span style={{ whiteSpace: 'pre' }}>
                  {line.map((tok, k) => {
                    const start = line.slice(0, k).reduce((a, b) => a + b.t.length, 0);
                    if (start >= visible) return null;
                    const text = visible - start >= tok.t.length ? tok.t : tok.t.slice(0, visible - start);
                    return <span key={k} style={{ color: tok.c }}>{text}</span>;
                  })}
                </span>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ terminal */

const TERMINAL: { text: string; color: string }[] = [
  { text: '$ npm install lucide-react', color: COLORS.text },
  { text: 'added 1 package in 2s', color: COLORS.textDim },
  { text: '$ npm run dev', color: COLORS.text },
  { text: '▲ Next.js 15.5.6 (Turbopack)', color: COLORS.textDim },
  { text: '- Local:        http://localhost:3000', color: COLORS.cyan },
  { text: '✓ Ready in 1.8s', color: COLORS.emerald },
  { text: '✓ Compiled / in 640ms', color: COLORS.emerald },
  { text: '✓ Compiled /components/Hero in 210ms', color: COLORS.emerald },
  { text: 'GET / 200 in 38ms', color: COLORS.textDim },
  { text: '✓ Compiled /components/Features in 180ms', color: COLORS.emerald },
  { text: 'GET / 200 in 21ms', color: COLORS.textDim },
  { text: '✓ Compiled /components/CTA in 96ms', color: COLORS.emerald },
];

function TerminalView({ lines }: { lines: number }) {
  return (
    <div style={{ height: '100%', background: '#08080A', padding: '14px 16px', fontFamily: FONT_MONO, fontSize: 12.5, lineHeight: '22px' }}>
      {TERMINAL.slice(0, Math.floor(lines)).map((line, i) => (
        <div key={i} style={{ color: line.color, whiteSpace: 'pre' }}>{line.text}</div>
      ))}
      {lines % 1 > 0 && lines < TERMINAL.length && (
        <div style={{ color: COLORS.textFaint }}>
          {TERMINAL[Math.floor(lines)].text.slice(0, Math.floor((lines % 1) * TERMINAL[Math.floor(lines)].text.length))}
        </div>
      )}
      <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginTop: 6 }}>
        <span style={{ color: COLORS.green }}>➜</span>
        <span style={{ width: 8, height: 15, background: 'rgba(255,255,255,0.7)', display: 'inline-block' }} />
      </div>
    </div>
  );
}

/* --------------------------------------------------------------------- usage */

function UsageView() {
  const bars = [38, 62, 45, 78, 56, 88, 71];
  return (
    <div style={{ padding: 22, display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div style={{ fontSize: 13, color: COLORS.textDim }}>Usage · 30 hari terakhir</div>
      <div style={{ display: 'flex', gap: 12 }}>
        {[
          { label: 'Tokens', value: '1.24M' },
          { label: 'Requests', value: '348' },
          { label: 'Biaya', value: '$0.00' },
        ].map((s) => (
          <div key={s.label} style={{ flex: 1, border: `1px solid ${COLORS.border}`, background: 'rgba(255,255,255,0.03)', borderRadius: 12, padding: '12px 14px' }}>
            <div style={{ fontSize: 11, color: COLORS.textFaint, textTransform: 'uppercase', letterSpacing: 1 }}>{s.label}</div>
            <div style={{ fontSize: 22, fontWeight: 600, color: COLORS.text, marginTop: 4 }}>{s.value}</div>
          </div>
        ))}
      </div>
      <div style={{ border: `1px solid ${COLORS.border}`, background: 'rgba(255,255,255,0.02)', borderRadius: 12, padding: 16, height: 220, display: 'flex', alignItems: 'flex-end', gap: 14 }}>
        {bars.map((h, i) => (
          <div key={i} style={{ flex: 1, display: 'flex', flexDirection: 'column', justifyContent: 'flex-end', gap: 6 }}>
            <div style={{ height: `${h}%`, borderRadius: 6, background: 'linear-gradient(180deg, rgba(196,181,253,0.85), rgba(139,92,246,0.25))' }} />
            <div style={{ fontSize: 10, color: COLORS.textFaint, textAlign: 'center' }}>{['S', 'S', 'R', 'K', 'J', 'S', 'M'][i]}</div>
          </div>
        ))}
      </div>
    </div>
  );
}

/* ---------------------------------------------------------------- tool cards */

const TOOL_CARDS = [
  { tool: 'write_file', label: 'app/page.tsx', badge: COLORS.emerald, border: 'rgba(52,211,153,0.3)', bg: 'rgba(52,211,153,0.10)' },
  { tool: 'write_file', label: 'components/Hero.tsx', badge: COLORS.emerald, border: 'rgba(52,211,153,0.3)', bg: 'rgba(52,211,153,0.10)' },
  { tool: 'run_command', label: 'npm run dev', badge: COLORS.text, border: 'rgba(113,113,122,0.4)', bg: 'rgba(39,39,42,0.8)' },
];

function ToolCard({ index, card }: { index: number; card: (typeof TOOL_CARDS)[number] }) {
  return (
    <div style={{ marginTop: 6, borderRadius: 8, border: '1px solid #27272a', background: 'rgba(24,24,27,0.6)', overflow: 'hidden' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '6px 10px' }}>
        <ChevronRight size={13} color={COLORS.textFaint} />
        {index === 2 ? <TerminalSquare size={13} color={COLORS.textDim} /> : <FilePlus2 size={13} color={COLORS.emerald} />}
        <span style={{ border: `1px solid ${card.border}`, background: card.bg, color: card.badge, borderRadius: 4, padding: '1px 6px', fontSize: 10, fontWeight: 500, textTransform: 'uppercase' }}>
          {card.tool.replace('_', ' ')}
        </span>
        <span style={{ fontFamily: FONT_MONO, fontSize: 12, color: COLORS.textDim }}>{card.label}</span>
        <span style={{ marginLeft: 'auto', display: 'flex', alignItems: 'center', gap: 5, fontSize: 10, color: COLORS.textFaint }}>
          {index === 2 ? <span style={{ color: COLORS.emerald }}>exit 0</span> : <Check size={11} color={COLORS.emerald} />}
        </span>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------- sidebar */

function NavRow({ icon: Icon, label }: { icon: React.ComponentType<{ size?: number; color?: string }>; label: string }) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 9, height: 30, padding: '0 10px', borderRadius: 8, color: COLORS.textDim, fontSize: 12.5 }}>
      <Icon size={14} color={COLORS.textFaint} />
      <span>{label}</span>
    </div>
  );
}

function Sidebar() {
  return (
    <aside style={{ width: 240, flexShrink: 0, borderRight: `1px solid ${COLORS.border}`, background: COLORS.panelAlt, display: 'flex', flexDirection: 'column', paddingTop: 12 }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '0 12px 8px' }}>
        <span style={{ fontSize: 10, letterSpacing: 1.4, color: COLORS.textFaint, fontWeight: 500 }}>CONVERSATIONS</span>
        <PanelLeftClose size={13} color={COLORS.textFaint} />
      </div>
      <div style={{ margin: '0 12px 10px', height: 34, borderRadius: 8, border: `1px solid ${COLORS.border}`, background: 'rgba(255,255,255,0.04)', display: 'flex', alignItems: 'center', gap: 8, padding: '0 10px', color: COLORS.textDim, fontSize: 12.5 }}>
        <MessageSquarePlus size={13} />
        <span>New chat</span>
      </div>
      <div style={{ margin: '0 8px', display: 'flex', alignItems: 'center', gap: 8, height: 34, padding: '0 10px', borderRadius: 8, background: 'rgba(255,255,255,0.06)', color: COLORS.text, fontSize: 12.5 }}>
        <span style={{ width: 6, height: 6, borderRadius: 3, background: COLORS.green }} />
        <span style={{ flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>Landing page SaaS</span>
        <span style={{ fontSize: 10, color: COLORS.textFaint }}>now</span>
      </div>
      <div style={{ flex: 1 }} />
      <div style={{ padding: '0 12px 6px', fontSize: 10, letterSpacing: 1.4, color: COLORS.textFaint, fontWeight: 500 }}>NAVIGATION</div>
      <div style={{ padding: '0 6px 14px', display: 'flex', flexDirection: 'column', gap: 1 }}>
        <NavRow icon={Bot} label="Models" />
        <NavRow icon={KeyRound} label="Keys" />
        <NavRow icon={SlidersHorizontal} label="Environment" />
        <NavRow icon={BookOpen} label="Knowledge" />
        <NavRow icon={Settings2} label="Settings" />
        <NavRow icon={BarChart3} label="Usage" />
      </div>
    </aside>
  );
}

/* ------------------------------------------------------------------ composer */

function Composer({ state }: { state: AppState }) {
  const caret = state.promptText.length > 0;
  return (
    <div style={{ padding: '0 12px 8px', marginBottom: 40 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 6, padding: '0 4px' }}>
        {state.running && (
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, borderRadius: 999, border: `1px solid ${COLORS.border}`, background: 'rgba(255,255,255,0.04)', padding: '3px 9px', fontSize: 10.5, color: COLORS.textDim }}>
            <Loader2 size={10} style={{ animation: 'none' }} color={COLORS.blue} />
            <span>Agent aktif · menulis kode</span>
          </div>
        )}
      </div>
      <div
        style={{
          borderRadius: 16,
          border: `1px solid ${state.promptText.length > 0 && !state.sent ? 'rgba(255,255,255,0.28)' : COLORS.borderStrong}`,
          background: COLORS.panel,
          boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.12), 0 24px 60px -32px rgba(0,0,0,0.9)',
          padding: '10px 12px 9px',
          display: 'flex',
          flexDirection: 'column',
          gap: 7,
        }}
      >
        <div style={{ minHeight: 44, fontSize: 13.5, lineHeight: '20px', color: COLORS.text, padding: '1px 4px', display: 'flex', flexWrap: 'wrap', alignItems: 'flex-start' }}>
          {state.promptText ? <span>{state.promptText}</span> : <span style={{ color: COLORS.textFaint }}>Ask EXELYN AI...</span>}
          {caret && !state.sent && (
            <span style={{ display: 'inline-block', width: 1.6, height: 15, background: COLORS.text, marginLeft: 1, marginTop: 2 }} />
          )}
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <div style={{ display: 'flex', alignItems: 'center', borderRadius: 999, border: `1px solid ${COLORS.border}`, background: 'rgba(255,255,255,0.06)', padding: 2 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 5, borderRadius: 999, background: '#3f3f46', padding: '3px 9px', fontSize: 11, fontWeight: 500, color: COLORS.text }}>
              <Bot size={11} />
              <span>Agent</span>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 5, borderRadius: 999, padding: '3px 9px', fontSize: 11, fontWeight: 500, color: COLORS.textDim }}>
              <MessageSquare size={11} />
              <span>Chat</span>
            </div>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 5, borderRadius: 999, border: '1px solid #52525b', background: '#27272a', padding: '3px 9px', fontSize: 11, fontWeight: 500, color: '#ffffff' }}>
            <Brain size={11} />
            <span>Think</span>
          </div>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <div style={{ width: 28, height: 28, borderRadius: 14, display: 'flex', alignItems: 'center', justifyContent: 'center', color: COLORS.textFaint }}>
            <ImageIcon size={14} />
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, height: 30, maxWidth: 240, borderRadius: 999, border: `1px solid ${COLORS.border}`, background: 'rgba(255,255,255,0.04)', padding: '0 10px', fontSize: 11.5, color: COLORS.textDim }}>
            <Sparkles size={11} color={COLORS.violet} />
            <span style={{ flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', color: COLORS.text }}>EXELYN Auto-Free</span>
            <ChevronDown size={12} color={COLORS.textFaint} />
          </div>
          <div style={{ flex: 1 }} />
          {state.running ? (
            <div style={{ width: 28, height: 28, borderRadius: 14, background: '#3f3f46', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              <Square size={11} color="#ffffff" fill="#ffffff" />
            </div>
          ) : (
            <div
              style={{
                width: 28, height: 28, borderRadius: 14,
                background: state.promptText.length > 0 ? '#ffffff' : 'rgba(255,255,255,0.35)',
                display: 'flex', alignItems: 'center', justifyContent: 'center',
              }}
            >
              <SendHorizontal size={14} color="#09090b" />
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------- chat log */

function ChatLog({ state }: { state: AppState }) {
  const thinkingLines = [
    'Merancang struktur landing page SaaS dengan gaya **dark liquid glass**.',
    '- Menyiapkan Next.js App Router + token warna gelap',
    '- Menyusun hero, grid fitur, CTA, dan footer kaca',
    '- Menambahkan glow radial, blur, dan gradien halus',
  ];
  const visibleThinking = Math.floor(state.thinkingProgress * thinkingLines.length);
  return (
    <div style={{ flex: 1, minHeight: 0, padding: '18px 30px 6px', display: 'flex', flexDirection: 'column', gap: 10, overflow: 'hidden' }}>
      {state.sent && (
        <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
          <div style={{ maxWidth: '86%', background: '#27272a', borderRadius: 8, padding: '10px 14px', fontSize: 13, lineHeight: '20px', color: COLORS.text }}>
            {PROMPT}
          </div>
        </div>
      )}
      {state.thinkingVisible && (
        <div style={{ fontSize: 12.5, color: COLORS.textDim, lineHeight: '19px' }}>
          <div style={{ fontStyle: 'italic' }}>
            <span>Thinking: </span>
            <span>{thinkingLines[0].replace(/\*\*/g, '')}</span>
            {!state.thinkingExpanded && <ChevronRight size={11} style={{ display: 'inline', marginLeft: 4 }} color={COLORS.textFaint} />}
          </div>
          {state.thinkingExpanded && (
            <div style={{ marginTop: 6, fontStyle: 'italic', display: 'flex', flexDirection: 'column', gap: 2 }}>
              {thinkingLines.slice(1, visibleThinking + 1).map((line, i) => (
                <div key={i} style={{ opacity: 0.9 }}>{line}</div>
              ))}
            </div>
          )}
        </div>
      )}
      {TOOL_CARDS.slice(0, state.toolCards).map((card, i) => (
        <ToolCard key={i} index={i} card={card} />
      ))}
      {state.toolCards >= 2 && (
        <div style={{ marginTop: 4, borderRadius: 8, border: '1px solid rgba(167,139,250,0.2)', background: 'rgba(24,24,27,0.7)', padding: '8px 10px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 10.5, fontWeight: 500, textTransform: 'uppercase', letterSpacing: 0.6, color: '#c4b5fd', marginBottom: 5 }}>
            <ListChecks size={12} /> Task list
          </div>
          {['Scaffold halaman landing', 'Hero + fitur glass', 'Preview berjalan'].map((task, i) => (
            <div key={task} style={{ display: 'flex', alignItems: 'center', gap: 7, fontSize: 11.5, color: i < state.toolCards - 1 ? COLORS.textFaint : COLORS.text }}>
              {i < state.toolCards - 1 ? <Check size={12} color="#34d399" /> : <CircleDot size={12} color={COLORS.textFaint} />}
              <span style={{ textDecoration: i < state.toolCards - 1 ? 'line-through' : 'none' }}>{task}</span>
            </div>
          ))}
        </div>
      )}
      {state.agentMessageChars > 0 && (
        <div style={{ fontSize: 13, lineHeight: '21px', color: COLORS.text, marginTop: 2 }}>
          {'Landing page siap. Gaya dark liquid glass dengan hero, fitur, dan CTA kaca sudah terpasang di app/page.tsx.'.slice(0, state.agentMessageChars)}
        </div>
      )}
    </div>
  );
}

/* ------------------------------------------------------------ workspace panel */

const TABS: { id: Tab; label: string; icon: React.ComponentType<{ size?: number; color?: string }> }[] = [
  { id: 'preview', label: 'Preview', icon: Monitor },
  { id: 'code', label: 'Code', icon: Code2 },
  { id: 'usage', label: 'Usage', icon: BarChart3 },
  { id: 'terminal', label: 'Terminal', icon: Terminal },
];

function WorkspacePanel({ state }: { state: AppState }) {
  return (
    <section style={{ flex: 1, minWidth: 0, padding: 8 }}>
      <div style={{ height: '100%', display: 'flex', flexDirection: 'column', overflow: 'hidden', borderRadius: 12, border: `1px solid ${COLORS.border}`, background: COLORS.panel }}>
        <div style={{ height: 44, flexShrink: 0, display: 'flex', alignItems: 'center', justifyContent: 'space-between', borderBottom: `1px solid ${COLORS.border}`, padding: '0 12px' }}>
          <div style={{ display: 'flex', alignItems: 'center', borderRadius: 8, border: `1px solid ${COLORS.border}`, background: 'rgba(255,255,255,0.04)', padding: 2 }}>
            {TABS.map((tab) => {
              const active = state.activeTab === tab.id;
              const Icon = tab.icon;
              return (
                <div
                  key={tab.id}
                  style={{
                    display: 'flex', alignItems: 'center', gap: 6, height: 28, padding: '0 10px', borderRadius: 6,
                    background: active ? 'rgba(255,255,255,0.10)' : 'transparent',
                    boxShadow: active ? 'inset 0 1px 0 rgba(255,255,255,0.12)' : 'none',
                    color: active ? '#ffffff' : COLORS.textDim,
                    fontSize: 11.5, fontWeight: 500,
                  }}
                >
                  <Icon size={12} />
                  <span>{tab.label}</span>
                </div>
              );
            })}
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, color: COLORS.textFaint }}>
            <span style={{ display: 'flex', alignItems: 'center', gap: 5, fontSize: 11 }}>
              <RefreshCw size={12} /> Refresh
            </span>
            <Download size={12} />
            <Settings2 size={12} />
          </div>
        </div>
        <div style={{ flex: 1, minHeight: 0, position: 'relative', overflow: 'hidden' }}>
          {state.activeTab === 'preview' && (
            <div style={{ position: 'absolute', inset: 0, background: '#08080b', overflow: 'hidden' }}>
              {state.previewVisible ? (
                <PreviewSite progress={state.previewProgress} width={694} height={782} />
              ) : (
                <div style={{ height: '100%', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 10, color: COLORS.textFaint, fontSize: 12 }}>
                  <Play size={18} />
                  <span>Preview siap dijalankan</span>
                </div>
              )}
            </div>
          )}
          {state.activeTab === 'code' && <CodeView chars={state.codeChars} />}
          {state.activeTab === 'usage' && <UsageView />}
          {state.activeTab === 'terminal' && <TerminalView lines={state.terminalLines} />}
        </div>
      </div>
    </section>
  );
}

/* ----------------------------------------------------------------------- app */

export const AppUI: React.FC<{ state: AppState }> = ({ state }) => {
  return (
    <div
      style={{
        width: UI.width,
        height: UI.height,
        background: COLORS.bg,
        display: 'flex',
        flexDirection: 'column',
        fontFamily: FONT_SANS,
        color: COLORS.text,
        overflow: 'hidden',
      }}
    >
      <header
        style={{
          height: 56, flexShrink: 0, display: 'flex', alignItems: 'center', justifyContent: 'space-between',
          borderBottom: `1px solid ${COLORS.border}`, background: 'rgba(7,7,9,0.9)', padding: '0 12px',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
          <Img src={staticFile('exelyn-logo.svg')} style={{ height: 32, width: 'auto' }} />
          <span style={{ width: 1, height: 16, background: COLORS.border }} />
          <span style={{ fontSize: 12, color: COLORS.textDim }}>exelyn-landing</span>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, height: 30, borderRadius: 8, border: `1px solid ${COLORS.border}`, background: 'rgba(255,255,255,0.04)', padding: '0 10px', fontSize: 11.5, color: COLORS.textDim }}>
            <Github size={13} />
            <span>GitHub</span>
            <ChevronDown size={11} />
          </div>
          <div style={{ width: 28, height: 28, borderRadius: 14, background: 'linear-gradient(135deg,#a78bfa,#22d3ee)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 11, fontWeight: 600, color: '#0b0b0e' }}>
            EX
          </div>
        </div>
      </header>
      <div style={{ flex: 1, minHeight: 0, display: 'flex' }}>
        <Sidebar />
        <section style={{ width: 490, flexShrink: 0, height: '100%', display: 'flex', flexDirection: 'column', borderRight: `1px solid ${COLORS.border}`, background: COLORS.panelAlt }}>
          <ChatLog state={state} />
          <Composer state={state} />
        </section>
        <WorkspacePanel state={state} />
      </div>
    </div>
  );
};
