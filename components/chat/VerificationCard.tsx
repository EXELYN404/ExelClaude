'use client';

import { useState } from 'react';
import { motion } from 'framer-motion';
import { AlertTriangle, Check, ChevronDown, ChevronRight, Loader2, ShieldCheck } from 'lucide-react';
import { useTranslation } from '@/contexts/I18nContext';

export type VerificationState = 'running' | 'passed' | 'failed' | 'retrying';

export interface VerificationCardProps {
  state: VerificationState;
  command?: string | null;
  output?: string | null;
  exitCode?: number | null;
}

const STYLES: Record<VerificationState, { border: string; icon: string; text: string }> = {
  running: { border: 'border-white/12 bg-white/[0.03]', icon: 'text-zinc-400', text: 'text-zinc-200' },
  passed: { border: 'border-emerald-400/25 bg-emerald-400/[0.06]', icon: 'text-emerald-300', text: 'text-emerald-100' },
  failed: { border: 'border-amber-400/25 bg-amber-400/[0.06]', icon: 'text-amber-300', text: 'text-amber-100' },
  retrying: { border: 'border-sky-400/25 bg-sky-400/[0.06]', icon: 'text-sky-300', text: 'text-sky-100' },
};

/**
 * A single verification step of the agent's self-healing loop: which check ran,
 * whether it passed, and — collapsed by default — the errors it produced.
 */
export function VerificationCard({ state, command, output, exitCode }: VerificationCardProps) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const style = STYLES[state];
  const hasOutput = Boolean(output && output.trim());

  const label =
    state === 'passed'
      ? t('verify.passed')
      : state === 'failed'
        ? t('verify.failed')
        : state === 'retrying'
          ? t('verify.retrying')
          : t('verify.running');

  return (
    <motion.div
      initial={{ opacity: 0, y: 4 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
      className={`my-2 overflow-hidden rounded-xl border ${style.border}`}
    >
      <button
        type="button"
        onClick={() => hasOutput && setOpen((next) => !next)}
        className="flex w-full items-center gap-2.5 px-3.5 py-2.5 text-left"
        aria-expanded={hasOutput ? open : undefined}
      >
        <span className={`shrink-0 ${style.icon}`} aria-hidden="true">
          {state === 'passed' ? (
            <ShieldCheck size={15} />
          ) : state === 'failed' ? (
            <AlertTriangle size={15} />
          ) : (
            <Loader2 size={15} className="animate-spin" />
          )}
        </span>
        <span className={`text-[13px] font-medium ${style.text}`}>{label}</span>
        {command ? (
          <code className="truncate rounded-md bg-black/30 px-1.5 py-0.5 text-[11.5px] text-zinc-400">
            {command}
          </code>
        ) : null}
        {typeof exitCode === 'number' && exitCode !== 0 ? (
          <span className="ml-auto shrink-0 text-[11px] text-amber-300/80">exit {exitCode}</span>
        ) : null}
        {hasOutput ? (
          <span className="ml-auto shrink-0 text-zinc-500" aria-hidden="true">
            {open ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
          </span>
        ) : null}
      </button>

      {open && hasOutput ? (
        <pre className="max-h-64 overflow-auto border-t border-white/10 bg-black/40 px-3.5 py-3 text-[11.5px] leading-relaxed text-zinc-300">
          <code>{output}</code>
        </pre>
      ) : null}

      {state === 'passed' ? (
        <span className="sr-only">
          <Check size={0} aria-hidden="true" />
        </span>
      ) : null}
    </motion.div>
  );
}

export default VerificationCard;
