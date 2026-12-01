'use client';

import { useEffect, useState } from 'react';
import { Activity } from 'lucide-react';

interface HealthRow {
  label: string;
  state: 'ok' | 'cooldown' | 'blocked' | 'low-quota';
  waitMs: number;
  quotaRemaining: number | null;
}

const STATE_STYLE: Record<HealthRow['state'], string> = {
  ok: 'border-emerald-400/20 bg-emerald-400/10 text-emerald-300',
  cooldown: 'border-amber-400/20 bg-amber-400/10 text-amber-300',
  blocked: 'border-rose-400/20 bg-rose-400/10 text-rose-300',
  'low-quota': 'border-sky-400/20 bg-sky-400/10 text-sky-300',
};

export function GatewayHealthPanel() {
  const [rows, setRows] = useState<HealthRow[]>([]);
  const [ok, setOk] = useState(0);
  const [cooling, setCooling] = useState(0);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      try {
        const response = await fetch('/api/models/health', { cache: 'no-store' });
        if (!response.ok) throw new Error(String(response.status));
        const payload = (await response.json()) as { rows?: HealthRow[]; ok?: number; cooling?: number };
        if (cancelled) return;
        setRows(payload.rows ?? []);
        setOk(payload.ok ?? 0);
        setCooling(payload.cooling ?? 0);
      } catch {
        if (!cancelled) setRows([]);
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    void load();
    const timer = setInterval(load, 20_000);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, []);

  return (
    <section className="rounded-xl border border-white/[0.06] bg-white/[0.02] p-4">
      <header className="mb-3 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-xs font-medium uppercase tracking-wide text-zinc-400">
          <Activity className="h-3.5 w-3.5 text-emerald-300/80" aria-hidden="true" />
          Auto-Free health
        </div>
        <span className="text-[11px] text-zinc-500">
          {loading ? 'checking…' : `${ok} ready · ${cooling} parked`}
        </span>
      </header>
      <div className="space-y-1">
        {rows.map((row) => (
          <div
            key={row.label}
            className="flex items-center justify-between gap-2 rounded-lg border border-white/[0.06] bg-white/[0.02] px-3 py-1.5 text-xs text-zinc-300 transition-colors hover:bg-white/[0.05]"
          >
            <span className="truncate">{row.label}</span>
            <span className="flex items-center gap-2">
              {row.quotaRemaining !== null && (
                <span className="text-[10.5px] text-zinc-500">{Math.max(0, Math.floor(row.quotaRemaining))} u</span>
              )}
              <span className={`rounded border px-1.5 py-[1px] text-[10px] font-medium uppercase tracking-wide ${STATE_STYLE[row.state]}`}>
                {row.state === 'ok' ? 'ready' : row.state}
              </span>
            </span>
          </div>
        ))}
        {!loading && rows.length === 0 && (
          <p className="px-1 py-2 text-xs text-zinc-500">No gateway reported state yet.</p>
        )}
      </div>
    </section>
  );
}
