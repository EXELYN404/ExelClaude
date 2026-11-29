import { E2BWorkspace } from './e2b';
import { MemoryWorkspace } from './memory';
import type { Workspace } from './types';

export interface WorkspaceProjectRef {
  id: string;
  sandboxProvider?: string | null;
  sandboxId?: string | null;
}

export function createWorkspace(project: WorkspaceProjectRef): Workspace {
  const configured = (process.env.SANDBOX_PROVIDER || project.sandboxProvider || 'memory').toLowerCase();

  if (configured === 'e2b' && process.env.E2B_API_KEY) {
    return new E2BWorkspace(project.id, project.sandboxId);
  }

  return new MemoryWorkspace(project.id);
}

export function workspaceSupportsCommands(workspace: Workspace): boolean {
  return workspace.provider === 'e2b';
}

export { MemoryWorkspace, E2BWorkspace };
export type { Workspace, FileEntry, CommandResult, WorkspaceProvider } from './types';
