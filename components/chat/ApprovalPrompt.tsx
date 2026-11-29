'use client';

import { useCallback, useEffect, useState } from 'react';
import { Check, ShieldAlert, X } from 'lucide-react';

interface PendingApproval {
  id: string;
  tool: string;
  summary: string;
  expiresAt: string;
  createdAt: string;
}

interface ApprovalPromptProps {
  projectId: string;
  /** Polls only while a turn is running; a finished turn leaves no pending card. */
  active: boolean;
}

export default function ApprovalPrompt({ projectId, active }: ApprovalPromptProps) {
  const [approvals, setApprovals] = useState<PendingApproval[]>([]);
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const response = await fetch(`/api/chat/${projectId}/approvals`, { cache: 'no-store' });
      if (!response.ok) return;
      const payload = await response.json();
      setApprovals(Array.isArray(payload?.data?.approvals) ? payload.data.approvals : []);
    } catch {
      // keep the previous list on transient failures
    }
  }, [projectId]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    // Approvals only exist while a turn runs, so poll only then: every request
    // costs a database connection and the pool is small (5 per instance).
    if (!active) return;
    const timer = setInterval(() => {
      void load();
    }, 3000);
    return () => clearInterval(timer);
  }, [active, load]);

  const decide = async (id: string, decision: 'approve' | 'reject') => {
    setBusy(id);
    setApprovals((previous) => previous.filter((item) => item.id !== id));
    try {
      await fetch(`/api/chat/${projectId}/approvals/${id}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ decision }),
      });
    } finally {
      setBusy(null);
      void load();
    }
  };

  if (approvals.length === 0) return null;

  const [current, ...queued] = approvals;

  return (
    <div className="mx-auto w-full max-w-3xl px-1">
      <div className="flex items-start gap-3 rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-2.5">
        <ShieldAlert size={16} className="mt-0.5 shrink-0 text-amber-400" />
        <div className="min-w-0 flex-1">
          <p className="text-[13px] font-medium text-zinc-100">Agent meminta izin</p>
          <p className="truncate text-xs text-zinc-400" title={current.summary}>
            {current.summary}
          </p>
          {queued.length > 0 && (
            <p className="mt-0.5 text-[11px] text-zinc-500">+{queued.length} permintaan lain menunggu</p>
          )}
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          <button
            type="button"
            onClick={() => decide(current.id, 'reject')}
            disabled={busy === current.id}
            className="flex h-7 items-center gap-1 rounded-md border border-white/10 px-2 text-xs text-zinc-300 hover:bg-white/[0.06] disabled:opacity-50"
          >
            <X size={12} />
            Tolak
          </button>
          <button
            type="button"
            onClick={() => decide(current.id, 'approve')}
            disabled={busy === current.id}
            className="flex h-7 items-center gap-1 rounded-md bg-amber-500 px-2 text-xs font-medium text-black hover:bg-amber-400 disabled:opacity-50"
          >
            <Check size={12} />
            Setujui
          </button>
        </div>
      </div>
    </div>
  );
}
