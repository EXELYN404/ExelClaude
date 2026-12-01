'use client';

import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Brain, ChevronDown, Loader2 } from 'lucide-react';
import { useTranslation } from '@/contexts/I18nContext';

interface ThinkingSectionProps {
  content: string;
  /** True while the block is still being written by the model. */
  isStreaming?: boolean;
  isExpanded?: boolean;
}

function formatDuration(ms: number): string {
  return `${Math.max(1, Math.round(ms / 1000))}s`;
}

export default function ThinkingSection({
  content,
  isStreaming = false,
  isExpanded: initialExpanded = false,
}: ThinkingSectionProps) {
  const [isExpanded, setIsExpanded] = useState(initialExpanded);
  const startedAt = useRef<number>(Date.now());
  const [finishedAt, setFinishedAt] = useState<number | null>(null);

  useEffect(() => {
    if (isStreaming) {
      startedAt.current = Date.now();
      setFinishedAt(null);
    } else {
      setFinishedAt((previous) => previous ?? Date.now());
    }
  }, [isStreaming]);

  const { t } = useTranslation();
  const label = isStreaming
    ? t('agent.thinking')
    : `${t('agent.thought')} · ${formatDuration((finishedAt ?? Date.now()) - startedAt.current)}`;

  return (
    <div className="my-2 overflow-hidden rounded-lg border border-white/10 bg-white/[0.02]">
      <button
        type="button"
        onClick={() => setIsExpanded((value) => !value)}
        aria-expanded={isExpanded}
        className="flex w-full items-center gap-2 px-3 py-2 text-left text-xs text-zinc-400 transition-colors hover:bg-white/[0.04] hover:text-zinc-200"
      >
        {isStreaming ? (
          <Loader2 size={12} className="shrink-0 animate-spin" />
        ) : (
          <Brain size={12} className="shrink-0 text-zinc-500" />
        )}
        <span className={`italic ${isStreaming ? 'animate-pulse' : ''}`}>{label}</span>
        <ChevronDown size={12} className={`ml-auto shrink-0 transition-transform ${isExpanded ? 'rotate-180' : ''}`} />
      </button>

      <AnimatePresence initial={false}>
        {isExpanded && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.18 }}
            className="overflow-hidden"
          >
            <div className="border-t border-white/[0.06] px-3 py-2 text-xs leading-relaxed whitespace-pre-wrap text-zinc-400">
              {content}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
