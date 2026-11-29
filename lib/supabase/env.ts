export const SUPABASE_AUTH_COOKIE_NAME = 'sb-exelyn-auth-token';

export function getSupabasePublicEnv() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !anonKey) {
    throw new Error(
      'Missing Supabase configuration. Set NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY.',
    );
  }
  return { url, anonKey };
}

/** Server-only URL. Lets local previews use a public tunnel for the browser while
 *  server code talks to Supabase directly. Falls back to the public URL. */
export function getSupabaseServerUrl() {
  const internal = process.env.SUPABASE_INTERNAL_URL?.trim();
  return (internal || getSupabasePublicEnv().url).replace(/\/$/, '');
}

export function getSupabaseServerEnv() {
  const { anonKey } = getSupabasePublicEnv();
  return { url: getSupabaseServerUrl(), anonKey };
}

export function getSupabaseServiceEnv() {
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!serviceRoleKey) {
    throw new Error('Missing SUPABASE_SERVICE_ROLE_KEY (server-only).');
  }
  return { url: getSupabaseServerUrl(), serviceRoleKey };
}
