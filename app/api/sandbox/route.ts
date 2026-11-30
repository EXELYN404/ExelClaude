/**
 * POST /api/sandbox
 *
 * Thin, authenticated proxy in front of the Hugging Face sandbox Space. The
 * shared secret stays on the server; the browser only ever talks to this route.
 */

import { NextResponse } from 'next/server';
import { isHttpError, requireProjectAccess, requireUser } from '@/lib/auth/guards';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const PROJECT_ID_RE = /^[A-Za-z0-9_-]{1,64}$/;
const DEFAULT_TIMEOUT_MS = 30_000;

type Payload = Record<string, unknown>;

interface ActionRoute {
  path: string;
  /** Project-scoped actions must pass the project access check. */
  projectScoped: boolean;
  timeoutMs?: number;
  body?: (payload: Payload, projectId: string) => Payload;
}

function asString(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

function requireString(value: unknown, field: string): string {
  if (typeof value !== 'string' || !value.trim()) throw new Error(`'${field}' is required`);
  return value;
}

const ACTIONS: Record<string, ActionRoute> = {
  health: { path: '/api/health', projectScoped: false, timeoutMs: 8_000 },
  repo_map: {
    path: '/api/repo_map',
    projectScoped: true,
    timeoutMs: 20_000,
    body: (_payload, projectId) => ({ project_id: projectId }),
  },
  list_files: {
    path: '/api/files/list',
    projectScoped: true,
    body: (payload, projectId) => ({ project_id: projectId, path: asString(payload.path) }),
  },
  read_file: {
    path: '/api/files/read',
    projectScoped: true,
    body: (payload, projectId) => ({ project_id: projectId, path: requireString(payload.path, 'path') }),
  },
  write_file: {
    path: '/api/files/write',
    projectScoped: true,
    timeoutMs: 45_000,
    body: (payload, projectId) => ({
      project_id: projectId,
      path: requireString(payload.path, 'path'),
      content: asString(payload.content),
    }),
  },
  edit_file: {
    path: '/api/files/edit',
    projectScoped: true,
    body: (payload, projectId) => ({
      project_id: projectId,
      path: requireString(payload.path, 'path'),
      old_text: requireString(payload.oldText, 'oldText'),
      new_text: asString(payload.newText),
      replace_all: Boolean(payload.replaceAll),
    }),
  },
  delete_file: {
    path: '/api/files/delete',
    projectScoped: true,
    body: (payload, projectId) => ({ project_id: projectId, path: requireString(payload.path, 'path') }),
  },
  run_command: {
    path: '/api/terminal/exec',
    projectScoped: true,
    timeoutMs: 150_000,
    body: (payload, projectId) => ({
      project_id: projectId,
      command: requireString(payload.command, 'command'),
      cwd: asString(payload.cwd),
      timeout: Number(payload.timeout) || 120,
    }),
  },
  start_preview: {
    path: '/api/preview/start',
    projectScoped: true,
    body: (payload, projectId) => ({ project_id: projectId, force: Boolean(payload.force) }),
  },
  stop_preview: {
    path: '/api/preview/stop',
    projectScoped: true,
    body: (_payload, projectId) => ({ project_id: projectId }),
  },
  preview_status: {
    path: '/api/preview/status',
    projectScoped: true,
    body: (_payload, projectId) => ({ project_id: projectId }),
  },
};

function sandboxEndpoint(): { url: string; secret: string } {
  const url = (process.env.HF_SANDBOX_URL || '').trim().replace(/\/+$/, '');
  const secret = (process.env.HF_SANDBOX_SECRET || '').trim();
  if (!url || !secret) {
    throw new Error('Sandbox server is not configured (HF_SANDBOX_URL / HF_SANDBOX_SECRET)');
  }
  // Spaces served through Gradio only forward /gradio_api/* to the Python app.
  const prefix = (process.env.HF_SANDBOX_PREFIX || '').trim().replace(/\/+$/, '');
  return { url: `${url}${prefix}`, secret };
}

async function callSandbox<T>(route: ActionRoute, body: Payload | undefined): Promise<T> {
  const { url, secret } = sandboxEndpoint();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), route.timeoutMs ?? DEFAULT_TIMEOUT_MS);
  try {
    const response = await fetch(`${url}${route.path}`, {
      method: body ? 'POST' : 'GET',
      headers: {
        Authorization: `Bearer ${secret}`,
        ...(body ? { 'Content-Type': 'application/json' } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
      signal: controller.signal,
      cache: 'no-store',
    });
    const text = await response.text();
    const parsed = text ? (JSON.parse(text) as unknown) : null;
    if (!response.ok) {
      const detail =
        parsed && typeof parsed === 'object' && 'detail' in parsed
          ? String((parsed as { detail: unknown }).detail)
          : text.slice(0, 500);
      throw new Error(detail || `Sandbox responded with ${response.status}`);
    }
    return parsed as T;
  } finally {
    clearTimeout(timer);
  }
}

export async function POST(request: Request) {
  let payload: Payload;
  try {
    payload = (await request.json()) as Payload;
  } catch {
    return NextResponse.json({ success: false, error: 'Invalid JSON body' }, { status: 400 });
  }

  const action = asString(payload.action);
  const route = ACTIONS[action];
  if (!route) {
    return NextResponse.json({ success: false, error: `Unknown action '${action}'` }, { status: 400 });
  }

  try {
    const projectId = asString(payload.projectId);
    if (route.projectScoped) {
      if (!PROJECT_ID_RE.test(projectId)) {
        return NextResponse.json({ success: false, error: 'Invalid projectId' }, { status: 400 });
      }
      await requireProjectAccess(projectId);
    } else {
      await requireUser();
    }

    const body = route.body?.(payload, projectId);
    const data = await callSandbox<unknown>(route, body);
    return NextResponse.json({ success: true, data });
  } catch (error) {
    if (isHttpError(error)) {
      return NextResponse.json({ success: false, error: error.message }, { status: error.status });
    }
    const message = error instanceof Error ? error.message : 'Sandbox request failed';
    console.error('[sandbox] action failed:', action, message);
    return NextResponse.json({ success: false, error: message }, { status: 502 });
  }
}
