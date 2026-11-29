'use client';

import { useCallback, useEffect, useState } from 'react';

const API_BASE = process.env.NEXT_PUBLIC_API_BASE ?? '';

interface LlmSettingsState {
  provider: string;
  baseUrl: string;
  model: string;
  apiKey: string;
  hasApiKey: boolean;
  quotaTokens: number;
}

const INITIAL: LlmSettingsState = {
  provider: 'openrouter',
  baseUrl: '',
  model: '',
  apiKey: '',
  hasApiKey: false,
  quotaTokens: 200000,
};

const PROVIDERS = [
  { value: 'openrouter', label: 'OpenRouter' },
  { value: 'anthropic', label: 'Anthropic' },
  { value: 'openai', label: 'OpenAI' },
  { value: 'openai-compatible', label: 'OpenAI-compatible' },
];

export default function LlmSettings() {
  const [settings, setSettings] = useState<LlmSettingsState>(INITIAL);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const response = await fetch(`${API_BASE}/api/settings/global`);
      if (response.ok) {
        const payload = await response.json();
        const llm = payload?.llm ?? payload;
        setSettings({
          provider: typeof llm?.provider === 'string' ? llm.provider : INITIAL.provider,
          baseUrl: typeof llm?.baseUrl === 'string' ? llm.baseUrl : '',
          model: typeof llm?.model === 'string' ? llm.model : '',
          apiKey: '',
          hasApiKey: Boolean(llm?.hasApiKey),
          quotaTokens: typeof llm?.quotaTokens === 'number' ? llm.quotaTokens : INITIAL.quotaTokens,
        });
      }
    } catch (error) {
      console.error('Failed to load LLM settings:', error);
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
      const llm: Record<string, unknown> = {
        provider: settings.provider,
        baseUrl: settings.baseUrl.trim() || null,
        model: settings.model.trim() || null,
      };
      if (clearKey) llm.apiKey = null;
      else if (settings.apiKey.trim()) llm.apiKey = settings.apiKey.trim();

      const response = await fetch(`${API_BASE}/api/settings/global`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ llm }),
      });
      if (!response.ok) throw new Error(await response.text());
      setSettings((current) => ({ ...current, apiKey: '', hasApiKey: clearKey ? false : current.hasApiKey || Boolean(settings.apiKey.trim()) }));
      setMessage({ type: 'success', text: clearKey ? 'API key removed' : 'LLM settings saved' });
    } catch (error) {
      setMessage({ type: 'error', text: error instanceof Error ? error.message : 'Failed to save LLM settings' });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="rounded-xl border border-zinc-800 bg-zinc-950 p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h4 className="font-medium text-zinc-100">Model API (BYOK)</h4>
          <p className="text-sm text-zinc-400">
            Use your own provider key. Leave blank to use the server key with your monthly quota.
          </p>
        </div>
        {settings.hasApiKey && (
          <span className="rounded-full bg-green-900/40 px-3 py-1 text-xs font-medium text-green-300">Key saved</span>
        )}
      </div>

      {loading ? (
        <p className="mt-4 text-sm text-zinc-400">Loading…</p>
      ) : (
        <div className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-2">
          <label className="text-sm text-zinc-300">
            Provider
            <select
              value={settings.provider}
              onChange={(event) => setSettings((current) => ({ ...current, provider: event.target.value }))}
              className="mt-1 w-full rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-2 text-sm"
            >
              {PROVIDERS.map((provider) => (
                <option key={provider.value} value={provider.value}>{provider.label}</option>
              ))}
            </select>
          </label>

          <label className="text-sm text-zinc-300">
            Model
            <input
              value={settings.model}
              onChange={(event) => setSettings((current) => ({ ...current, model: event.target.value }))}
              placeholder="e.g. anthropic/claude-sonnet-4.5"
              className="mt-1 w-full rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-2 text-sm"
            />
          </label>

          <label className="text-sm text-zinc-300">
            Base URL (optional)
            <input
              value={settings.baseUrl}
              onChange={(event) => setSettings((current) => ({ ...current, baseUrl: event.target.value }))}
              placeholder="Provider default"
              className="mt-1 w-full rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-2 text-sm"
            />
          </label>

          <label className="text-sm text-zinc-300">
            API key
            <input
              type="password"
              value={settings.apiKey}
              onChange={(event) => setSettings((current) => ({ ...current, apiKey: event.target.value }))}
              placeholder={settings.hasApiKey ? '•••••••• (leave blank to keep)' : 'sk-…'}
              autoComplete="off"
              className="mt-1 w-full rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-2 text-sm"
            />
          </label>

          <div className="text-sm text-zinc-300">
            Monthly server-key quota
            <p className="mt-2 rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-2 text-sm text-zinc-100">
              {settings.quotaTokens.toLocaleString()} tokens
            </p>
          </div>
        </div>
      )}

      <div className="mt-4 flex flex-wrap items-center gap-3">
        <button
          type="button"
          onClick={() => void save(false)}
          disabled={saving || loading}
          className="rounded-full bg-zinc-800 px-4 py-1.5 text-xs font-medium text-white transition hover:bg-zinc-700 disabled:opacity-50"
        >
          {saving ? 'Saving…' : 'Save API settings'}
        </button>
        {settings.hasApiKey && (
          <button
            type="button"
            onClick={() => void save(true)}
            disabled={saving}
            className="rounded-full border border-zinc-700 px-4 py-1.5 text-xs font-medium text-zinc-300 transition hover:bg-zinc-900 disabled:opacity-50"
          >
            Remove key
          </button>
        )}
        {message && (
          <span className={`text-xs ${message.type === 'success' ? 'text-green-300' : 'text-red-300'}`}>
            {message.text}
          </span>
        )}
      </div>
    </div>
  );
}
