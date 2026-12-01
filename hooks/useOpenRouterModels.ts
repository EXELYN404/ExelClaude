'use client';

import { useCallback, useEffect, useState } from 'react';
import { EXELYN_FREE_MODEL_ID, EXELYN_FREE_MODEL_NAME } from '@/lib/constants/exelyn';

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
      // One branded model, always. The gateways behind it are an internal
      // detail: the selector never lists an upstream name.
      const advertised = Array.isArray(payload.models) ? payload.models : [];
      setModels(
        advertised.length > 0
          ? advertised.map((model) => ({ ...model, contextLength: null }))
          : [{ id: EXELYN_FREE_MODEL_ID, name: EXELYN_FREE_MODEL_NAME, contextLength: null }],
      );
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : 'Failed to load models');
      setModels([{ id: EXELYN_FREE_MODEL_ID, name: EXELYN_FREE_MODEL_NAME, contextLength: null }]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  return { models, loading, error, refresh: () => load(true) };
}

