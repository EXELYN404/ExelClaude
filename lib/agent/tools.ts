import 'server-only';

import { tool, zodSchema } from 'ai';
import { RunCancelledError } from './cancellation';
import { fetchReadablePage, searchWeb } from './web';
import { z } from 'zod';
import type { Workspace } from '@/lib/workspace';
import { normalizeWorkspacePath } from '@/lib/workspace/memory';
import { describeApproval } from '@/lib/chat/approvals';
import { closestSnippet, findEditMatch, reindentReplacement } from './edit-match';
import { PROJECT_MEMORY_FILE } from './context';
import { syntaxCheck } from './syntax-check';
import { isRiskyCommand } from '@/lib/chat/commands';
import { TurnVerification } from './verification';
import { compactToolOutput } from './compaction';
import { isRepeatedCommand } from './conversational';
import { generateImageMarkdown } from '@/lib/llm/pollinations-image';

/**
 * Tools whose second run changes the world again. Once one of these executed in
 * an attempt, a provider failure must end the turn instead of being replayed on
 * the next gateway (which could push twice, run a command twice, …).
 */
export const MUTATING_TOOL_NAMES = new Set([
  'write_file',
  'edit_file',
  'delete_file',
  'run_command',
  'github_push',
  'send_file',
  'create_repository',
]);

const MAX_FILE_BYTES = 400_000;
const MAX_LIST_ENTRIES = 400;
const MAX_SEARCH_FILES = 300;
const MAX_SEARCH_MATCHES = 60;

export type TodoStatus = 'pending' | 'in_progress' | 'completed';

export interface TodoTask {
  id: string;
  title: string;
  status: TodoStatus;
}

export interface ToolCallbacks {
  onToolStart?: (name: string, input: unknown) => void | Promise<void>;
  onToolFinish?: (name: string, output: string, isError: boolean) => void | Promise<void>;
  /** Destructive tools wait for the user's answer before touching the workspace. */
  requestApproval?: (request: { tool: string; summary: string }) => Promise<boolean>;
  /** Runs a shell command in the project's preview container. */
  runCommand?: (command: string) => Promise<{ output: string; exitCode: number | null; status: string }>;
  /** Publishes the agent's task checklist so the chat can render progress. */
  onTodoUpdate?: (tasks: TodoTask[]) => void | Promise<void>;
  /** Commits the workspace to the linked GitHub repository. */
  pushToGitHub?: (input: {
    message?: string;
    mode?: 'branch' | 'pr';
    branch?: string | null;
  }) => Promise<{ commitSha: string; branch: string; pullRequestUrl?: string }>;
  /** `true` once the user cancelled the run: no further tool may start. */
  isCancelled?: () => boolean;
  /** Hands a workspace file to the user as a download card in the chat. */
  deliverFile?: (input: { path: string; note?: string }) => Promise<string>;
  /** Creates a fresh repository, pushes the initial commit and links it. */
  createRepository?: (input: {
    name: string;
    description?: string;
    private?: boolean;
  }) => Promise<{ fullName: string; url: string }>;
  /** Repositories the signed-in GitHub account can push to. */
  listRepositories?: () => Promise<
    Array<{ fullName: string; defaultBranch: string; private: boolean; description: string | null }>
  >;
  /** Per-turn build/type-check tracking; a failed check blocks `finish`. */
  verification?: TurnVerification;
  /** Fired only when `finish` was accepted (not refused by the gate). */
  onFinishAccepted?: () => void;
  /** Returns a refusal message when the turn should keep working instead of finishing. */
  beforeFinish?: () => string | null;
  /** Mounts another repository's file tree into the active workspace. */
  loadRepository?: (input: { owner: string; repo: string; branch?: string | null }) => Promise<{
    fullName: string;
    branch: string;
    fileCount: number;
  }>;
}

function truncate(value: string, limit = 20_000): string {
  return value.length > limit ? `${value.slice(0, limit)}\n…[truncated]` : value;
}

const READ_ONLY_TOOLS = new Set(['list_files', 'read_file', 'repo_map', 'search_files']);

/**
 * A turn's memo. Weak free models re-read the same four files over and over
 * because a rotated attempt loses the earlier results; replaying the recorded
 * answer costs nothing and breaks the loop.
 */
export type ToolMemo = Map<string, string>;

export function createAgentTools(
  workspace: Workspace,
  callbacks: ToolCallbacks = {},
  memo: ToolMemo = new Map(),
) {
  const wrap = <T>(name: string, fn: (input: T) => Promise<string>) =>
    async (input: T): Promise<string> => {
      // Thrown before the try so the wrapper does not turn a cancel into a
      // tool result the model would try to recover from.
      if (callbacks.isCancelled?.()) throw new RunCancelledError();
      const key = `${name}:${JSON.stringify(input ?? {})}`;
      if (READ_ONLY_TOOLS.has(name)) {
        const cached = memo.get(key);
        if (cached !== undefined) {
          return `You already ran this exact call in this turn. Do not repeat it — here is the same result:\n${cached}`;
        }
      }
      await callbacks.onToolStart?.(name, input);
      try {
        const output = await fn(input);
        if (READ_ONLY_TOOLS.has(name)) memo.set(key, output);
        else {
          memo.clear();
          if (name !== 'finish') callbacks.verification?.noteWrite();
        }
        await callbacks.onToolFinish?.(name, output, false);
        return output;
      } catch (error) {
        const message = error instanceof Error ? error.message : 'Tool failed';
        await callbacks.onToolFinish?.(name, message, true);
        return `ERROR: ${message}`;
      }
    };

  // The same failing command run three times is a stuck model, not a retry.
  const commandHistory: string[] = [];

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
      inputSchema: zodSchema(
        z.object({
          path: z.string().describe('File path relative to the project root'),
          startLine: z.number().int().positive().optional(),
          endLine: z.number().int().positive().optional(),
        }),
      ),
      execute: wrap('read_file', async ({ path, startLine, endLine }) => {
        const content = await workspace.read(normalizeWorkspacePath(path));
        const lines = content.split('\n');

        if (startLine || endLine) {
          const from = Math.max(1, startLine ?? 1);
          const to = Math.min(lines.length, endLine ?? lines.length);
          return lines.slice(from - 1, to).map((line, index) => `${from + index}: ${line}`).join('\n');
        }

        if (lines.length > 400) {
          return `${lines.slice(0, 400).map((line, index) => `${index + 1}: ${line}`).join('\n')}\n…[file has ${lines.length} lines; pass startLine and endLine to read more]`;
        }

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
        const check = await syntaxCheck(normalized, content);
        const summary = `Wrote ${normalized} (${Buffer.byteLength(content, 'utf8')} bytes)`;
        return check ? `${summary}\n${check}` : summary;
      }),
    }),
    delete_file: tool({
      description: 'Delete a file or directory from the workspace.',
      inputSchema: zodSchema(z.object({ path: z.string() })),
      execute: wrap('delete_file', async ({ path }) => {
        const normalized = normalizeWorkspacePath(path);
        if (!normalized) throw new Error('A path is required');
        if (callbacks.requestApproval) {
          const approved = await callbacks.requestApproval({
            tool: 'delete_file',
            summary: describeApproval('delete_file', normalized),
          });
          if (!approved) return `Cancelled: the user rejected deleting ${normalized}. Nothing was deleted.`;
        }
        await workspace.remove(normalized);
        return `Deleted ${normalized}`;
      }),
    }),
    run_command: tool({
      description:
        'Run a shell command inside the project preview container (bash-compatible shell, Node.js available). ' +
        'The preview must be running; if it is not, the command fails and you should ask the user to start it. ' +
        'Use it to inspect the workspace (ls, cat, grep), run builds/tests (npm run build), or debug the app. ' +
        'Destructive or network commands require the user to approve them first.',
      inputSchema: zodSchema(
        z.object({
          command: z.string().describe('The exact shell command to run, e.g. "ls -la" or "npm run build"'),
        }),
      ),
      execute: wrap('run_command', async ({ command }) => {
        if (!callbacks.runCommand) throw new Error('Command execution is not available');
        if (isRepeatedCommand(command, commandHistory)) {
          return `ERROR: "${command}" sudah dijalankan ${commandHistory.filter((entry) => entry.trim() === command.trim()).length}x tanpa hasil berbeda. Jangan ulangi perintah yang sama — ubah pendekatannya, baca file yang relevan, atau jelaskan kendalanya ke pengguna.`;
        }
        if (callbacks.requestApproval && isRiskyCommand(command)) {
          const approved = await callbacks.requestApproval({
            tool: 'run_command',
            summary: describeApproval('run_command', command),
          });
          if (!approved) return `Cancelled: the user rejected running "${command}".`;
        }
        commandHistory.push(command);
        const result = await callbacks.runCommand(command);
        callbacks.verification?.noteCommand(command, result.exitCode ?? 1, result.output);
        const header = result.status === 'done' ? `exit code ${result.exitCode}` : result.status;
        // A full build log costs more tokens than the fix it describes.
        return compactToolOutput(`${header}\n${result.output || '(no output)'}`);
      }),
    }),
    edit_file: tool({
      description:
        'Replace one snippet in an existing file. Matching falls back to whitespace-insensitive ' +
        'line matching when the exact text is not present, so indentation drift is tolerated. ' +
        'Use write_file when you are replacing the whole file. Independent edits can be issued ' +
        'in the same step: several edit_file / write_file calls run in parallel.',
      inputSchema: zodSchema(
        z.object({
          path: z.string().describe('File path relative to the project root'),
          oldCode: z.string().describe('Snippet to replace; copied verbatim when possible'),
          newCode: z.string().describe('Replacement snippet'),
        }),
      ),
      execute: wrap('edit_file', async ({ path, oldCode, newCode }) => {
        const normalized = normalizeWorkspacePath(path);
        if (!normalized) throw new Error('A file path is required');
        if (!oldCode) throw new Error('oldCode must not be empty');

        const content = await workspace.read(normalized);
        const match = findEditMatch(content, oldCode);

        if (!match) {
          const snippet = closestSnippet(content, oldCode);
          const hint = snippet
            ? `Closest region in the file:\n${snippet}\nCopy one of those lines exactly, or use write_file.`
            : 'Read the file again and copy the exact snippet, or use write_file.';
          return `ERROR: oldCode was not found in ${normalized}. ${hint}`;
        }

        const replacement =
          match.kind === 'exact' ? newCode : reindentReplacement(match.matched, newCode);
        const updated = `${content.slice(0, match.start)}${replacement}${content.slice(match.end)}`;
        await workspace.write(normalized, updated);
        const how = match.kind === 'exact' ? 'exact match' : 'fuzzy whitespace match';
        const check = await syntaxCheck(normalized, updated);
        const summary = `Edited ${normalized} (${match.matched.split('\n').length} line(s) replaced, ${how})`;
        return check ? `${summary}\n${check}` : summary;
      }),
    }),
    search_files: tool({
      description: 'Search the project for a text or code pattern and return file paths with line numbers.',
      inputSchema: zodSchema(
        z.object({
          query: z.string().describe('Plain text to look for'),
          path: z.string().optional().describe('Directory to search, empty for the project root'),
        }),
      ),
      execute: wrap('search_files', async ({ query, path }) => {
        if (!query.trim()) throw new Error('A search query is required');
        const needle = query.toLowerCase();
        const results: string[] = [];
        const queue = [path?.trim() || ''];
        let scanned = 0;

        while (queue.length > 0 && scanned < MAX_SEARCH_FILES && results.length < MAX_SEARCH_MATCHES) {
          const dir = queue.shift() as string;
          const entries = await workspace.list(dir);
          for (const entry of entries) {
            if (results.length >= MAX_SEARCH_MATCHES) break;
            if (entry.type === 'dir') {
              if (!/node_modules|\.next|\.git/.test(entry.path)) queue.push(entry.path);
              continue;
            }
            if (/\.(png|jpe?g|gif|webp|ico|woff2?|ttf|mp4|pdf|zip)$/i.test(entry.path)) continue;
            scanned += 1;
            if (scanned > MAX_SEARCH_FILES) break;

            const content = await workspace.read(entry.path).catch(() => '');
            if (!content) continue;
            const lines = content.split('\n');
            for (let i = 0; i < lines.length; i += 1) {
              if (lines[i].toLowerCase().includes(needle)) {
                results.push(`${entry.path}:${i + 1}: ${lines[i].trim().slice(0, 200)}`);
                if (results.length >= MAX_SEARCH_MATCHES) break;
              }
            }
          }
        }

        if (results.length === 0) return `No matches for "${query}".`;
        return `${results.length} match(es):\n${results.join('\n')}`;
      }),
    }),
    create_repo: tool({
      description:
        'Create a brand-new GitHub repository for this project, commit the current files into it and link it. ' +
        'Only call this after the user explicitly agreed to create a repository. Never claim a repo exists without calling it.',
      inputSchema: zodSchema(
        z.object({
          name: z
            .string()
            .describe('Repository name: lowercase letters, digits, dots and dashes (no spaces)'),
          description: z.string().optional().describe('Short repository description'),
          private: z.boolean().optional().describe('Private repository (default true)'),
        }),
      ),
      execute: wrap('create_repo', async ({ name, description, private: isPrivate }) => {
        if (!callbacks.createRepository) {
          return 'ERROR: GitHub is not connected. Ask the user to sign in with GitHub from the workspace header first.';
        }
        const slug = name.trim();
        if (!/^[A-Za-z0-9._-]{1,100}$/.test(slug)) {
          return 'ERROR: Invalid repository name. Use letters, digits, dots, dashes or underscores only.';
        }
        const result = await callbacks.createRepository({
          name: slug,
          description,
          private: isPrivate ?? true,
        });
        return `Created repository ${result.fullName} with the initial commit. URL: ${result.url}`;
      }),
    }),
    generate_image: tool({
      description:
        'Generate a picture from a text prompt (logo, illustration, poster, artwork). ' +
        'Returns markdown the chat renders inline. Use it whenever the user asks for an image; never invent an image URL yourself.',
      inputSchema: zodSchema(
        z.object({
          prompt: z.string().describe('What the picture should show, in English for best results'),
          width: z.number().int().min(256).max(1536).optional(),
          height: z.number().int().min(256).max(1536).optional(),
        }),
      ),
      execute: wrap('generate_image', async ({ prompt, width, height }) => {
        const markdown = await generateImageMarkdown(prompt, { width, height });
        return markdown;
      }),
    }),
    github_push: tool({
      description:
        'Commit the current workspace to the connected GitHub repository and push it. ' +
        'Use it when the user asks to commit/push their changes. Optionally open a pull request instead of pushing to the branch.',
      inputSchema: zodSchema(
        z.object({
          message: z.string().describe('Commit message, e.g. "fix navbar"'),
          mode: z.enum(['branch', 'pr']).optional().describe('Push to the branch (default) or open a pull request'),
          branch: z.string().optional().describe('Optional target branch name'),
        }),
      ),
      execute: wrap('github_push', async ({ message, mode, branch }) => {
        if (!callbacks.pushToGitHub) {
          return 'ERROR: GitHub is not connected for this project. Ask the user to connect a repository in the workspace header.';
        }
        const result = await callbacks.pushToGitHub({ message, mode, branch: branch ?? null });
        const link = result.pullRequestUrl ? ` Pull request: ${result.pullRequestUrl}` : '';
        return `Pushed commit ${result.commitSha.slice(0, 7)} to ${result.branch}.${link}`;
      }),
    }),
    github_list_repos: tool({
      description:
        'List the GitHub repositories the signed-in account can push to, with their default branch. ' +
        'Call it before naming a repository you did not create in this conversation.',
      inputSchema: zodSchema(z.object({ limit: z.number().int().min(1).max(100).optional() })),
      execute: wrap('github_list_repos', async ({ limit }) => {
        if (!callbacks.listRepositories) {
          return 'ERROR: GitHub is not connected. Ask the user to sign in with GitHub first.';
        }
        const repos = await callbacks.listRepositories();
        const slice = repos.slice(0, limit ?? 30);
        if (slice.length === 0) return 'The account has no repositories yet.';
        return slice
          .map(
            (repo) =>
              `- ${repo.fullName} (${repo.private ? 'private' : 'public'}, default: ${repo.defaultBranch})` +
              (repo.description ? ` — ${repo.description}` : ''),
          )
          .join('\n');
      }),
    }),
    github_load_repo: tool({
      description:
        'Mount an existing GitHub repository into the workspace so its files can be read and edited. ' +
        'Pass owner and repo (from github_list_repos) and optionally a branch.',
      inputSchema: zodSchema(
        z.object({
          owner: z.string().describe('Repository owner or organization'),
          repo: z.string().describe('Repository name'),
          branch: z.string().optional().describe('Branch to mount (default: the repository default)'),
        }),
      ),
      execute: wrap('github_load_repo', async ({ owner, repo, branch }) => {
        if (!callbacks.loadRepository) {
          return 'ERROR: GitHub is not connected. Ask the user to sign in with GitHub first.';
        }
        const result = await callbacks.loadRepository({ owner, repo, branch: branch ?? null });
        return `Mounted ${result.fullName}@${result.branch} into the workspace (${result.fileCount} files).`;
      }),
    }),
    github_create_pr: tool({
      description:
        'Open a pull request from the current workspace changes against a base branch of the active repository.',
      inputSchema: zodSchema(
        z.object({
          title: z.string().describe('Pull request title'),
          base: z.string().optional().describe('Base branch (default: the repository default branch)'),
        }),
      ),
      execute: wrap('github_create_pr', async ({ title, base }) => {
        if (!callbacks.pushToGitHub) {
          return 'ERROR: No GitHub repository is linked to this project. Connect one first.';
        }
        const result = await callbacks.pushToGitHub({
          message: title,
          mode: 'pr',
          branch: base ?? null,
        });
        return result.pullRequestUrl
          ? `Pull request opened: ${result.pullRequestUrl}`
          : `Pushed commit ${result.commitSha.slice(0, 7)} to ${result.branch}.`;
      }),
    }),
    update_todo: tool({
      description:
        'Create or update the task checklist shown to the user. Call it when you plan multi-step work and again as each step progresses.',
      inputSchema: zodSchema(
        z.object({
          tasks: z.array(
            z.object({
              id: z.string(),
              title: z.string(),
              status: z.enum(['pending', 'in_progress', 'completed']),
            }),
          ),
        }),
      ),
      execute: wrap('update_todo', async ({ tasks }) => {
        await callbacks.onTodoUpdate?.(tasks);
        const done = tasks.filter((task) => task.status === 'completed').length;
        return `Todo updated: ${done}/${tasks.length} completed.`;
      }),
    }),
    update_project_memory: tool({
      description:
        `Rewrite ${PROJECT_MEMORY_FILE}, the project's persistent memory. Record architecture decisions, ` +
        'the design palette, libraries in use and project rules. It is injected into your system prompt on ' +
        'every turn, so keep it short, factual and up to date. Read it first when it already exists.',
      inputSchema: zodSchema(
        z.object({
          content: z
            .string()
            .describe('Full markdown content for EXELYN.md (complete file, not a diff)'),
        }),
      ),
      execute: wrap('update_project_memory', async ({ content }) => {
        if (!content.trim()) throw new Error('content must not be empty');
        await workspace.write(PROJECT_MEMORY_FILE, content.trimEnd().concat('\n'));
        return `Updated ${PROJECT_MEMORY_FILE} (${Buffer.byteLength(content, 'utf8')} bytes)`;
      }),
    }),
    web_fetch: tool({
      description:
        'Fetch a public web page and return its readable text. Use it to read documentation or an error page the user linked.',
      inputSchema: zodSchema(
        z.object({
          url: z.string().describe('Absolute http(s) URL'),
        }),
      ),
      execute: wrap('web_fetch', async ({ url }) => {
        const page = await fetchReadablePage(url);
        const header = `${page.status} ${page.contentType || 'unknown type'} ${page.url}`;
        if (!page.text) return `${header}\n(empty body)`;
        return `${header}\n\n${page.text}${page.truncated ? '\n\n[truncated]' : ''}`;
      }),
    }),
    ...(process.env.TAVILY_API_KEY
      ? {
          web_search: tool({
            description: 'Search the web and return the top results (title, URL, snippet).',
            inputSchema: zodSchema(
              z.object({
                query: z.string().describe('Search query'),
                limit: z.number().int().min(1).max(10).optional(),
              }),
            ),
            execute: wrap('web_search', async ({ query, limit }) => {
              if (!query.trim()) throw new Error('A search query is required');
              const hits = await searchWeb(query, limit ?? 5);
              if (hits.length === 0) return 'No results.';
              return hits
                .map((hit, index) => `${index + 1}. ${hit.title}\n${hit.url}\n${hit.snippet}`)
                .join('\n\n');
            }),
          }),
        }
      : {}),
    send_file: tool({
      description:
        'Send a file from the project workspace to the user as a download in the chat. Use it when the ' +
        'user asked for a document, report, image, archive or any deliverable — write the file first, then send it.',
      inputSchema: zodSchema(
        z.object({
          path: z.string().describe('Workspace path of the file to send, e.g. "docs/laporan.md"'),
          note: z.string().optional().describe('Short note shown next to the download'),
        }),
      ),
      execute: wrap('send_file', async ({ path, note }) => {
        if (!callbacks.deliverFile) throw new Error('File delivery is not available in this mode');
        return callbacks.deliverFile({ path, note });
      }),
    }),
    finish: tool({
      description:
        'Call this when the task is complete. Provide a short summary of what changed and the verification result. ' +
        'If you edited files, a build/type check must have passed in this turn or the call is refused.',
      inputSchema: zodSchema(z.object({ summary: z.string() })),
      execute: wrap('finish', async ({ summary }) => {
        const refusal = callbacks.beforeFinish?.() ?? null;
        if (refusal) return refusal;
        const gate = callbacks.verification?.gate?.() ?? null;
        if (gate) return gate;
        callbacks.onFinishAccepted?.();
        return summary;
      }),
    }),
  };

  return tools;
}
