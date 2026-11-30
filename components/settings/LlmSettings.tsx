'use client';

import { useCallback, useEffect, useState } from 'react';

const API_BASE = process.env.NEXT_PUBLIC_API_BASE ?? '';

interface LlmSettingsState {
  model: string;
  hasApiKey: boolean;
  builtInAvailable: boolean;
}

interface UsageState {
  totalTokens: number;
  requests: number;
  resetAt: string;
  usingOwnKey: boolean;
}

const INITIAL: LlmSettingsState = {
  model: 'openrouter/auto-free',
  hasApiKey: false,
  builtInAvailable: false,
};

export default function LlmSettings() {
  const [settings, setSettings] = useState<LlmSettingsState>(INITIAL);
  const [usage, setUsage] = useState<UsageState | null>(null);
  const [mode, setMode] = useState<'builtin' | 'byok'>('builtin');
  const [apiKey, setApiKey] = useState('');
  const [showKey, setShowKey] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [settingsResponse, usageResponse] = await Promise.all([
        fetch(`${API_BASE}/api/settings/global`, { cache: 'no-store' }),
        fetch(`${API_BASE}/api/usage`, { cache: 'no-store' }),
      ]);

      if (settingsResponse.ok) {
        const payload = await settingsResponse.json();
        const llm = payload?.llm ?? payload;
        const hasApiKey = Boolean(llm?.hasApiKey);
        setSettings({
          model: typeof llm?.model === 'string' ? llm.model : INITIAL.model,
          hasApiKey,
          builtInAvailable: Boolean(llm?.builtInAvailable),
        });
        setMode(hasApiKey ? 'byok' : 'builtin');
      }

      if (usageResponse.ok) {
        setUsage(await usageResponse.json());
      }
    } catch (error) {
      console.error('Failed to load OpenRouter settings:', error);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const save = async (clearKey = false) => {
    setSaving(true);
    setMessage(null);
    try {
      const keyToSave = clearKey ? null : mode === 'byok' ? apiKey.trim() : null;
      if (mode === 'byok' && !clearKey && !keyToSave) {
        setMessage({ type: 'error', text: 'Paste your OpenRouter key first (sk-or-…).' });
        return;
      }

      const response = await fetch(`${API_BASE}/api/settings/global`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ llm: { provider: 'openrouter', apiKey: keyToSave } }),
      });

      if (!response.ok) {
        const payload = await response.json().catch(() => null);
        throw new Error(payload?.message || payload?.error || 'Failed to save OpenRouter settings');
      }

      setApiKey('');
      setMessage({
        type: 'success',
        text: keyToSave ? 'Your OpenRouter key is saved.' : 'Using the built-in OpenRouter key.',
      });
      await load();
    } catch (error) {
      setMessage({ type: 'error', text: error instanceof Error ? error.message : 'Failed to save settings' });
    } finally {
      setSaving(false);
    }
  };

  const used = usage?.totalTokens ?? 0;
  const requests = usage?.requests ?? 0;
  const resetLabel = usage?.resetAt ? new Date(usage.resetAt).toLocaleString() : 'in 24 hours';

  return (
    <div className="space-y-5 rounded-xl border border-white/10 bg-[#0B0B0E] p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h4 className="font-medium text-zinc-100">EXELYN Auto-Free</h4>
          <p className="text-sm text-zinc-400">
            One model, several free providers behind it. EXELYN picks a healthy one per message, so there is
            nothing for you to configure.
          </p>
        </div>
        <span className="rounded-full border border-white/10 bg-white/[0.04] px-3 py-1 text-xs font-medium text-zinc-300">
          {mode === 'byok' ? 'Own key' : 'Built-in'}
        </span>
      </div>

      <div className="grid grid-cols-2 gap-1 rounded-lg border border-white/10 bg-white/[0.03] p-1">
        <button
          type="button"
          onClick={() => setMode('builtin')}
          className={`rounded-md px-3 py-2 text-xs font-medium transition-colors ${
            mode === 'builtin' ? 'bg-white/10 text-white' : 'text-zinc-400 hover:text-zinc-200'
          }`}
        >
          Built-in free tier
        </button>
        <button
          type="button"
          onClick={() => setMode('byok')}
          className={`rounded-md px-3 py-2 text-xs font-medium transition-colors ${
            mode === 'byok' ? 'bg-white/10 text-white' : 'text-zinc-400 hover:text-zinc-200'
          }`}
        >
          Own OpenRouter key
        </button>
      </div>

      {loading ? (
        <p className="text-sm text-zinc-400">Loading…</p>
      ) : mode === 'builtin' ? (
        <div className="space-y-3">
          {!settings.builtInAvailable && (
            <div className="rounded-lg border border-amber-900/60 bg-amber-950/30 px-3 py-2 text-xs text-amber-200">
              The server has no built-in free key configured. Add one on the server or switch to your own key.
            </div>
          )}
          <div className="rounded-lg border border-white/10 bg-white/[0.02] px-3 py-2.5">
            <div className="flex items-center justify-between text-xs text-zinc-400">
              <span>Your usage in the last 24 hours</span>
              <span className="text-zinc-300">{used.toLocaleString()} tokens</span>
            </div>
            <p className="mt-1.5 text-[11px] text-zinc-500">
              {requests.toLocaleString()} requests · counters reset {resetLabel}. EXELYN applies no daily cap of its own.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void save(false)}
              disabled={saving || !settings.builtInAvailable}
              className="rounded-full bg-white px-4 py-1.5 text-xs font-medium text-black transition hover:bg-zinc-200 disabled:opacity-50"
            >
              {saving ? 'Saving…' : 'Use built-in key'}
            </button>
            {settings.hasApiKey && (
              <span className="text-[11px] text-zinc-500">Switching removes your saved key.</span>
            )}
          </div>
        </div>
      ) : (
        <div className="space-y-3">
          <label className="block text-xs font-medium text-zinc-300">
            OpenRouter API key
            <div className="mt-1 flex items-center gap-2">
              <input
                type={showKey ? 'text' : 'password'}
                value={apiKey}
                onChange={(event) => setApiKey(event.target.value)}
                placeholder={settings.hasApiKey ? '•••••••• (saved) — type to replace' : 'sk-or-v1-…'}
                autoComplete="off"
                spellCheck={false}
                className="min-w-0 flex-1 rounded-lg border border-white/10 bg-white/[0.04] px-3 py-2 text-sm text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:ring-1 focus:ring-white/20"
              />
              <button
                type="button"
                onClick={() => setShowKey((value) => !value)}
                className="rounded-lg border border-white/10 px-3 py-2 text-xs text-zinc-300 transition hover:bg-white/[0.06]"
              >
                {showKey ? 'Hide' : 'Show'}
              </button>
            </div>
          </label>
          <p className="text-[11px] text-zinc-500">
            Stored encrypted on the server. Requests then use your own OpenRouter account and its rate limits.
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void save(false)}
              disabled={saving}
              className="rounded-full bg-white px-4 py-1.5 text-xs font-medium text-black transition hover:bg-zinc-200 disabled:opacity-50"
            >
              {saving ? 'Saving…' : 'Save key'}
            </button>
            {settings.hasApiKey && (
              <button
                type="button"
                onClick={() => void save(true)}
                disabled={saving}
                className="rounded-full border border-white/10 px-4 py-1.5 text-xs font-medium text-zinc-300 transition hover:bg-white/[0.06] disabled:opacity-50"
              >
                Remove key
              </button>
            )}
          </div>
        </div>
      )}

      <p className="border-t border-white/10 pt-3 text-[11px] text-zinc-500">
        Model: <span className="text-zinc-300">EXELYN Auto-Free</span>. Each message is routed to a healthy free
        provider, so rate limits from one are skipped rather than surfaced.
      </p>

      {message && (
        <span className={`block text-xs ${message.type === 'success' ? 'text-emerald-300' : 'text-red-300'}`}>
          {message.text}
        </span>
      )}
    </div>
  );
}
