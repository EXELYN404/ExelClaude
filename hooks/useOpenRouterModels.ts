'use client';

import { useCallback, useEffect, useState } from 'react';

const API_BASE = process.env.NEXT_PUBLIC_API_BASE ?? '';

export interface OpenRouterModelOption {
  id: string;
  name: string;
  contextLength: number | null;
}

interface FreeModelsResponse {
  models?: OpenRouterModelOption[];
  autoFree?: { id: string; name: string };
}

export function useOpenRouterModels() {
  const [models, setModels] = useState<OpenRouterModelOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async (refresh = false) => {
    setLoading(true);
    setError(null);
    try {
      const response = await fetch(
        `${API_BASE}/api/models/free${refresh ? '?refresh=1' : ''}`,
        { cache: 'no-store' },
      );
      if (!response.ok) throw new Error(`Failed to load models (${response.status})`);
      const payload = (await response.json()) as FreeModelsResponse;
      setModels(Array.isArray(payload.models) ? payload.models : []);
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : 'Failed to load models');
      setModels([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  return { models, loading, error, refresh: () => load(true) };
}

export interface DailyUsage {
  totalTokens: number;
  remainingTokens: number;
  limitTokens: number;
  resetAt: string;
  usingOwnKey: boolean;
  builtInAvailable: boolean;
}

export function useDailyUsage(pollMs = 30_000) {
  const [usage, setUsage] = useState<DailyUsage | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    try {
      const response = await fetch(`${API_BASE}/api/usage`, { cache: 'no-store' });
      if (!response.ok) return;
      const payload = (await response.json()) as DailyUsage;
      setUsage(payload);
    } catch {
      // Usage display is best-effort.
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
    if (pollMs <= 0) return;
    const timer = setInterval(() => void load(), pollMs);
    return () => clearInterval(timer);
  }, [load, pollMs]);

  return { usage, loading, refresh: load };
}
