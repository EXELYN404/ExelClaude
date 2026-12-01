import 'server-only';

import type { FileEntry, Workspace, WorkspaceProvider } from './types';
import { mirrorDeleteIfActive, mirrorFileIfActive, readFile } from '@/lib/sandbox/vercel';

/**
 * Keeps a live sandbox in step with the database-backed workspace.
 *
 * The database stays the source of truth; the VM is a mirror that also gets
 * agent writes immediately, so a command the agent runs right after an edit
 * sees the new content without waiting for a full re-sync.
 */
class SandboxMirrorWorkspace implements Workspace {
  readonly provider: WorkspaceProvider;

  constructor(
    private readonly inner: Workspace,
    private readonly projectId: string,
  ) {
    this.provider = inner.provider;
  }

  async list(dir = ''): Promise<FileEntry[]> {
    return this.inner.list(dir);
  }

  async paths(): Promise<string[]> {
    return this.inner.paths ? this.inner.paths() : [];
  }

  async readMany(paths: string[]): Promise<Record<string, string>> {
    return this.inner.readMany ? this.inner.readMany(paths) : {};
  }

  async read(path: string): Promise<string> {
    return this.inner.read(path);
  }

  async write(path: string, content: string): Promise<void> {
    await this.inner.write(path, content);
    await mirrorFileIfActive(this.projectId, path, content).catch(() => undefined);
  }

  async remove(path: string): Promise<void> {
    await this.inner.remove(path);
    await mirrorDeleteIfActive(this.projectId, path).catch(() => undefined);
  }

  async exists(path: string): Promise<boolean> {
    return this.inner.exists(path);
  }

  /** Fresh copy from the VM when a command changed a file the agent may read. */
  async readFromSandbox(path: string): Promise<string> {
    return readFile(this.projectId, path);
  }
}

export function withSandboxMirror(workspace: Workspace, projectId: string): Workspace {
  return new SandboxMirrorWorkspace(workspace, projectId);
}
