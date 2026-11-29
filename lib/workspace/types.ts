export interface FileEntry {
  path: string;
  type: 'file' | 'dir';
  size?: number;
}

export interface CommandResult {
  stdout: string;
  stderr: string;
  exitCode: number;
}

export type WorkspaceProvider = 'memory' | 'e2b' | 'github';

/**
 * A project's virtual filesystem. The agent never touches the host disk:
 * every provider is either database-backed or a remote cloud sandbox.
 */
export interface Workspace {
  readonly provider: WorkspaceProvider;
  list(dir?: string): Promise<FileEntry[]>;
  read(path: string): Promise<string>;
  write(path: string, content: string): Promise<void>;
  remove(path: string): Promise<void>;
  exists(path: string): Promise<boolean>;
  runCommand?(command: string): Promise<CommandResult>;
  startProcess?(command: string): Promise<void>;
  getPreviewUrl?(): Promise<string | null>;
  close?(): Promise<void>;
}
