import 'server-only';

import { prisma } from '@/lib/db/client';

/**
 * The only workspace runtime: the Hugging Face Space `EXELYN404/exelyn-space`.
 * Its FastAPI engine exposes `/api/files/*`, `/api/terminal/exec` and
 * `/api/preview/*` behind a bearer token. There is no browser WebContainer and
 * no in-memory fallback: when the Space is unreachable the call fails loudly.
 */
const BASE_URL = `${process.env.HF_SANDBOX_URL || 'https://exelyn404-exelyn-space.hf.space'}`.replace(
  /\/+$/,
  '',
);
const ENV_PREFIX = (process.env.HF_SANDBOX_PREFIX || '').replace(/\/+$/, '');

/**
 * The Space serves the sandbox engine behind Gradio, and Gradio only proxies
 * `/gradio_api/*` to Python. A stale or empty `HF_SANDBOX_PREFIX` therefore
 * points every call at Gradio's own SPA, which answers 200 with HTML — the
 * request "succeeds", the JSON parse fails, and the workspace hangs.
 *
 * The prefix is resolved by asking each candidate for the health route and
 * keeping the one that answers JSON, so a wrong env value degrades to a probe
 * instead of a dead workspace.
 */
const PREFIX_CANDIDATES = Array.from(
  new Set([ENV_PREFIX, '/gradio_api/sandbox', '', '/sandbox'].filter((value) => value !== null)),
);

let resolvedPrefix: { value: string; at: number } | null = null;
const PREFIX_TTL_MS = 10 * 60_000;

async function probePrefix(prefix: string): Promise<string | null> {
  try {
    const response = await fetch(`${BASE_URL}${prefix}/api/health`, {
      headers: TOKEN ? { Authorization: `Bearer ${TOKEN}` } : {},
      signal: AbortSignal.timeout(8_000),
      cache: 'no-store',
    });
    const type = response.headers.get('content-type') || '';
    if (!type.includes('application/json')) return null;
    // 401 from the engine still proves the route exists.
    await response.arrayBuffer().catch(() => undefined);
    return prefix;
  } catch {
    return null;
  }
}

async function sandboxPrefix(): Promise<string> {
  const now = Date.now();
  if (resolvedPrefix && now - resolvedPrefix.at < PREFIX_TTL_MS) return resolvedPrefix.value;
  for (const candidate of PREFIX_CANDIDATES) {
    const found = await probePrefix(candidate);
    if (found !== null) {
      resolvedPrefix = { value: found, at: now };
      return found;
    }
  }
  resolvedPrefix = { value: ENV_PREFIX, at: now };
  return ENV_PREFIX;
}

export const HF_SANDBOX_URL = `${BASE_URL}${ENV_PREFIX}`;
const TOKEN = process.env.HF_SANDBOX_SECRET || process.env.HF_SANDBOX_TOKEN || '';

export interface SandboxFile { path: string; content: string }
export interface SandboxExecResult { output: string; exitCode: number }
export interface SandboxListEntry { name: string; path: string; type: 'file' | 'directory'; size: number; modified: number }
export type PreviewState = 'idle' | 'starting' | 'installing' | 'ready' | 'error' | 'stopped';
export interface SandboxPreviewStatus { state: PreviewState; url: string | null; port: number | null; error: string | null }

export const previewPort = 3000;

const IGNORED = /(^|\/)(node_modules|\.next|\.git|\.next-prod)(\/|$)/;
const HEALTH_TTL_MS = 20_000;
const WAKE_TIMEOUT_MS = 90_000;

let health: { at: number; ok: boolean } | null = null;
const active = new Set<string>();
const synced = new Set<string>();

async function call<T>(
  path: string,
  body?: Record<string, unknown>,
  timeoutMs = 120_000,
  method: 'GET' | 'POST' = body ? 'POST' : 'GET',
): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const prefix = await sandboxPrefix();
    const response = await fetch(`${BASE_URL}${prefix}${path}`, {
      method,
      headers: {
        'Content-Type': 'application/json',
        ...(TOKEN ? { Authorization: `Bearer ${TOKEN}` } : {}),
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
      signal: controller.signal,
      cache: 'no-store',
    });
    const text = await response.text();
    // An HTML body means the request never reached the engine: fail loudly
    // instead of trying to parse Gradio's front page as JSON.
    if ((response.headers.get('content-type') || '').includes('text/html')) {
      resolvedPrefix = null;
      throw new Error(`sandbox ${path} did not reach the engine (HTML response)`);
    }
    if (!response.ok) {
      throw new Error(`sandbox ${path} failed (${response.status}): ${text.slice(0, 200)}`);
    }
    return (text ? JSON.parse(text) : {}) as T;
  } finally {
    clearTimeout(timer);
  }
}

/** Wakes a sleeping Space; called when a workspace page opens. */
export async function wakeSandbox(force = false): Promise<boolean> {
  const now = Date.now();
  if (!force && health && now - health.at < HEALTH_TTL_MS) return health.ok;
  try {
    await call<{ status: string }>('/api/health', undefined, WAKE_TIMEOUT_MS);
    health = { at: now, ok: true };
  } catch {
    health = { at: now, ok: false };
  }
  return health.ok;
}

export async function isSandboxAvailable(): Promise<boolean> {
  return wakeSandbox();
}

export async function ensureSandbox(projectId: string) {
  await call('/api/files/list', { project_id: projectId, path: '' });
  active.add(projectId);
  return { projectId, name: projectId, status: 'running' as const, url: HF_SANDBOX_URL };
}

export async function existingSandbox(projectId: string) {
  return active.has(projectId) ? { projectId } : null;
}

async function writeOne(projectId: string, path: string, content: string): Promise<void> {
  await call('/api/files/write', { project_id: projectId, path, content });
}

export async function writeFiles(
  projectId: string,
  files: SandboxFile[],
  onProgress?: (done: number, total: number) => void,
): Promise<number> {
  const clean = files.filter((file) => file.path && !IGNORED.test(file.path));
  let done = 0;
  for (const file of clean) {
    await writeOne(projectId, file.path, file.content);
    onProgress?.(++done, clean.length);
  }
  active.add(projectId);
  return done;
}

export async function writeFile(projectId: string, path: string, content: string): Promise<void> {
  if (!path || IGNORED.test(path)) return;
  await writeOne(projectId, path, content);
  active.add(projectId);
}

export async function mirrorFileIfActive(projectId: string, path: string, content: string): Promise<void> {
  if (!active.has(projectId)) return;
  await writeFile(projectId, path, content).catch(() => undefined);
}

export async function mirrorDeleteIfActive(projectId: string, path: string): Promise<void> {
  if (!active.has(projectId) || !path || IGNORED.test(path)) return;
  await call('/api/files/delete', { project_id: projectId, path }).catch(() => undefined);
}

export async function readFile(projectId: string, path: string): Promise<string> {
  const data = await call<{ content: string }>('/api/files/read', { project_id: projectId, path });
  return data.content;
}

export async function editFile(
  projectId: string,
  path: string,
  oldText: string,
  newText: string,
  replaceAll = false,
): Promise<{ path: string; replacements: number }> {
  const data = await call<{ replacements?: number }>('/api/files/edit', {
    project_id: projectId,
    path,
    old_text: oldText,
    new_text: newText,
    replace_all: replaceAll,
  });
  return { path, replacements: data.replacements ?? 1 };
}

export async function deleteFile(projectId: string, path: string): Promise<void> {
  await call('/api/files/delete', { project_id: projectId, path });
}

export async function listFiles(projectId: string, dir = ''): Promise<SandboxListEntry[]> {
  const data = await call<{ files: SandboxListEntry[] }>('/api/files/list', {
    project_id: projectId,
    path: dir,
  });
  return (data.files ?? []).map((entry) => ({
    ...entry,
    modified: entry.modified && entry.modified < 10_000_000_000 ? entry.modified * 1000 : entry.modified,
  }));
}

export async function repoMap(projectId: string): Promise<{ map: string; files: number }> {
  const data = await call<{ map?: string; files?: number }>('/api/repo_map', { project_id: projectId });
  return { map: data.map ?? '', files: data.files ?? 0 };
}

export async function runCommand(
  projectId: string,
  command: string,
  cwd?: string,
  timeoutMs = 120_000,
): Promise<SandboxExecResult> {
  const data = await call<{ output?: string; exit_code?: number }>(
    '/api/terminal/exec',
    { project_id: projectId, command, cwd, timeout: Math.round(timeoutMs / 1000) },
    timeoutMs + 20_000,
  );
  active.add(projectId);
  return { output: data.output ?? '', exitCode: data.exit_code ?? 0 };
}

/**
 * Runs a command and hands its output to the browser as it is produced.
 *
 * The engine exposes the same command twice: `/api/terminal/stream` (SSE, one
 * event per line) and `/api/terminal/exec` (one buffered response). The stream
 * is preferred so `npm install` prints while it works; an older Space without
 * the streaming route falls back to the buffered call instead of failing.
 */
export async function runCommandStream(
  projectId: string,
  command: string,
  cwd?: string,
  timeoutMs = 300_000,
): Promise<ReadableStream<Uint8Array>> {
  const encoder = new TextEncoder();
  const prefix = await sandboxPrefix();
  let response: globalThis.Response | null = null;
  try {
    response = await fetch(`${BASE_URL}${prefix}/api/terminal/stream`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(TOKEN ? { Authorization: `Bearer ${TOKEN}` } : {}),
      },
      body: JSON.stringify({
        project_id: projectId,
        command,
        cwd,
        timeout: Math.round(timeoutMs / 1000),
      }),
      cache: 'no-store',
      signal: AbortSignal.timeout(timeoutMs + 20_000),
    });
  } catch {
    response = null;
  }

  const contentType = response?.headers.get('content-type') ?? '';
  if (!response || !response.ok || !response.body || contentType.includes('text/html')) {
    const result = await runCommand(projectId, command, cwd, timeoutMs);
    const body = `${result.output}${result.output.endsWith('\n') ? '' : '\n'}[exit ${result.exitCode}]\n`;
    return new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(encoder.encode(body));
        controller.close();
      },
    });
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  return new ReadableStream<Uint8Array>({
    async pull(controller) {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) {
          if (buffer.trim()) controller.enqueue(encoder.encode(buffer));
          controller.close();
          return;
        }
        buffer += decoder.decode(value, { stream: true });
        const events = buffer.split('\n\n');
        buffer = events.pop() ?? '';
        let out = '';
        for (const event of events) {
          const line = event.split('\n').find((row) => row.startsWith('data: '));
          if (!line) continue;
          try {
            const parsed = JSON.parse(line.slice(6)) as { output?: string; exit_code?: number };
            if (typeof parsed.output === 'string') out += parsed.output;
            if (typeof parsed.exit_code === 'number') {
              out += `${out.endsWith('\n') || out === '' ? '' : '\n'}[exit ${parsed.exit_code}]\n`;
            }
          } catch {
            // Keep an unparsable line visible rather than dropping it.
            out += `${line.slice(6)}\n`;
          }
        }
        if (out) {
          controller.enqueue(encoder.encode(out));
          return;
        }
      }
    },
    async cancel() {
      await reader.cancel().catch(() => undefined);
    },
  });
}

/**
 * Pushes the project's stored files into the sandbox before a preview boots.
 *
 * The agent writes to Postgres; the engine only sees what is written to its own
 * disk. Without this the preview answered "Workspace has no package.json yet"
 * for every project the agent had just created.
 */
export async function syncProjectFiles(projectId: string, force = false): Promise<number> {
  if (!force && synced.has(projectId)) return 0;
  const rows = await prisma.projectFile.findMany({
    where: { projectId },
    select: { path: true, content: true },
  });
  const files = rows
    .filter((row) => row.path && !IGNORED.test(row.path))
    .map((row) => ({ path: row.path, content: row.content ?? '' }));
  if (files.length > 0) await writeFiles(projectId, files);
  synced.add(projectId);
  return files.length;
}

const status = (value: Partial<SandboxPreviewStatus>): SandboxPreviewStatus => ({
  state: 'idle', url: null, port: null, error: null, ...value,
});

/**
 * The engine answers with a path (`/preview/{id}/`), but only `/gradio_api/*`
 * reaches Python from outside — anything else is answered by Gradio's own SPA,
 * which is why the preview iframe showed the Gradio page. Prefix it.
 */
async function absolutePreviewUrl(url: string | null): Promise<string | null> {
  if (!url) return null;
  if (/^https?:/i.test(url)) return url;
  const prefix = await sandboxPrefix();
  const path = url.startsWith('/') ? url : `/${url}`;
  const withPrefix = prefix && !path.startsWith(`${prefix}/`) ? `${prefix}${path}` : path;
  return `${BASE_URL}${withPrefix}`;
}

export async function startPreview(projectId: string, force = false): Promise<SandboxPreviewStatus> {
  await syncProjectFiles(projectId);
  const data = await call<SandboxPreviewStatus>('/api/preview/start', { project_id: projectId, force }, 180_000);
  return status({ ...data, url: await absolutePreviewUrl(data.url) });
}

export async function startInstall(projectId: string): Promise<void> {
  await runCommand(projectId, 'npm install --no-audit --no-fund', undefined, 240_000);
}

export async function previewStatus(projectId: string): Promise<SandboxPreviewStatus> {
  const data = await call<SandboxPreviewStatus>('/api/preview/status', { project_id: projectId });
  return status({ ...data, url: await absolutePreviewUrl(data.url) });
}

export async function stopPreview(projectId: string): Promise<void> {
  await call('/api/preview/stop', { project_id: projectId }).catch(() => undefined);
}

export async function previewUpstream(projectId: string): Promise<string | null> {
  const state = await previewStatus(projectId).catch(() => null);
  return state?.url ?? null;
}

export async function destroySandbox(projectId: string): Promise<void> {
  active.delete(projectId);
  synced.delete(projectId);
  await stopPreview(projectId);
}

export async function sweepIdle(): Promise<void> {
  for (const projectId of Array.from(active)) {
    if (!synced.has(projectId)) await destroySandbox(projectId);
  }
}

export async function devLog(projectId: string, lines = 60): Promise<string> {
  const result = await runCommand(
    projectId,
    `tail -n ${lines} .exelyn-preview.log 2>/dev/null || tail -n ${lines} /tmp/exelyn-preview-${projectId}.log 2>/dev/null || true`,
    undefined,
    15_000,
  );
  return result.output;
}
