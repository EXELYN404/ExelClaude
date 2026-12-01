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

export type WorkspaceProvider = 'memory' | 'github';

/**
 * A project's virtual filesystem. The agent never touches the host disk: files
 * live in the database and are mounted into the user's browser at preview time
 * (a Vercel Sandbox microVM mirrors it for execution and previews).
 */
export interface Workspace {
  readonly provider: WorkspaceProvider;
  list(dir?: string): Promise<FileEntry[]>;
  /** Every file path in one shot; avoids a query per directory for repo maps. */
  paths?(): Promise<string[]>;
  read(path: string): Promise<string>;
  /** Bulk read for repo maps: one round trip instead of one per file. */
  readMany?(paths: string[]): Promise<Record<string, string>>;
  write(path: string, content: string): Promise<void>;
  remove(path: string): Promise<void>;
  exists(path: string): Promise<boolean>;
}
