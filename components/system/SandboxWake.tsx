'use client';

import { useEffect } from 'react';

/**
 * Wakes the Hugging Face Space as soon as a workspace page opens, so the first
 * prompt never waits for the cold start. Renders nothing.
 */
export default function SandboxWake() {
  useEffect(() => {
    let cancelled = false;
    const ping = async () => {
      try {
        const response = await fetch('/api/sandbox/wake', { method: 'POST', cache: 'no-store' });
        return response.ok;
      } catch {
        return false;
      }
    };
    void (async () => {
      if (await ping()) return;
      await new Promise((resolve) => setTimeout(resolve, 5_000));
      if (!cancelled) await ping();
    })();
    return () => {
      cancelled = true;
    };
  }, []);
  return null;
}
