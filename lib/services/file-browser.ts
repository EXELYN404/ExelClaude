/**
 * File browser backed by the project workspace (database or cloud sandbox).
 */

import { getProjectById } from '@/lib/services/project';
import { createWorkspace } from '@/lib/workspace';
import { normalizeWorkspacePath } from '@/lib/workspace/memory';
import type { ProjectFileEntry } from '@/types/backend';

const EXCLUDED_SEGMENTS = new Set([
  'node_modules',
  '.git',
  '.next',
  '.turbo',
  '.cache',
  '.vercel',
  '.idea',
  '.vscode',
]);
const EXCLUDED_FILES = new Set(['.DS_Store']);
const MAX_FILE_BYTES = 500_000;
const MAX_WRITE_BYTES = 1_000_000;

export class FileBrowserError extends Error {
  status: number;

  constructor(message: string, status = 400) {
    super(message);
    this.name = 'FileBrowserError';
    this.status = status;
  }
}

async function getWorkspace(projectId: string) {
  const project = await getProjectById(projectId);
  if (!project) throw new FileBrowserError('Project not found', 404);
  return createWorkspace(project);
}

function normalizeDir(dir: string): string {
  try {
    return normalizeWorkspacePath(dir);
  } catch {
    throw new FileBrowserError('Invalid directory path', 400);
  }
}

export async function listProjectDirectory(
  projectId: string,
  dir = '.',
): Promise<ProjectFileEntry[]> {
  const workspace = await getWorkspace(projectId);
  const targetDir = normalizeDir(dir);

  let entries;
  try {
    entries = await workspace.list(targetDir);
  } catch (error) {
    throw new FileBrowserError(
      error instanceof Error ? error.message : 'Failed to read directory',
      404,
    );
  }

  const filtered = entries.filter((entry) => {
    const segments = entry.path.split('/');
    if (segments.some((segment) => EXCLUDED_SEGMENTS.has(segment))) return false;
    return !EXCLUDED_FILES.has(segments[segments.length - 1]);
  });

  return filtered
    .map((entry) => ({
      name: entry.path.split('/').pop() ?? entry.path,
      path: entry.path,
      type: entry.type === 'dir' ? ('directory' as const) : ('file' as const),
      size: entry.size,
      hasChildren: entry.type === 'dir',
    }))
    .sort((a, b) => {
      if (a.type !== b.type) return a.type === 'directory' ? -1 : 1;
      return a.name.localeCompare(b.name);
    });
}

export async function readProjectFileContent(
  projectId: string,
  filePath: string,
): Promise<{ path: string; content: string }> {
  const workspace = await getWorkspace(projectId);
  const normalized = normalizeWorkspacePath(filePath);
  if (!normalized) throw new FileBrowserError('A file path is required', 400);

  try {
    const content = await workspace.read(normalized);
    if (Buffer.byteLength(content, 'utf8') > MAX_FILE_BYTES) {
      throw new FileBrowserError('File too large to display', 400);
    }
    return { path: normalized, content };
  } catch (error) {
    if (error instanceof FileBrowserError) throw error;
    throw new FileBrowserError('File not found', 404);
  }
}

export async function writeProjectFileContent(
  projectId: string,
  filePath: string,
  content: string,
): Promise<void> {
  if (typeof content !== 'string') {
    throw new FileBrowserError('Invalid file content', 400);
  }
  if (content.length > MAX_WRITE_BYTES) {
    throw new FileBrowserError('File content too large', 400);
  }

  const workspace = await getWorkspace(projectId);
  const normalized = normalizeWorkspacePath(filePath);
  if (!normalized) throw new FileBrowserError('A file path is required', 400);

  await workspace.write(normalized, content);
}

export interface ProjectTreeResult {
  entries: ProjectFileEntry[];
  folders: Record<string, ProjectFileEntry[]>;
}

export async function listProjectDirectoryTree(
  projectId: string,
  dir = '.',
  depth = 1,
): Promise<ProjectTreeResult> {
  const entries = await listProjectDirectory(projectId, dir);
  const folders: Record<string, ProjectFileEntry[]> = {};

  const walk = async (folder: string, remaining: number): Promise<void> => {
    if (remaining <= 0) return;
    const children = await listProjectDirectory(projectId, folder);
    folders[folder] = children;
    for (const child of children) {
      if (child.type === 'directory') await walk(child.path, remaining - 1);
    }
  };

  for (const entry of entries) {
    if (entry.type === 'directory') await walk(entry.path, depth - 1);
  }

  return { entries, folders };
}

export async function createProjectFile(
  projectId: string,
  filePath: string,
  content = '',
): Promise<{ path: string }> {
  const normalized = normalizeWorkspacePath(filePath);
  if (!normalized) throw new FileBrowserError('A file path is required', 400);
  if (typeof content !== 'string') throw new FileBrowserError('Invalid file content', 400);

  const workspace = await getWorkspace(projectId);
  if (await workspace.exists(normalized)) {
    throw new FileBrowserError('File already exists', 409);
  }
  await workspace.write(normalized, content);
  return { path: normalized };
}

export async function createProjectDirectory(
  projectId: string,
  dirPath: string,
): Promise<{ path: string }> {
  const normalized = normalizeWorkspacePath(dirPath);
  if (!normalized) throw new FileBrowserError('A directory path is required', 400);

  const workspace = await getWorkspace(projectId);
  if (workspace.runCommand) {
    const quoted = normalized.replace(/'/g, `'\\''`);
    await workspace.runCommand(`mkdir -p '${quoted}'`);
  }
  return { path: normalized };
}

export async function renameProjectEntry(
  projectId: string,
  fromPath: string,
  toPath: string,
): Promise<{ path: string; previousPath: string }> {
  const from = normalizeWorkspacePath(fromPath);
  const to = normalizeWorkspacePath(toPath);
  if (!from || !to) throw new FileBrowserError('Source and destination paths are required', 400);
  if (from === to) return { path: to, previousPath: from };

  const workspace = await getWorkspace(projectId);
  if (!(await workspace.exists(from))) {
    throw new FileBrowserError('Source not found', 404);
  }
  if (await workspace.exists(to)) {
    throw new FileBrowserError('Destination already exists', 409);
  }

  const copyTree = async (src: string, dest: string): Promise<void> => {
    const children = await workspace.list(src);
    for (const child of children) {
      const name = child.path.split('/').pop() ?? '';
      const next = `${dest}/${name}`;
      if (child.type === 'dir') {
        await copyTree(child.path, next);
      } else {
        await workspace.write(next, await workspace.read(child.path));
      }
    }
  };

  const isDirectory = (await workspace.list(from)).length > 0;
  if (isDirectory) {
    await copyTree(from, to);
  } else {
    await workspace.write(to, await workspace.read(from));
  }
  await workspace.remove(from);
  return { path: to, previousPath: from };
}

export async function deleteProjectEntry(
  projectId: string,
  targetPath: string,
): Promise<{ path: string }> {
  const normalized = normalizeWorkspacePath(targetPath);
  if (!normalized) throw new FileBrowserError('A path is required', 400);

  const workspace = await getWorkspace(projectId);
  if (!(await workspace.exists(normalized)) && (await workspace.list(normalized)).length === 0) {
    throw new FileBrowserError('Entry not found', 404);
  }
  await workspace.remove(normalized);
  return { path: normalized };
}

export interface ProjectSearchMatch {
  path: string;
  matchType: 'path' | 'content';
  lineNumber?: number;
  preview?: string;
}

export async function searchProjectFiles(
  projectId: string,
  query: string,
  limit = 50,
): Promise<ProjectSearchMatch[]> {
  const needle = query.trim().toLowerCase();
  if (!needle) return [];

  const workspace = await getWorkspace(projectId);
  const matches: ProjectSearchMatch[] = [];
  let scanned = 0;

  const walk = async (dir: string): Promise<void> => {
    if (matches.length >= limit || scanned >= 400) return;
    const entries = await workspace.list(dir);
    for (const entry of entries) {
      if (matches.length >= limit || scanned >= 400) return;
      const segments = entry.path.split('/');
      const name = segments[segments.length - 1];
      if (segments.some((segment) => EXCLUDED_SEGMENTS.has(segment))) continue;
      if (EXCLUDED_FILES.has(name)) continue;

      if (entry.type === 'dir') {
        await walk(entry.path);
        continue;
      }

      scanned += 1;
      if (entry.path.toLowerCase().includes(needle)) {
        matches.push({ path: entry.path, matchType: 'path' });
        continue;
      }

      try {
        const content = await workspace.read(entry.path);
        if (Buffer.byteLength(content, 'utf8') > MAX_FILE_BYTES) continue;
        const lines = content.split('\n');
        for (let i = 0; i < lines.length; i += 1) {
          if (lines[i].toLowerCase().includes(needle)) {
            matches.push({
              path: entry.path,
              matchType: 'content',
              lineNumber: i + 1,
              preview: lines[i].trim().slice(0, 120),
            });
            break;
          }
        }
      } catch {
        // Unreadable file (binary or removed); skip it.
      }
    }
  };

  await walk('.');
  return matches.slice(0, limit);
}
