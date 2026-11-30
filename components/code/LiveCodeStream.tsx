'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { FilePlus2, PencilLine } from 'lucide-react';
import { CodeBlock } from './CodeBlock';
import { languageFromPath } from '@/lib/utils/code-language';

interface LiveCodeStreamProps {
  path: string;
  content: string;
  action: 'write' | 'edit';
  /** Restarts the animation when a new file starts streaming. */
  streamId: string;
}

const TOTAL_DURATION_MS = 1600;
const FRAME_MS = 16;

/**
 * Types the incoming file out character by character. The whole file is
 * highlighted once and only the visible prefix is rendered, so the animation
 * never re-tokenises and stays smooth on large files.
 */
export function LiveCodeStream({ path, content, action, streamId }: LiveCodeStreamProps) {
  const [visibleChars, setVisibleChars] = useState(0);
  const frameRef = useRef<number | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  // Follow the growing code, but yield the moment the reader scrolls up.
  const pinnedRef = useRef(true);
  const language = useMemo(() => languageFromPath(path), [path]);

  useEffect(() => {
    pinnedRef.current = true;
    setVisibleChars(0);
    const total = content.length;
    if (total === 0) return;
    const perFrame = Math.max(1, Math.ceil(total / (TOTAL_DURATION_MS / FRAME_MS)));
    let shown = 0;

    const tick = () => {
      shown = Math.min(total, shown + perFrame);
      setVisibleChars(shown);
      if (shown < total) frameRef.current = requestAnimationFrame(tick);
    };
    frameRef.current = requestAnimationFrame(tick);

    return () => {
      if (frameRef.current !== null) cancelAnimationFrame(frameRef.current);
    };
  }, [content, streamId]);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el || !pinnedRef.current) return;
    el.scrollTop = el.scrollHeight;
  }, [visibleChars]);

  const progress = content.length === 0 ? 100 : Math.round((visibleChars / content.length) * 100);
  const done = visibleChars >= content.length;

  return (
    <div className="flex h-full min-h-0 flex-col bg-[#070709]">
      <div className="flex shrink-0 items-center gap-2 overflow-hidden border-b border-white/10 px-3 py-2">
        {action === 'write' ? (
          <FilePlus2 size={13} className="text-emerald-300" />
        ) : (
          <PencilLine size={13} className="text-amber-300" />
        )}
        <span className="font-mono text-[11px] text-zinc-200">{path}</span>
        <span className="rounded border border-white/10 bg-white/5 px-1.5 py-0.5 text-[10px] uppercase text-zinc-400">
          {action === 'write' ? 'writing' : 'editing'}
        </span>
        <span className="ml-auto flex items-center gap-2 text-[10px] text-zinc-500">
          <span className="h-1 w-24 overflow-hidden rounded-full bg-white/10">
            <span
              className="block h-full rounded-full bg-emerald-400/80 transition-[width] duration-100"
              style={{ width: `${progress}%` }}
            />
          </span>
          <span className="w-10 shrink-0 pr-1 text-right tabular-nums">{progress}%</span>
        </span>
      </div>
      <div
        ref={scrollRef}
        onScroll={(event) => {
          const el = event.currentTarget;
          pinnedRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < 24;
        }}
        className="min-h-0 flex-1 overflow-auto p-2"
      >
        <CodeBlock
          code={content}
          language={language}
          visibleChars={visibleChars}
          showLineNumbers
          showCopy={false}
          maxHeight={4000}
          className="border-0 bg-transparent"
        />
        {!done && <span className="ml-0.5 inline-block h-3 w-1.5 animate-pulse bg-emerald-400 align-middle" />}
      </div>
    </div>
  );
}

export default LiveCodeStream;
