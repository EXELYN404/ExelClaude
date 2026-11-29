import 'server-only';

import { tool, zodSchema } from 'ai';
import { z } from 'zod';
import type { Workspace } from '@/lib/workspace';
import { normalizeWorkspacePath } from '@/lib/workspace/memory';

const MAX_FILE_BYTES = 400_000;
const MAX_LIST_ENTRIES = 400;

export interface ToolCallbacks {
  onToolStart?: (name: string, input: unknown) => void;
  onToolFinish?: (name: string, output: string, isError: boolean) => void;
}

function truncate(value: string, limit = 20_000): string {
  return value.length > limit ? `${value.slice(0, limit)}\n…[truncated]` : value;
}

export function createAgentTools(workspace: Workspace, callbacks: ToolCallbacks = {}) {
  const wrap = <T>(name: string, fn: (input: T) => Promise<string>) =>
    async (input: T): Promise<string> => {
      callbacks.onToolStart?.(name, input);
      try {
        const output = await fn(input);
        callbacks.onToolFinish?.(name, output, false);
        return output;
      } catch (error) {
        const message = error instanceof Error ? error.message : 'Tool failed';
        callbacks.onToolFinish?.(name, message, true);
        return `ERROR: ${message}`;
      }
    };

  const tools = {
    list_files: tool({
      description: 'List files and directories in the project workspace.',
      inputSchema: zodSchema(z.object({ dir: z.string().optional().describe('Directory path, empty for project root') })),
      execute: wrap('list_files', async ({ dir }) => {
        const entries = await workspace.list(dir ?? '');
        return JSON.stringify(entries.slice(0, MAX_LIST_ENTRIES), null, 2);
      }),
    }),
    read_file: tool({
      description: 'Read a UTF-8 text file from the workspace.',
      inputSchema: zodSchema(z.object({ path: z.string().describe('File path relative to the project root') })),
      execute: wrap('read_file', async ({ path }) => {
        const content = await workspace.read(normalizeWorkspacePath(path));
        if (Buffer.byteLength(content, 'utf8') > MAX_FILE_BYTES) {
          return truncate(content);
        }
        return content;
      }),
    }),
    write_file: tool({
      description:
        'Create or overwrite a file with complete content. Always send the full file, never a diff or partial fragment.',
      inputSchema: zodSchema(
        z.object({
          path: z.string().describe('File path relative to the project root'),
          content: z.string().describe('Complete file content'),
        }),
      ),
      execute: wrap('write_file', async ({ path, content }) => {
        const normalized = normalizeWorkspacePath(path);
        if (!normalized) throw new Error('A file path is required');
        await workspace.write(normalized, content);
        return `Wrote ${normalized} (${Buffer.byteLength(content, 'utf8')} bytes)`;
      }),
    }),
    delete_file: tool({
      description: 'Delete a file or directory from the workspace.',
      inputSchema: zodSchema(z.object({ path: z.string() })),
      execute: wrap('delete_file', async ({ path }) => {
        const normalized = normalizeWorkspacePath(path);
        if (!normalized) throw new Error('A path is required');
        await workspace.remove(normalized);
        return `Deleted ${normalized}`;
      }),
    }),
    finish: tool({
      description: 'Call this when the task is complete. Provide a short summary of what changed.',
      inputSchema: zodSchema(z.object({ summary: z.string() })),
      execute: wrap('finish', async ({ summary }) => summary),
    }),
  };

  if (workspace.runCommand) {
    return {
      ...tools,
      run_command: tool({
        description:
          'Run a shell command inside the cloud sandbox (working directory is the project root). Use for installing dependencies, running builds, or starting the dev server.',
        inputSchema: zodSchema(z.object({ command: z.string() })),
        execute: wrap('run_command', async ({ command }) => {
          const result = await workspace.runCommand!(command);
          return JSON.stringify(result, null, 2);
        }),
      }),
    };
  }

  return tools;
}
