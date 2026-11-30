import 'server-only';

import type { Workspace } from '@/lib/workspace';
import { normalizeWorkspacePath } from '@/lib/workspace/memory';

/** Files the model can actually change; the map is about code, not assets. */
const INDEXED_EXTENSIONS = /\.(tsx?|jsx?|mjs|cjs|vue|svelte|css|scss|json)$/i;
const IGNORED_PATH = /(^|\/)(node_modules|\.next|\.git|dist|build|coverage|\.vercel)(\/|$)/i;

const MAX_INDEXED_FILES = 120;
const MAX_FILE_BYTES = 60_000;
const MAX_MAP_CHARS = 2_000;
const MAX_MEMORY_CHARS = 1_500;

export const PROJECT_MEMORY_FILE = 'EXELYN.md';

const DECLARATION_PATTERNS = [
  /^\s*export\s+(?:default\s+)?(?:async\s+)?function\s+([A-Za-z0-9_$]+)/gm,
  /^\s*export\s+(?:default\s+)?(?:abstract\s+)?class\s+([A-Za-z0-9_$]+)/gm,
  /^\s*export\s+(?:const|let|var)\s+([A-Za-z0-9_$]+)/gm,
  /^\s*export\s+(?:interface|type|enum)\s+([A-Za-z0-9_$]+)/gm,
  /^\s*(?:async\s+)?function\s+([A-Za-z0-9_$]+)\s*\(/gm,
  /^\s*(?:interface|type|enum)\s+([A-Za-z0-9_$]+)/gm,
  /^\s*class\s+([A-Za-z0-9_$]+)/gm,
];

const MAX_SYMBOLS_PER_FILE = 12;

function collectSymbols(content: string): string[] {
  const seen = new Set<string>();
  for (const pattern of DECLARATION_PATTERNS) {
    pattern.lastIndex = 0;
    let match: RegExpExecArray | null;
    while ((match = pattern.exec(content)) !== null) {
      const name = match[1];
      if (!name || name === 'default') continue;
      seen.add(name);
      if (seen.size >= MAX_SYMBOLS_PER_FILE) return Array.from(seen);
    }
  }
  return Array.from(seen);
}

async function listAllFiles(workspace: Workspace, dir = '', out: string[] = []): Promise<string[]> {
  if (out.length >= MAX_INDEXED_FILES) return out;
  const entries = await workspace.list(dir).catch(() => []);
  for (const entry of entries) {
    if (out.length >= MAX_INDEXED_FILES) break;
    if (IGNORED_PATH.test(entry.path)) continue;
    if (entry.type === 'dir') {
      await listAllFiles(workspace, entry.path, out);
      continue;
    }
    if (INDEXED_EXTENSIONS.test(entry.path)) out.push(entry.path);
  }
  return out;
}

/**
 * Compact project structure: every indexed file with the symbols it declares.
 * Built from the workspace itself (no network round trip), capped at 2 000
 * characters so it can ride along in every agent system prompt.
 */
export async function buildRepoMap(workspace: Workspace): Promise<string> {
  const all = workspace.paths ? await workspace.paths().catch(() => null) : null;
  const files = (all ?? (await listAllFiles(workspace)))
    .filter((path) => !IGNORED_PATH.test(path) && INDEXED_EXTENSIONS.test(path))
    .slice(0, MAX_INDEXED_FILES);
  if (files.length === 0) return '';

  // One round trip for the whole map: a per-file read costs a query each and
  // that delay lands before the first token.
  const contents: Record<string, string> = workspace.readMany
    ? await workspace.readMany(files).catch(() => ({}))
    : Object.fromEntries(
        await Promise.all(files.map(async (path) => [path, await workspace.read(path).catch(() => '')] as const)),
      );

  const lines: string[] = [];
  let used = 0;

  for (const path of files) {
    const content = contents[path] ?? '';
    const symbols = content && content.length <= MAX_FILE_BYTES ? collectSymbols(content) : [];
    const line = symbols.length > 0 ? `${path}: ${symbols.join(', ')}` : path;
    if (used + line.length + 1 > MAX_MAP_CHARS) {
      lines.push(`…[${files.length - lines.length} file lain tidak ditampilkan]`);
      break;
    }
    lines.push(line);
    used += line.length + 1;
  }

  return lines.join('\n');
}

/** `EXELYN.md` is the project's long-term memory; it survives context trimming. */
export async function readProjectMemory(workspace: Workspace): Promise<string> {
  const exists = await workspace.exists(PROJECT_MEMORY_FILE).catch(() => false);
  if (!exists) return '';
  const content = await workspace.read(normalizeWorkspacePath(PROJECT_MEMORY_FILE)).catch(() => '');
  const trimmed = content.trim();
  if (!trimmed) return '';
  return trimmed.length > MAX_MEMORY_CHARS
    ? `${trimmed.slice(0, MAX_MEMORY_CHARS)}\n…[dipotong]`
    : trimmed;
}
