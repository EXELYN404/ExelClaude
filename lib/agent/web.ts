/**
 * Web tools for the agent: read a public page, and search when a key is set.
 *
 * The agent runs server-side, so a user-supplied URL is an SSRF vector: only
 * public http(s) hosts are allowed, redirects are followed manually and
 * re-checked, and the body is capped before it is parsed.
 */

const FETCH_TIMEOUT_MS = 15_000;
const MAX_BODY_BYTES = 2_000_000;
const MAX_TEXT_CHARS = 20_000;
const MAX_REDIRECTS = 3;

const PRIVATE_HOST = /^(localhost|.*\.localhost|.*\.internal|.*\.local|0\.0\.0\.0|127\.|10\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.|\[?::1\]?|\[?fc|\[?fd)/i;

export class UnsafeUrlError extends Error {
  constructor(url: string) {
    super(`Refusing to fetch ${url}: only public http(s) URLs are allowed`);
    this.name = 'UnsafeUrlError';
  }
}

export function assertPublicUrl(raw: string): URL {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new UnsafeUrlError(raw);
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new UnsafeUrlError(raw);
  if (url.username || url.password) throw new UnsafeUrlError(raw);
  if (PRIVATE_HOST.test(url.hostname)) throw new UnsafeUrlError(raw);
  return url;
}

export function htmlToText(html: string): string {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<\/(p|div|li|h[1-6]|tr|section|article)>/gi, '\n')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/[ \t\f\v]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export interface WebFetchResult {
  url: string;
  status: number;
  contentType: string;
  text: string;
  truncated: boolean;
}

export async function fetchReadablePage(raw: string): Promise<WebFetchResult> {
  let current = assertPublicUrl(raw);

  for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
    const response = await fetch(current, {
      redirect: 'manual',
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
      headers: { 'user-agent': 'EXELYN-AI/1.0 (+agent web_fetch)', accept: 'text/html,text/plain,*/*' },
    });

    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get('location');
      if (!location) break;
      current = assertPublicUrl(new URL(location, current).toString());
      continue;
    }

    const contentType = response.headers.get('content-type') ?? '';
    const buffer = await response.arrayBuffer();
    const body = Buffer.from(buffer.slice(0, MAX_BODY_BYTES)).toString('utf8');
    const isHtml = /html|xml/i.test(contentType);
    const text = isHtml ? htmlToText(body) : body.trim();

    return {
      url: current.toString(),
      status: response.status,
      contentType,
      text: text.slice(0, MAX_TEXT_CHARS),
      truncated: text.length > MAX_TEXT_CHARS,
    };
  }

  throw new Error(`Too many redirects while fetching ${raw}`);
}

export interface WebSearchHit {
  title: string;
  url: string;
  snippet: string;
}

export async function searchWeb(query: string, limit = 5): Promise<WebSearchHit[]> {
  const key = process.env.TAVILY_API_KEY;
  if (!key) throw new Error('web_search is not configured (TAVILY_API_KEY is missing)');

  const response = await fetch('https://api.tavily.com/search', {
    method: 'POST',
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      api_key: key,
      query,
      max_results: Math.min(Math.max(limit, 1), 10),
      search_depth: 'basic',
    }),
  });
  if (!response.ok) throw new Error(`web_search failed with HTTP ${response.status}`);

  const payload = (await response.json()) as { results?: Array<{ title?: string; url?: string; content?: string }> };
  return (payload.results ?? []).map((hit) => ({
    title: hit.title ?? '',
    url: hit.url ?? '',
    snippet: (hit.content ?? '').slice(0, 600),
  }));
}
