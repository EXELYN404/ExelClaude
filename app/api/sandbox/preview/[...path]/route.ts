/**
 * GET /api/sandbox/preview/{projectId}/{...path}
 *
 * Streams the sandbox dev server through the app origin so the preview iframe
 * stays same-origin (and therefore keeps the user's session) while the sandbox
 * secret never leaves the server.
 */

import { isHttpError, requireProjectAccess } from '@/lib/auth/guards';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const PROJECT_ID_RE = /^[A-Za-z0-9_-]{1,64}$/;
const DROP_HEADERS = new Set([
  'content-encoding',
  'content-length',
  'transfer-encoding',
  'connection',
  'keep-alive',
  'set-cookie',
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

  const base = (process.env.HF_SANDBOX_URL || '').trim().replace(/\/+$/, '');
  const secret = (process.env.HF_SANDBOX_SECRET || '').trim();
  if (!base || !secret) {
    return errorResponse(503, 'Sandbox server is not configured');
  }

  const upstreamPrefix = (process.env.HF_SANDBOX_PREFIX || '').trim().replace(/\/+$/, '');
  const suffix = rest.length ? `/${rest.join('/')}` : '/';
  const search = new URL(request.url).search;
  const target = `${base}${upstreamPrefix}/preview/${projectId}${suffix}${search}`;
  const prefix = `/api/sandbox/preview/${projectId}`;

  const headers = new Headers();
  const contentType = request.headers.get('content-type');
  const accept = request.headers.get('accept');
  const range = request.headers.get('range');
  if (contentType) headers.set('content-type', contentType);
  if (accept) headers.set('accept', accept);
  if (range) headers.set('range', range);
  headers.set('authorization', `Bearer ${secret}`);
  headers.set('x-forwarded-prefix', prefix);

  const method = request.method.toUpperCase();
  const body =
    method === 'GET' || method === 'HEAD' ? undefined : await request.arrayBuffer();

  let upstream: Response;
  try {
    upstream = await fetch(target, {
      method,
      headers,
      body,
      redirect: 'manual',
      cache: 'no-store',
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Sandbox unreachable';
    return errorResponse(502, message);
  }

  const responseHeaders = new Headers();
  upstream.headers.forEach((value, key) => {
    if (!DROP_HEADERS.has(key.toLowerCase())) responseHeaders.set(key, value);
  });
  responseHeaders.set('Cache-Control', 'no-store');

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
