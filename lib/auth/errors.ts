/**
 * Supabase answers OAuth start failures with provider-side wording
 * ("Unsupported provider: provider is not enabled"), which reads like a bug in
 * the app. Map the ones we can act on to something a user can follow.
 */
const KNOWN_ERRORS: Array<{ match: RegExp; message: (provider: string) => string }> = [
  {
    match: /provider is not enabled|unsupported provider/i,
    message: (provider) =>
      `Login dengan ${provider} belum diaktifkan di server. Sementara ini pakai email & password, atau minta admin mengaktifkannya.`,
  },
  {
    match: /redirect_uri_mismatch|redirect url is not allowed/i,
    message: () => 'Alamat callback belum terdaftar. Hubungi admin untuk menambahkannya di Google Cloud dan Supabase.',
  },
  {
    match: /popup closed by user|access_denied/i,
    message: () => 'Login dibatalkan. Coba lagi kalau mau lanjut.',
  },
];

const PROVIDER_LABEL: Record<string, string> = { google: 'Google', github: 'GitHub' };

export function describeAuthError(message: string | null | undefined, provider?: 'google' | 'github'): string {
  const text = (message ?? '').trim();
  if (!text) return 'Login gagal. Coba lagi.';
  const known = KNOWN_ERRORS.find((entry) => entry.match.test(text));
  if (!known) return text;
  const label = provider ? PROVIDER_LABEL[provider] ?? provider : 'Google/GitHub';
  return known.message(label);
}

/** Provider that a Supabase "provider is not enabled" error refers to. */
export function isProviderDisabledError(message: string | null | undefined): boolean {
  return /provider is not enabled|unsupported provider/i.test(message ?? '');
}
