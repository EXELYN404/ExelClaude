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

