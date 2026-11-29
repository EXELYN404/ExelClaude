import { MemoryWorkspace } from './memory';
import type { Workspace } from './types';

export interface WorkspaceProjectRef {
  id: string;
}

export function createWorkspace(project: WorkspaceProjectRef): Workspace {
  return new MemoryWorkspace(project.id);
}

export { MemoryWorkspace };
export type { Workspace, FileEntry, CommandResult, WorkspaceProvider } from './types';
