import { afterEach, describe, expect, it, vi } from 'vitest';

import { UnsafeUrlError, assertPublicUrl, fetchReadablePage, htmlToText } from '@/lib/agent/web';

describe('assertPublicUrl', () => {
  it('accepts a normal public URL', () => {
    expect(assertPublicUrl('https://nextjs.org/docs').hostname).toBe('nextjs.org');
  });

  it.each([
    'http://localhost:3000/',
    'http://127.0.0.1/',
    'http://169.254.169.254/latest/meta-data/',
    'http://10.0.0.5/',
    'http://192.168.1.1/',
    'http://172.16.0.1/',
    'http://service.internal/',
    'file:///etc/passwd',
    'ftp://example.com/',
    'https://user:pass@example.com/',
  ])('refuses %s', (url) => {
    expect(() => assertPublicUrl(url)).toThrow(UnsafeUrlError);
  });
});

describe('htmlToText', () => {
  it('drops scripts, styles and tags but keeps the words', () => {
    const text = htmlToText(
      '<html><head><style>body{color:red}</style><script>alert(1)</script></head>' +
        '<body><h1>Judul</h1><p>Halo&nbsp;dunia &amp; teman</p><p>Baris dua</p></body></html>',
    );
    expect(text).not.toContain('alert');
    expect(text).not.toContain('color:red');
    expect(text).toContain('Judul');
    expect(text).toContain('Halo dunia & teman');
    expect(text.split('\n').filter(Boolean)).toHaveLength(3);
  });
});

describe('fetchReadablePage', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('re-checks every redirect instead of trusting the first hop', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(null, { status: 302, headers: { location: 'http://169.254.169.254/' } })),
    );

    await expect(fetchReadablePage('https://example.com/')).rejects.toThrow(UnsafeUrlError);
  });

  it('returns capped plain text for an HTML page', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('<p>hello</p>', { status: 200, headers: { 'content-type': 'text/html' } })),
    );

    const page = await fetchReadablePage('https://example.com/');
    expect(page.status).toBe(200);
    expect(page.text).toBe('hello');
    expect(page.truncated).toBe(false);
  });
});
