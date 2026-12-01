import 'server-only';

import { prisma } from '@/lib/db/client';

/**
 * The only workspace runtime: a Hugging Face Space running the FastAPI
 * workspace/terminal/preview server on port 7860. There is no browser
 * WebContainer and no in-memory fallback — if the Space is unreachable the call
 * fails loudly instead of silently degrading.
 */
export const HF_SANDBOX_URL = (
  process.env.HF_SANDBOX_URL || 'https://exelyn404-exelyn-space.hf.space'
).replace(/\/+$/, '');
const TOKEN = process.env.HF_SANDBOX_TOKEN || process.env.HF_TOKEN || '';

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

async function request<T>(
  path: string,
  init: RequestInit = {},
  timeoutMs = 120_000,
): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(`${HF_SANDBOX_URL}${path}`, {
      ...init,
      headers: {
        'Content-Type': 'application/json',
        ...(TOKEN ? { Authorization: `Bearer ${TOKEN}` } : {}),
        ...(init.headers ?? {}),
      },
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

/**
 * Wakes a sleeping Space and reports whether the server answers. Called when the
 * workspace opens, so the first prompt never pays the cold start.
 */
export async function wakeSandbox(force = false): Promise<boolean> {
  const now = Date.now();
  if (!force && health && now - health.at < HEALTH_TTL_MS) return health.ok;
  try {
    await request<{ status: string }>('/health', { method: 'GET' }, WAKE_TIMEOUT_MS);
    health = { at: now, ok: true };
  } catch {
    health = { at: now, ok: false };
  }
  return health.ok;
}

export async function isSandboxAvailable(): Promise<boolean> {
  return wakeSandbox();
}

export async function ensureSandbox(
  projectId: string,
): Promise<{ projectId: string; name: string; status: 'running'; url: string }> {
  await request(`/sandbox/${encodeURIComponent(projectId)}/ensure`, { method: 'POST' });
  active.add(projectId);
  return { projectId, name: projectId, status: 'running', url: HF_SANDBOX_URL };
}

export async function existingSandbox(projectId: string): Promise<{ projectId: string } | null> {
  if (!active.has(projectId)) return null;
  return { projectId };
}

export async function writeFiles(
  projectId: string,
  files: SandboxFile[],
  onProgress?: (done: number, total: number) => void,
): Promise<number> {
  const clean = files.filter((file) => file.path && !IGNORED.test(file.path));
  await request(`/sandbox/${encodeURIComponent(projectId)}/files`, {
    method: 'POST',
    body: JSON.stringify({ files: clean }),
  }, 300_000);
  active.add(projectId);
  onProgress?.(clean.length, clean.length);
  return clean.length;
}

export async function writeFile(projectId: string, path: string, content: string): Promise<void> {
  if (!path || IGNORED.test(path)) return;
  await request(`/sandbox/${encodeURIComponent(projectId)}/file`, {
    method: 'PUT',
    body: JSON.stringify({ path, content }),
  });
  active.add(projectId);
}

export async function mirrorFileIfActive(projectId: string, path: string, content: string): Promise<void> {
  if (!active.has(projectId)) return;
  await writeFile(projectId, path, content).catch(() => undefined);
}

export async function mirrorDeleteIfActive(projectId: string, path: string): Promise<void> {
  if (!active.has(projectId) || !path || IGNORED.test(path)) return;
  await request(`/sandbox/${encodeURIComponent(projectId)}/file?path=${encodeURIComponent(path)}`, {
    method: 'DELETE',
  }).catch(() => undefined);
}

export async function readFile(projectId: string, path: string): Promise<string> {
  const data = await request<{ content: string }>(
    `/sandbox/${encodeURIComponent(projectId)}/file?path=${encodeURIComponent(path)}`,
  );
  return data.content;
}

export async function editFile(
  projectId: string,
  path: string,
  oldText: string,
  newText: string,
  replaceAll = false,
): Promise<{ path: string; replacements: number }> {
  const current = await readFile(projectId, path);
  if (!current.includes(oldText)) throw new Error(`edit target not found in ${path}`);
  const replacements = replaceAll ? current.split(oldText).length - 1 : 1;
  const next = replaceAll ? current.split(oldText).join(newText) : current.replace(oldText, newText);
  await writeFile(projectId, path, next);
  return { path, replacements };
}

export async function deleteFile(projectId: string, path: string): Promise<void> {
  await request(`/sandbox/${encodeURIComponent(projectId)}/file?path=${encodeURIComponent(path)}`, {
    method: 'DELETE',
  });
}

export async function listFiles(projectId: string, dir = ''): Promise<SandboxListEntry[]> {
  const data = await request<{ entries: SandboxListEntry[] }>(
    `/sandbox/${encodeURIComponent(projectId)}/list?dir=${encodeURIComponent(dir)}`,
  );
  return data.entries;
}

export async function repoMap(projectId: string): Promise<{ map: string; files: number }> {
  const rows = await prisma.projectFile.findMany({
    where: { projectId },
    select: { path: true, content: true },
    orderBy: { path: 'asc' },
  });
  const map = rows
    .map((row: { path: string; content: string }) => {
      const exports = Array.from(
        row.content.matchAll(/export\s+(?:default\s+)?(?:async\s+)?(?:function|const|class|type|interface)\s+([A-Za-z0-9_]+)/g),
      ).map((match: RegExpMatchArray) => match[1]);
      return exports.length > 0 ? `${row.path}: ${exports.join(', ')}` : row.path;
    })
    .join('\n');
  return { map, files: rows.length };
}

export async function runCommand(
  projectId: string,
  command: string,
  cwd?: string,
  timeoutMs = 120_000,
): Promise<SandboxExecResult> {
  const data = await request<SandboxExecResult>(
    `/sandbox/${encodeURIComponent(projectId)}/exec`,
    { method: 'POST', body: JSON.stringify({ command, cwd, timeoutMs }) },
    timeoutMs + 15_000,
  );
  active.add(projectId);
  return { output: data.output ?? '', exitCode: data.exitCode ?? 0 };
}

export async function runCommandStream(
  projectId: string,
  command: string,
  cwd?: string,
  timeoutMs = 300_000,
): Promise<ReadableStream<Uint8Array>> {
  const response = await fetch(`${HF_SANDBOX_URL}/sandbox/${encodeURIComponent(projectId)}/stream`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(TOKEN ? { Authorization: `Bearer ${TOKEN}` } : {}),
    },
    body: JSON.stringify({ command, cwd, timeoutMs }),
    cache: 'no-store',
  });
  if (!response.ok || !response.body) {
    throw new Error(`sandbox stream failed (${response.status})`);
  }
  active.add(projectId);
  return response.body;
}

export async function syncProjectFiles(projectId: string): Promise<void> {
  if (synced.has(projectId)) return;
  const rows = await prisma.projectFile.findMany({
    where: { projectId },
    select: { path: true, content: true },
    orderBy: { path: 'asc' },
  });
  await writeFiles(projectId, rows);
  synced.add(projectId);
}

const status = (value: Partial<SandboxPreviewStatus>): SandboxPreviewStatus => ({
  state: 'idle', url: null, port: null, error: null, ...value,
});

export async function startPreview(projectId: string, force = false): Promise<SandboxPreviewStatus> {
  await syncProjectFiles(projectId);
  const data = await request<SandboxPreviewStatus>(
    `/sandbox/${encodeURIComponent(projectId)}/preview/start`,
    { method: 'POST', body: JSON.stringify({ force }) },
    180_000,
  );
  return status(data);
}

export async function startInstall(projectId: string): Promise<void> {
  await request(`/sandbox/${encodeURIComponent(projectId)}/install`, { method: 'POST' }, 240_000);
}

export async function previewStatus(projectId: string): Promise<SandboxPreviewStatus> {
  const data = await request<SandboxPreviewStatus>(`/sandbox/${encodeURIComponent(projectId)}/preview`);
  return status(data);
}

export async function stopPreview(projectId: string): Promise<void> {
  await request(`/sandbox/${encodeURIComponent(projectId)}/preview/stop`, { method: 'POST' }).catch(() => undefined);
}

export async function previewUpstream(projectId: string): Promise<string | null> {
  if (!active.has(projectId)) return null;
  return `${HF_SANDBOX_URL}/preview/${encodeURIComponent(projectId)}/`;
}

export async function destroySandbox(projectId: string): Promise<void> {
  active.delete(projectId);
  synced.delete(projectId);
  await request(`/sandbox/${encodeURIComponent(projectId)}`, { method: 'DELETE' }).catch(() => undefined);
}

export async function sweepIdle(): Promise<void> {
  for (const projectId of Array.from(active)) {
    if (!synced.has(projectId)) await destroySandbox(projectId);
  }
}

export async function devLog(projectId: string, lines = 60): Promise<string> {
  const data = await request<{ output: string }>(
    `/sandbox/${encodeURIComponent(projectId)}/devlog?lines=${lines}`,
  );
  return data.output ?? '';
}
