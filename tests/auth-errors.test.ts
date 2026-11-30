import { describe, expect, it } from 'vitest';
import { describeAuthError, isProviderDisabledError } from '@/lib/auth/errors';

const SUPABASE_DISABLED = 'Unsupported provider: provider is not enabled';

describe('describeAuthError', () => {
  it('explains a disabled provider instead of echoing the Supabase wording', () => {
    const message = describeAuthError(SUPABASE_DISABLED, 'google');
    expect(message).toContain('Google');
    expect(message).toContain('belum diaktifkan');
    expect(message).not.toContain('Unsupported provider');
  });

  it('names the provider that failed', () => {
    expect(describeAuthError(SUPABASE_DISABLED, 'github')).toContain('GitHub');
  });

  it('stays generic when the provider is unknown', () => {
    expect(describeAuthError(SUPABASE_DISABLED)).toContain('Google/GitHub');
  });

  it('explains a redirect mismatch', () => {
    const message = describeAuthError('redirect_uri_mismatch', 'google');
    expect(message).toContain('callback');
  });

  it('passes unknown errors through untouched', () => {
    expect(describeAuthError('Network request failed')).toBe('Network request failed');
  });

  it('falls back when there is no message', () => {
    expect(describeAuthError(null)).toBe('Login gagal. Coba lagi.');
    expect(describeAuthError('   ')).toBe('Login gagal. Coba lagi.');
  });
});

describe('isProviderDisabledError', () => {
  it('detects the Supabase disabled-provider error', () => {
    expect(isProviderDisabledError(SUPABASE_DISABLED)).toBe(true);
    expect(isProviderDisabledError('unsupported provider')).toBe(true);
  });

  it('ignores unrelated errors', () => {
    expect(isProviderDisabledError('Network request failed')).toBe(false);
    expect(isProviderDisabledError(undefined)).toBe(false);
  });
});
