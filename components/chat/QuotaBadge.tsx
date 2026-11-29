'use client';

import { useDailyUsage } from '@/hooks/useOpenRouterModels';

export default function QuotaBadge() {
  const { usage } = useDailyUsage();

  if (!usage) return null;

  if (usage.usingOwnKey) {
    return (
      <div className="flex items-center gap-1.5 px-1 text-[10px] text-zinc-500">
        <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
        Own OpenRouter key · no daily limit
      </div>
    );
  }

  const pct = usage.limitTokens > 0 ? Math.min(100, (usage.totalTokens / usage.limitTokens) * 100) : 0;
  const low = usage.remainingTokens < usage.limitTokens * 0.1;

  return (
    <div className="px-1">
      <div className="flex items-center justify-between text-[10px] text-zinc-500">
        <span>OpenRouter Auto-Free</span>
        <span className={low ? 'text-amber-400' : ''}>
          {usage.remainingTokens.toLocaleString()} / {usage.limitTokens.toLocaleString()} tokens left today
        </span>
      </div>
      <div className="mt-1 h-1 w-full overflow-hidden rounded-full bg-white/[0.06]">
        <div
          className={`h-full rounded-full transition-all ${low ? 'bg-amber-400' : 'bg-zinc-300'}`}
          style={{ width: `${Math.max(2, 100 - pct)}%` }}
        />
      </div>
    </div>
  );
}
