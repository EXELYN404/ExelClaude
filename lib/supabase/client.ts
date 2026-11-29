'use client';

import { createBrowserClient } from '@supabase/ssr';
import type { SupabaseClient } from '@supabase/supabase-js';
import { getSupabasePublicEnv, SUPABASE_AUTH_COOKIE_NAME } from './env';

let browserClient: SupabaseClient | null = null;

export function createSupabaseBrowserClient(): SupabaseClient {
  if (browserClient) return browserClient;
  const { url, anonKey } = getSupabasePublicEnv();
  browserClient = createBrowserClient(url, anonKey, {
    cookieOptions: { name: SUPABASE_AUTH_COOKIE_NAME },
  });
  return browserClient;
}
