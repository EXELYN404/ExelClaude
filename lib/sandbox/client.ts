/**
 * Browser client for the project's Vercel Sandbox.
 *
 * Everything goes through `/api/sandbox` so the Vercel credentials stay on the
 * server and the project stays behind the app's auth. Long output is streamed
 * from `/api/sandbox/exec`.
 */

export type SandboxMode = 'server' | null;

export interface SandboxFile {
  path: string;
  content: string;
}

export interface SandboxListEntry {
  name: string;
  path: string;
  type: 'file' | 'directory';
  size: number;
  modified: number;
}

export interface SandboxExecResult {
  output: string;
  exitCode: number;
}

export interface SandboxPreviewStatus {
  state: 'idle' | 'starting' | 'installing' | 'ready' | 'error' | 'stopped';
  url: string | null;
  port: number | null;
  error: string | null;
}

interface Envelope<T> {
  success: boolean;
  data?: T;
  error?: string;
}

const ENDPOINT = '/api/sandbox';
const EXEC_ENDPOINT = '/api/sandbox/exec';
const PREVIEW_PREFIX = '/api/sandbox/preview';
const HEALTH_TTL_MS = 30_000;

export const previewUrlFor = (projectId: string): string => `${PREVIEW_PREFIX}/${projectId}/`;

async function post<T>(payload: Record<string, unknown>, timeoutMs = 60_000): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: controller.signal,
      cache: 'no-store',
    });
    const body = (await response.json().catch(() => null)) as Envelope<T> | null;
    if (!response.ok || !body?.success) {
      throw new Error(body?.error || `Sandbox request failed (${response.status})`);
    }
    return (body.data ?? ({} as T)) as T;
  } finally {
    clearTimeout(timer);
  }
}

class SandboxClient {
  private lastHealth: { at: number; ok: boolean } | null = null;

  /** Cheap probe: is the server allowed to talk to Vercel Sandbox at all? */
  async available(force = false): Promise<boolean> {
    const now = Date.now();
    if (!force && this.lastHealth && now - this.lastHealth.at < HEALTH_TTL_MS) {
      return this.lastHealth.ok;
    }
    try {
      const data = await post<{ status: string }>({ action: 'health' }, 8_000);
      const ok = data.status === 'ok';
      this.lastHealth = { at: now, ok };
      return ok;
    } catch {
      this.lastHealth = { at: now, ok: false };
      return false;
    }
  }

  resetHealth(): void {
    this.lastHealth = null;
  }

  /** File paths with the symbols each one declares (max ~2000 chars). */
  repoMap(projectId: string): Promise<{ map: string; files: number }> {
    return post({ action: 'repo_map', projectId }, 20_000);
  }

  listFiles(projectId: string, path = ''): Promise<{ files: SandboxListEntry[] }> {
    return post({ action: 'list_files', projectId, path });
  }

  readFile(projectId: string, path: string): Promise<{ path: string; content: string }> {
    return post({ action: 'read_file', projectId, path });
  }

  writeFile(projectId: string, path: string, content: string): Promise<{ path: string; bytes: number }> {
    return post({ action: 'write_file', projectId, path, content }, 60_000);
  }

  editFile(
    projectId: string,
    path: string,
    oldText: string,
    newText: string,
    replaceAll = false,
  ): Promise<{ path: string; replacements: number }> {
    return post({ action: 'edit_file', projectId, path, oldText, newText, replaceAll });
  }

  deleteFile(projectId: string, path: string): Promise<{ path?: string; deleted: boolean }> {
    return post({ action: 'delete_file', projectId, path });
  }

  async runCommand(
    projectId: string,
    command: string,
    cwd?: string,
    timeoutMs = 120_000,
  ): Promise<SandboxExecResult> {
    const data = await post<SandboxExecResult>(
      { action: 'run_command', projectId, command, cwd, timeout: Math.round(timeoutMs / 1000) },
      timeoutMs + 15_000,
    );
    return { output: data.output ?? '', exitCode: typeof data.exitCode === 'number' ? data.exitCode : 1 };
  }

  /**
   * Streams a command's output. `onChunk` receives raw text as it arrives; the
   * final exit code is read from the `[exit N]` trailer the server appends.
   */
  async runCommandStream(
    projectId: string,
    command: string,
    onChunk: (chunk: string) => void,
    cwd?: string,
  ): Promise<{ output: string; exitCode: number }> {
    const response = await fetch(EXEC_ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ projectId, command, cwd }),
      cache: 'no-store',
    });
    if (!response.ok || !response.body) {
      const body = (await response.json().catch(() => null)) as Envelope<unknown> | null;
      throw new Error(body?.error || `Command failed to start (${response.status})`);
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let output = '';
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      const chunk = decoder.decode(value, { stream: true });
      output += chunk;
      onChunk(chunk);
    }
    const exitMatch = output.match(/\[exit (-?\d+)\]/);
    return { output: output.slice(0, 40_000), exitCode: exitMatch ? Number(exitMatch[1]) : 0 };
  }

  startPreview(projectId: string, force = false): Promise<SandboxPreviewStatus> {
    return post({ action: 'start_preview', projectId, force }, 180_000);
  }

  previewStatus(projectId: string): Promise<SandboxPreviewStatus> {
    return post({ action: 'preview_status', projectId }, 15_000);
  }

  async stopPreview(projectId: string): Promise<void> {
    await post({ action: 'stop_preview', projectId }, 30_000).catch(() => undefined);
  }

  async destroy(projectId: string): Promise<void> {
    await post({ action: 'destroy', projectId }, 45_000).catch(() => undefined);
  }

  /** Mirrors the project into the VM, in chunks so a big tree stays cheap. */
  async syncFiles(
    projectId: string,
    files: SandboxFile[],
    onProgress?: (done: number, total: number) => void,
  ): Promise<number> {
    const size = 20;
    let done = 0;
    for (let index = 0; index < files.length; index += size) {
      const chunk = files.slice(index, index + size);
      await Promise.all(
        chunk.map((file) => post({ action: 'write_file', projectId, path: file.path, content: file.content }, 60_000)),
      );
      done += chunk.length;
      onProgress?.(done, files.length);
    }
    return done;
  }

  /** Starts the dev server and polls until the sandbox preview answers. */
  async waitForPreview(projectId: string, timeoutMs = 240_000): Promise<string> {
    const deadline = Date.now() + timeoutMs;
    let status = await this.startPreview(projectId);
    while (Date.now() < deadline) {
      if (status.state === 'ready') return previewUrlFor(projectId);
      if (status.state === 'error') throw new Error(status.error || 'Sandbox preview failed to start');
      await new Promise((resolve) => setTimeout(resolve, 2_500));
      status = await this.previewStatus(projectId);
    }
    throw new Error('Sandbox preview did not become ready in time');
  }
}

export const sandboxClient = new SandboxClient();
