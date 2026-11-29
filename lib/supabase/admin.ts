import 'server-only';

import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { getSupabaseServiceEnv } from './env';

let adminClient: SupabaseClient | null = null;

/** Service-role client. Never import from a client component. */
export function createSupabaseAdminClient(): SupabaseClient {
  if (adminClient) return adminClient;
  const { url, serviceRoleKey } = getSupabaseServiceEnv();
  adminClient = createClient(url, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  return adminClient;
}

export const PROJECT_ASSETS_BUCKET = 'project-assets';
