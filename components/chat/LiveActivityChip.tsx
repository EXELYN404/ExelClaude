'use client';

import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Ban, CheckCircle2, Loader2, XCircle } from 'lucide-react';

export interface AgentActivity {
  state: 'running' | 'completed' | 'error' | 'cancelled';
  /** Latest real status message published by the agent run (e.g. "Running write_file…"). */
  message?: string | null;
  requestId?: string | null;
  startedAt: number;
}

interface LiveActivityChipProps {
  activity: AgentActivity | null;
  /** Activity is only surfaced for Agent/Act mode. */
  visible: boolean;
}

const COMPLETED_VISIBLE_MS = 2600;

function formatElapsed(ms: number): string {
  const totalSeconds = Math.max(0, Math.floor(ms / 1000));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return minutes > 0 ? `${minutes}m ${String(seconds).padStart(2, '0')}s` : `${seconds}s`;
}

export default function LiveActivityChip({ activity, visible }: LiveActivityChipProps) {
  const [now, setNow] = useState(() => Date.now());
  const [showSettled, setShowSettled] = useState(false);
  const settledTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const isRunning = activity?.state === 'running';

  useEffect(() => {
    if (!visible || !isRunning) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [visible, isRunning, activity?.requestId]);

  useEffect(() => {
    if (settledTimer.current) {
      clearTimeout(settledTimer.current);
      settledTimer.current = null;
    }
    if (visible && activity && activity.state !== 'running') {
      setShowSettled(true);
      settledTimer.current = setTimeout(() => setShowSettled(false), COMPLETED_VISIBLE_MS);
    } else {
      setShowSettled(false);
    }
    return () => {
      if (settledTimer.current) {
        clearTimeout(settledTimer.current);
        settledTimer.current = null;
      }
    };
  }, [visible, activity?.state, activity?.requestId]);

  const settled = activity?.state === 'cancelled' || activity?.state === 'error';
  // A finished turn needs no card: the answer itself is the receipt.
  const shouldRender = visible && Boolean(activity) && (isRunning || settled);
  const state = activity?.state ?? 'running';

  return (
    <AnimatePresence initial={false}>
      {shouldRender && (
        <motion.div
          key="live-activity"
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -4 }}
          transition={{ duration: 0.18 }}
          className="mb-1.5 flex items-center gap-2 rounded-lg border border-white/10 bg-white/[0.04] px-2.5 py-1.5 text-[11px] text-zinc-300"
          role="status"
          aria-live="polite"
        >
          {state === 'running' ? (
            <Loader2 size={12} className="shrink-0 animate-spin text-emerald-400" />
          ) : state === 'completed' ? (
            <CheckCircle2 size={12} className="shrink-0 text-emerald-400" />
          ) : state === 'cancelled' ? (
            <Ban size={12} className="shrink-0 text-amber-400" />
          ) : (
            <XCircle size={12} className="shrink-0 text-red-400" />
          )}
          {state === 'running' ? (
            <span className="flex min-w-0 flex-1 items-center gap-1 text-zinc-400">
              Berpikir
              <span className="inline-flex items-end gap-[2px] pb-[1px]" aria-hidden="true">
                {[0, 150, 300].map((delay) => (
                  <span
                    key={delay}
                    className="h-[3px] w-[3px] animate-bounce rounded-full bg-zinc-400"
                    style={{ animationDelay: `${delay}ms`, animationDuration: '900ms' }}
                  />
                ))}
              </span>
            </span>
          ) : (
            <span className="min-w-0 flex-1 truncate">
              {state === 'cancelled'
                ? activity?.message?.trim() || 'Dibatalkan'
                : activity?.message?.trim() || 'Agent berhenti karena error'}
            </span>
          )}
          {state === 'running' && activity && (
            <span className="shrink-0 font-mono text-[10px] text-zinc-500">{formatElapsed(now - activity.startedAt)}</span>
          )}
        </motion.div>
      )}
    </AnimatePresence>
  );
}
