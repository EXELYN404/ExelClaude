/**
 * GET /api/sandbox/preview/{projectId}/{...path}
 *
 * Streams the Vercel Sandbox dev server through the app origin. The iframe then
 * stays same-origin (so the user's session and the app's CSP still apply) and
 * the sandbox preview domain is never exposed to a third-party frame.
 */

import { isHttpError, requireProjectAccess } from '@/lib/auth/guards';
import { previewUpstream } from '@/lib/sandbox/hf';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 300;

const PROJECT_ID_RE = /^[A-Za-z0-9_-]{1,64}$/;
const DROP_HEADERS = new Set([
  'content-encoding',
  'content-length',
  'transfer-encoding',
  'connection',
  'keep-alive',
  'set-cookie',
  'content-security-policy',
  'content-security-policy-report-only',
]);

interface RouteContext {
  params: Promise<{ path: string[] }>;
}

function errorResponse(status: number, message: string): Response {
  return new Response(JSON.stringify({ success: false, error: message }), {
    status,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  });
}

async function proxy(request: Request, context: RouteContext): Promise<Response> {
  const { path } = await context.params;
  const [projectId, ...rest] = path ?? [];
  if (!projectId || !PROJECT_ID_RE.test(projectId)) {
    return errorResponse(400, 'Invalid project id');
  }

  try {
    await requireProjectAccess(projectId);
  } catch (error) {
    if (isHttpError(error)) return errorResponse(error.status, error.message);
    return errorResponse(500, 'Preview authorisation failed');
  }

  const upstreamBase = await previewUpstream(projectId);
  if (!upstreamBase) {
    return errorResponse(503, 'The preview sandbox is not running. Start the preview first.');
  }

  const suffix = rest.length ? `/${rest.join('/')}` : '/';
  const search = new URL(request.url).search;
  // `previewUpstream` already ends with a slash; appending the request suffix
  // verbatim produced `.../preview/{id}//`, which the engine answered with its
  // own landing page instead of the app.
  const base = upstreamBase.replace(/\/+$/, '');
  const target = `${base}${suffix}${search}`;
  const prefix = `/api/sandbox/preview/${projectId}`;

  const headers = new Headers();
  for (const name of ['content-type', 'accept', 'range', 'accept-language']) {
    const value = request.headers.get(name);
    if (value) headers.set(name, value);
  }
  headers.set('x-forwarded-prefix', prefix);
  headers.set('x-forwarded-host', new URL(request.url).host);

  const method = request.method.toUpperCase();
  const body = method === 'GET' || method === 'HEAD' ? undefined : await request.arrayBuffer();

  let upstream: Response;
  try {
    upstream = await fetch(target, { method, headers, body, redirect: 'manual', cache: 'no-store' });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Sandbox unreachable';
    return errorResponse(502, message);
  }

  const responseHeaders = new Headers();
  upstream.headers.forEach((value, key) => {
    if (!DROP_HEADERS.has(key.toLowerCase())) responseHeaders.set(key, value);
  });
  responseHeaders.set('Cache-Control', 'no-store');

  // Next.js answers with absolute asset paths ("/_next/…"); rebase them on the
  // proxy prefix so the iframe keeps loading its own bundles.
  const location = upstream.headers.get('location');
  if (location && location.startsWith('/') && !location.startsWith('//')) {
    responseHeaders.set('location', `${prefix}${location}`);
  }

  return new Response(upstream.body, {
    status: upstream.status,
    statusText: upstream.statusText,
    headers: responseHeaders,
  });
}

export const GET = proxy;
export const HEAD = proxy;
export const POST = proxy;
export const PUT = proxy;
export const PATCH = proxy;
export const DELETE = proxy;
