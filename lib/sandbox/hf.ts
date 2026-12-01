import 'server-only';

/**
 * The only workspace runtime: the Hugging Face Space `EXELYN404/exelyn-space`.
 * Its FastAPI engine exposes `/api/files/*`, `/api/terminal/exec` and
 * `/api/preview/*` behind a bearer token. There is no browser WebContainer and
 * no in-memory fallback: when the Space is unreachable the call fails loudly.
 */
const PREFIX = (process.env.HF_SANDBOX_PREFIX || '').replace(/\/+$/, '');
export const HF_SANDBOX_URL = `${
  process.env.HF_SANDBOX_URL || 'https://exelyn404-exelyn-space.hf.space'
}`.replace(/\/+$/, '') + PREFIX;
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
    const response = await fetch(`${HF_SANDBOX_URL}${path}`, {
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

export async function runCommandStream(
  projectId: string,
  command: string,
  cwd?: string,
  timeoutMs = 300_000,
): Promise<ReadableStream<Uint8Array>> {
  const result = await runCommand(projectId, command, cwd, timeoutMs);
  const body = `${result.output}${result.output.endsWith('\n') ? '' : '\n'}[exit ${result.exitCode}]\n`;
  return new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(new TextEncoder().encode(body));
      controller.close();
    },
  });
}

export async function syncProjectFiles(projectId: string): Promise<void> {
  if (synced.has(projectId)) return;
  synced.add(projectId);
}

const status = (value: Partial<SandboxPreviewStatus>): SandboxPreviewStatus => ({
  state: 'idle', url: null, port: null, error: null, ...value,
});

export async function startPreview(projectId: string, force = false): Promise<SandboxPreviewStatus> {
  await syncProjectFiles(projectId);
  const data = await call<SandboxPreviewStatus>('/api/preview/start', { project_id: projectId, force }, 180_000);
  return status({ ...data, url: data.url ? new URL(data.url, HF_SANDBOX_URL).toString() : null });
}

export async function startInstall(projectId: string): Promise<void> {
  await runCommand(projectId, 'npm install --no-audit --no-fund', undefined, 240_000);
}

export async function previewStatus(projectId: string): Promise<SandboxPreviewStatus> {
  const data = await call<SandboxPreviewStatus>('/api/preview/status', { project_id: projectId });
  return status({ ...data, url: data.url ? new URL(data.url, HF_SANDBOX_URL).toString() : null });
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
