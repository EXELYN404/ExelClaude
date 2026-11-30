import 'server-only';

import { createSupabaseAdminClient } from '@/lib/supabase/admin';

/**
 * Health of every gateway layer, shared by all serverless instances.
 *
 * Without this a cold instance starts blind: it re-probes a gateway that ran out
 * of credits minutes ago and pays the failed round trip on the user's turn.
 */
export interface GatewayStateRow {
  key: string;
  blocked_until: string | null;
  cooldown_until: string | null;
  quota_remaining: number | null;
  quota_reset_at: string | null;
  ttft_ms: number | null;
  ttft_at: string | null;
}

const TABLE = 'gateway_health';
const CACHE_MS = 20_000;
/** A slow database must never delay a turn; the chain works without it. */
const LOAD_TIMEOUT_MS = 400;

let cached: { at: number; rows: GatewayStateRow[] } | null = null;

function withTimeout<T>(work: PromiseLike<T>, ms: number): Promise<T | null> {
  return Promise.race<T | null>([
    Promise.resolve(work),
    new Promise<null>((resolve) => setTimeout(() => resolve(null), ms)),
  ]);
}

export async function loadGatewayState(): Promise<GatewayStateRow[]> {
  if (cached && Date.now() - cached.at < CACHE_MS) return cached.rows;
  const rows = await withTimeout(
    (async () => {
      const { data, error } = await createSupabaseAdminClient()
        .from(TABLE)
        .select('key,blocked_until,cooldown_until,quota_remaining,quota_reset_at,ttft_ms,ttft_at');
      if (error) throw error;
      return (data ?? []) as GatewayStateRow[];
    })(),
    LOAD_TIMEOUT_MS,
  ).catch(() => null);
  if (!rows) return cached?.rows ?? [];
  cached = { at: Date.now(), rows };
  return rows;
}

/** Fire-and-forget: the turn must not wait for bookkeeping, and must not fail on it. */
export function saveGatewayState(row: GatewayStateRow): void {
  try {
    void Promise.resolve(
      createSupabaseAdminClient()
        .from(TABLE)
        .upsert({ ...row, updated_at: new Date().toISOString() }, { onConflict: 'key' }),
    ).catch(() => undefined);
  } catch {
    // No database configured (local dev, tests): in-memory health still works.
  }
}
