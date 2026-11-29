import type { FileSystemTree } from '@webcontainer/api';

export interface ProjectFileInput {
  path: string;
  content: string;
}

const IGNORED_PREFIXES = ['node_modules/', '.git/', '.next/', 'dist/', 'build/'];

function isIgnored(path: string): boolean {
  return IGNORED_PREFIXES.some((prefix) => path.startsWith(prefix));
}

export function normalizeFilePath(path: string): string {
  return path.replace(/\\/g, '/').replace(/^\/+/, '').trim();
}

/**
 * Flat `project_files` rows become the nested tree `webcontainer.mount()`
 * expects. Intermediate directories are created implicitly.
 */
export function buildFileSystemTree(files: ProjectFileInput[]): FileSystemTree {
  const root: FileSystemTree = {};

  for (const file of files) {
    const path = normalizeFilePath(file.path);
    if (!path || isIgnored(path)) continue;

    const segments = path.split('/').filter(Boolean);
    let cursor = root;

    for (let i = 0; i < segments.length - 1; i += 1) {
      const segment = segments[i];
      const existing = cursor[segment];
      if (!existing || !('directory' in existing)) {
        cursor[segment] = { directory: {} };
      }
      cursor = (cursor[segment] as { directory: FileSystemTree }).directory;
    }

    cursor[segments[segments.length - 1]] = { file: { contents: file.content } };
  }

  return root;
}

export function hasPackageJson(files: ProjectFileInput[]): boolean {
  return files.some((file) => normalizeFilePath(file.path) === 'package.json');
}
