'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { Activity, RefreshCw } from 'lucide-react';
import { formatUsd } from '@/lib/usage/cost';

const API_BASE = process.env.NEXT_PUBLIC_API_BASE ?? '';

type RangeKey = 'today' | '7d' | '30d' | 'custom';
type ScopeKey = 'self' | 'all';

interface ModelRow {
  model: string;
  requests: number;
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
  estimatedCostUsd: number | null;
  eventsWithoutCost: number;
}

interface RecentRow {
  id: string;
  createdAt: string;
  requestedModel: string | null;
  actualModel: string | null;
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
  costUsd: number | null;
  costSource: string;
  status: string;
}

interface Summary {
  range: { from: string; to: string };
  scope?: { userId: string | null; crossTenant: boolean };
  totals: {
    requests: number;
    succeeded: number;
    failed: number;
    inputTokens: number;
    outputTokens: number;
    totalTokens: number;
    estimatedCostUsd: number | null;
    eventsWithoutCost: number;
  };
  byModel: ModelRow[];
  recent: RecentRow[];
  coverageStart: string | null;
  generatedAt: string;
}

const RANGES: Array<{ key: RangeKey; label: string }> = [
  { key: 'today', label: 'Today' },
  { key: '7d', label: '7 days' },
  { key: '30d', label: '30 days' },
  { key: 'custom', label: 'Custom' },
];

function compactNumber(value: number): string {
  return new Intl.NumberFormat('en-US').format(Math.max(0, Math.round(value)));
}

function shortModel(model: string | null): string {
  if (!model) return 'Unknown model';
  return model.replace(/^[^/]+\//, '').replace(/:free$/, ' · free');
}

function formatTime(iso: string): string {
  return new Date(iso).toLocaleString('en-US', {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function toDateInput(date: Date): string {
  return date.toISOString().slice(0, 10);
}

export default function UsagePanel({ compact = false }: { compact?: boolean }) {
  const [range, setRange] = useState<RangeKey>('7d');
  const [scopeKey, setScopeKey] = useState<ScopeKey>('self');
  const [canAggregate, setCanAggregate] = useState(false);
  const [customFrom, setCustomFrom] = useState(() => toDateInput(new Date(Date.now() - 7 * 864e5)));
  const [customTo, setCustomTo] = useState(() => toDateInput(new Date()));
  const [summary, setSummary] = useState<Summary | null>(null);
  const [status, setStatus] = useState<'loading' | 'ready' | 'error' | 'forbidden'>('loading');
  const [errorText, setErrorText] = useState<string | null>(null);

  const query = useMemo(() => {
    if (range !== 'custom') return `range=${range}`;
    const from = new Date(`${customFrom}T00:00:00.000Z`).toISOString();
    const to = new Date(`${customTo}T23:59:59.999Z`).toISOString();
    return `range=custom&from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`;
  }, [range, customFrom, customTo]);

  const endpoint =
    scopeKey === 'all' ? '/api/usage/admin/summary?allUsers=1&' : '/api/usage/summary?';

  // Cross-account numbers are opt-in and only offered when the server says the
  // caller is an administrator; the endpoint re-checks that on every request.
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const response = await fetch(`${API_BASE}/api/usage`, { cache: 'no-store' });
        if (!response.ok) return;
        const payload = (await response.json()) as { isAdmin?: boolean };
        if (!cancelled) setCanAggregate(Boolean(payload.isAdmin));
      } catch {
        // The toggle simply stays hidden.
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const load = useCallback(async () => {
    setStatus('loading');
    setErrorText(null);
    try {
      const response = await fetch(`${API_BASE}${endpoint}${query}`, { cache: 'no-store' });
      if (response.status === 403) {
        setStatus('forbidden');
        return;
      }
      if (!response.ok) {
        const payload = await response.json().catch(() => null);
        throw new Error(payload?.error || 'Usage could not be loaded');
      }
      setSummary((await response.json()) as Summary);
      setStatus('ready');
    } catch (error) {
      setErrorText(error instanceof Error ? error.message : 'Usage could not be loaded');
      setStatus('error');
    }
  }, [endpoint, query]);

  useEffect(() => {
    void load();
  }, [load]);

  const totals = summary?.totals;

  return (
    <div className={`flex h-full min-h-0 flex-col ${compact ? 'text-[13px]' : 'text-sm'}`}>
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 px-4 py-2.5">
        <div className="flex items-center gap-2">
          <Activity size={14} className="text-zinc-400" />
          <span className="text-xs font-medium text-zinc-200">Usage</span>
          <span className="hidden text-[11px] text-zinc-500 sm:inline">
            {scopeKey === 'all' ? 'all users' : 'your account'}
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {canAggregate && (
            <div className="flex items-center rounded-lg border border-white/10 bg-white/[0.04] p-0.5">
              {(['self', 'all'] as const).map((key) => (
                <button
                  key={key}
                  type="button"
                  aria-pressed={scopeKey === key}
                  onClick={() => setScopeKey(key)}
                  className={`h-7 rounded-md px-2.5 text-xs font-medium transition-colors ${
                    scopeKey === key ? 'bg-white/10 text-white' : 'text-zinc-400 hover:text-zinc-100'
                  }`}
                >
                  {key === 'self' ? 'Mine' : 'All users'}
                </button>
              ))}
            </div>
          )}
          <div className="flex items-center rounded-lg border border-white/10 bg-white/[0.04] p-0.5">
            {RANGES.map((entry) => (
              <button
                key={entry.key}
                type="button"
                aria-pressed={range === entry.key}
                onClick={() => setRange(entry.key)}
                className={`h-7 rounded-md px-2.5 text-xs font-medium transition-colors ${
                  range === entry.key ? 'bg-white/10 text-white' : 'text-zinc-400 hover:text-zinc-100'
                }`}
              >
                {entry.label}
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={() => void load()}
            className="flex h-7 items-center gap-1.5 rounded-md border border-white/10 px-2 text-xs text-zinc-400 transition hover:text-zinc-100"
            aria-label="Refresh usage"
          >
            <RefreshCw size={12} className={status === 'loading' ? 'animate-spin' : ''} />
            <span className="hidden sm:inline">Refresh</span>
          </button>
        </div>
      </div>

      {range === 'custom' && (
        <div className="flex flex-wrap items-center gap-2 border-b border-white/10 px-4 py-2 text-xs text-zinc-400">
          <label className="flex items-center gap-1.5">
            From
            <input
              type="date"
              value={customFrom}
              onChange={(event) => setCustomFrom(event.target.value)}
              className="rounded-md border border-white/10 bg-white/[0.04] px-2 py-1 text-xs text-zinc-200"
            />
          </label>
          <label className="flex items-center gap-1.5">
            To
            <input
              type="date"
              value={customTo}
              onChange={(event) => setCustomTo(event.target.value)}
              className="rounded-md border border-white/10 bg-white/[0.04] px-2 py-1 text-xs text-zinc-200"
            />
          </label>
        </div>
      )}

      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4 scrollbar-thin scrollbar-thumb-zinc-700 scrollbar-track-transparent">
        {status === 'forbidden' && (
          <div className="flex flex-col items-center justify-center gap-2 rounded-xl border border-white/10 bg-white/[0.02] px-6 py-10 text-center">
            <p className="text-sm text-zinc-200">All-users usage is administrators only</p>
            <p className="max-w-sm text-xs text-zinc-500">
              Your own usage is always available. Cross-account totals need an entry in ADMIN_USER_IDS or
              ADMIN_EMAILS.
            </p>
            <button
              type="button"
              onClick={() => setScopeKey('self')}
              className="rounded-full border border-white/10 px-3 py-1 text-xs text-zinc-200 hover:bg-white/[0.06]"
            >
              Back to my usage
            </button>
          </div>
        )}

        {status === 'error' && (
          <div className="flex flex-col items-center justify-center gap-2 rounded-xl border border-red-900/40 bg-red-950/20 px-6 py-10 text-center">
            <p className="text-sm text-red-200">{errorText ?? 'Usage could not be loaded'}</p>
            <button
              type="button"
              onClick={() => void load()}
              className="rounded-full border border-white/10 px-3 py-1 text-xs text-zinc-200 hover:bg-white/[0.06]"
            >
              Try again
            </button>
          </div>
        )}

        {status === 'loading' && !summary && (
          <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
            {[0, 1, 2, 3].map((key) => (
              <div key={key} className="h-[68px] animate-pulse rounded-xl border border-white/10 bg-white/[0.03]" />
            ))}
          </div>
        )}

        {status !== 'forbidden' && summary && (
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
              <Stat label="Requests" value={compactNumber(totals?.requests ?? 0)} hint={`${compactNumber(totals?.failed ?? 0)} failed`} />
              <Stat label="Input tokens" value={compactNumber(totals?.inputTokens ?? 0)} />
              <Stat label="Output tokens" value={compactNumber(totals?.outputTokens ?? 0)} />
              <Stat
                label="Est. cost"
                value={formatUsd(totals?.estimatedCostUsd ?? null)}
                hint={
                  totals && totals.eventsWithoutCost > 0
                    ? `${compactNumber(totals.eventsWithoutCost)} without pricing`
                    : 'provider rates'
                }
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-1 text-[11px] text-zinc-500">
              <span>
                Total tokens: <span className="text-zinc-300">{compactNumber(totals?.totalTokens ?? 0)}</span>
              </span>
              <span>
                Updated {new Date(summary.generatedAt).toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' })}
                {' · '}aggregated after each request
              </span>
            </div>

            <section>
              <h4 className="mb-2 text-[11px] font-medium uppercase tracking-wide text-zinc-500">By model</h4>
              {summary.byModel.length === 0 ? (
                <EmptyState />
              ) : (
                <div className="overflow-x-auto rounded-xl border border-white/10">
                  <table className="w-full min-w-[520px] text-left text-xs">
                    <thead className="bg-white/[0.03] text-[11px] uppercase tracking-wide text-zinc-500">
                      <tr>
                        <th className="px-3 py-2 font-medium">Model</th>
                        <th className="px-3 py-2 text-right font-medium">Requests</th>
                        <th className="px-3 py-2 text-right font-medium">In</th>
                        <th className="px-3 py-2 text-right font-medium">Out</th>
                        <th className="px-3 py-2 text-right font-medium">Est. cost</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-white/5">
                      {summary.byModel.map((row) => (
                        <tr key={row.model} className="text-zinc-300">
                          <td className="px-3 py-2">
                            <span className="block truncate text-zinc-200">{shortModel(row.model)}</span>
                            <span className="block truncate font-mono text-[10px] text-zinc-600">{row.model}</span>
                          </td>
                          <td className="px-3 py-2 text-right">{compactNumber(row.requests)}</td>
                          <td className="px-3 py-2 text-right">{compactNumber(row.inputTokens)}</td>
                          <td className="px-3 py-2 text-right">{compactNumber(row.outputTokens)}</td>
                          <td className="px-3 py-2 text-right">
                            {formatUsd(row.estimatedCostUsd)}
                            {row.eventsWithoutCost > 0 && (
                              <span className="block text-[10px] text-zinc-600">{row.eventsWithoutCost} unknown</span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>

            <section>
              <h4 className="mb-2 text-[11px] font-medium uppercase tracking-wide text-zinc-500">Recent activity</h4>
              {summary.recent.length === 0 ? (
                <EmptyState />
              ) : (
                <ul className="divide-y divide-white/5 overflow-hidden rounded-xl border border-white/10">
                  {summary.recent.map((row) => (
                    <li key={row.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-xs">
                      <div className="min-w-0">
                        <p className="truncate text-zinc-200">{shortModel(row.actualModel)}</p>
                        <p className="text-[10px] text-zinc-500">
                          {formatTime(row.createdAt)} · {compactNumber(row.inputTokens)} in / {compactNumber(row.outputTokens)} out
                        </p>
                      </div>
                      <div className="flex items-center gap-3">
                        <span className="text-zinc-400">{formatUsd(row.costUsd)}</span>
                        <span
                          className={`rounded-full border px-2 py-0.5 text-[10px] ${
                            row.status === 'succeeded'
                              ? 'border-emerald-900/60 bg-emerald-950/40 text-emerald-300'
                              : 'border-red-900/60 bg-red-950/40 text-red-300'
                          }`}
                        >
                          {row.status}
                        </span>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <p className="text-[11px] leading-relaxed text-zinc-600">
              {scopeKey === 'all' ? 'Totals span every account. ' : 'Only requests made by your account are counted. '}
              Cost is an estimate computed from the model that actually served each request and its advertised rates at
              request time; provider-reported tokens are shown separately. Free models verified at $0 are reported as
              $0, unknown rates as “Unknown”. Records start{' '}
              {summary.coverageStart ? formatTime(summary.coverageStart) : 'with the first tracked request'} — earlier
              usage was never stored.
            </p>
          </div>
        )}
      </div>
    </div>
  );
}

function Stat({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="rounded-xl border border-white/10 bg-white/[0.02] px-3 py-2.5">
      <p className="text-[11px] uppercase tracking-wide text-zinc-500">{label}</p>
      <p className="mt-1 text-lg font-medium text-zinc-100">{value}</p>
      {hint && <p className="text-[10px] text-zinc-600">{hint}</p>}
    </div>
  );
}

function EmptyState() {
  return (
    <div className="rounded-xl border border-dashed border-white/10 px-4 py-8 text-center text-xs text-zinc-500">
      No usage recorded in this range yet.
    </div>
  );
}
