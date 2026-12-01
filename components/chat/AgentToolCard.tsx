'use client';

import { useMemo, useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronRight,
  CircleDashed,
  CircleDot,
  Download,
  GitBranch,
  GitPullRequest,
  Github,
  FolderDown,
  FilePlus2,
  FileText,
  FolderTree,
  Loader2,
  PencilLine,
  Search,
  TerminalSquare,
  Trash2,
  ListChecks,
} from 'lucide-react';
import { toRelativePath } from '@/lib/utils/path';
import { CodeBlock } from '@/components/code/CodeBlock';
import { languageFromPath } from '@/lib/utils/code-language';


type ToolName =
  | 'read_file'
  | 'list_files'
  | 'search_files'
  | 'write_file'
  | 'edit_file'
  | 'delete_file'
  | 'run_command'
  | 'update_todo';

interface TodoTask {
  id: string;
  title: string;
  status: 'pending' | 'in_progress' | 'completed';
}

export interface AgentToolCardProps {
  toolName: string;
  /** `tool_use` = the call itself, `tool_result` = its output. */
  kind: 'use' | 'result';
  content: string;
  metadata?: Record<string, unknown> | null;
  isExpanded?: boolean;
  onToggle?: (next: boolean) => void;
  /** Needed to build a download link for files the agent sends. */
  projectId?: string;
}

const STYLES: Record<string, { badge: string; icon: string }> = {
  read_file: { badge: 'text-sky-300 border-sky-400/30 bg-sky-400/10', icon: 'text-sky-300' },
  list_files: { badge: 'text-sky-300 border-sky-400/30 bg-sky-400/10', icon: 'text-sky-300' },
  search_files: { badge: 'text-sky-300 border-sky-400/30 bg-sky-400/10', icon: 'text-sky-300' },
  write_file: { badge: 'text-emerald-300 border-emerald-400/30 bg-emerald-400/10', icon: 'text-emerald-300' },
  edit_file: { badge: 'text-amber-300 border-amber-400/30 bg-amber-400/10', icon: 'text-amber-300' },
  delete_file: { badge: 'text-rose-300 border-rose-400/30 bg-rose-400/10', icon: 'text-rose-300' },
  run_command: { badge: 'text-zinc-200 border-zinc-500/40 bg-zinc-800/80', icon: 'text-zinc-300' },
  update_todo: { badge: 'text-violet-300 border-violet-400/30 bg-violet-400/10', icon: 'text-violet-300' },
  create_repo: { badge: 'text-fuchsia-300 border-fuchsia-400/30 bg-fuchsia-400/10', icon: 'text-fuchsia-300' },
  github_push: { badge: 'text-fuchsia-300 border-fuchsia-400/30 bg-fuchsia-400/10', icon: 'text-fuchsia-300' },
  github_list_repos: { badge: 'text-fuchsia-300 border-fuchsia-400/30 bg-fuchsia-400/10', icon: 'text-fuchsia-300' },
  github_load_repo: { badge: 'text-fuchsia-300 border-fuchsia-400/30 bg-fuchsia-400/10', icon: 'text-fuchsia-300' },
  github_create_pr: { badge: 'text-fuchsia-300 border-fuchsia-400/30 bg-fuchsia-400/10', icon: 'text-fuchsia-300' },
};

const DEFAULT_STYLE = { badge: 'text-zinc-300 border-zinc-600/40 bg-zinc-800/60', icon: 'text-zinc-300' };

function ToolIcon({ name, className }: { name: string; className: string }) {
  const props = { size: 14, className };
  switch (name) {
    case 'read_file':
      return <FileText {...props} />;
    case 'list_files':
      return <FolderTree {...props} />;
    case 'search_files':
      return <Search {...props} />;
    case 'write_file':
      return <FilePlus2 {...props} />;
    case 'edit_file':
      return <PencilLine {...props} />;
    case 'delete_file':
      return <Trash2 {...props} />;
    case 'run_command':
      return <TerminalSquare {...props} />;
    case 'update_todo':
      return <ListChecks {...props} />;
    case 'create_repo':
    case 'github_push':
      return <Github {...props} />;
    case 'github_list_repos':
      return <GitBranch {...props} />;
    case 'github_load_repo':
      return <FolderDown {...props} />;
    case 'github_create_pr':
      return <GitPullRequest {...props} />;
    default:
      return <CircleDashed {...props} />;
  }
}

export function AgentToolCard({ toolName, kind, content, metadata, isExpanded, onToggle, projectId }: AgentToolCardProps) {
  const [uncontrolled, setUncontrolled] = useState(false);
  const expanded = typeof isExpanded === 'boolean' ? isExpanded : uncontrolled;
  const style = STYLES[toolName] ?? DEFAULT_STYLE;

  const meta = (metadata ?? {}) as Record<string, unknown>;
  const input = (meta.input ?? {}) as Record<string, unknown>;
  const isError = meta.isError === true || /^ERROR:/i.test(content.trim());

  const path = useMemo(() => {
    const raw = typeof input.path === 'string' ? input.path : typeof input.dir === 'string' ? input.dir : '';
    return raw ? toRelativePath(raw) : '';
  }, [input.path, input.dir]);

  const command = typeof input.command === 'string' ? input.command : '';
  const query = typeof input.query === 'string' ? input.query : '';
  const tasks = Array.isArray(meta.tasks) ? (meta.tasks as TodoTask[]) : [];

  const oldCode = typeof input.oldCode === 'string' ? input.oldCode : '';
  const newCode = typeof input.newCode === 'string' ? input.newCode : '';

  const exitCode = useMemo(() => {
    const match = content.match(/^exit code (\d+)/m);
    return match ? Number(match[1]) : null;
  }, [content]);

  const label = useMemo(() => {
    if (toolName === 'update_todo') {
      const done = tasks.filter((task) => task.status === 'completed').length;
      return `Tasks ${done}/${tasks.length}`;
    }
    if (toolName === 'run_command') return command || 'Run command';
    if (toolName === 'github_list_repos') return 'Listing GitHub repositories';
    if (toolName === 'github_load_repo') {
      const owner = typeof input.owner === 'string' ? input.owner : '';
      const repo = typeof input.repo === 'string' ? input.repo : '';
      return owner && repo ? `Loading ${owner}/${repo}` : 'Loading repository';
    }
    if (toolName === 'github_create_pr') return 'Opening pull request';
    if (toolName === 'create_repo') {
      const name = typeof input.name === 'string' ? input.name : '';
      return name ? `Creating ${name}` : 'Creating repository';
    }
    if (toolName === 'github_push') return 'Committing and pushing';
    if (toolName === 'search_files') return query ? `Searched "${query}"` : 'Searched';
    if (toolName === 'list_files') return path || 'project root';
    return path || content.split('\n')[0]?.slice(0, 80) || '';
  }, [toolName, command, query, path, tasks, content]);

  const body = content.replace(/^exit code -?\d+\n?/m, '').trim();
  const canExpand = Boolean(body) || tasks.length > 0 || (oldCode && newCode);

  const toggle = () => {
    if (!canExpand) return;
    const next = !expanded;
    if (typeof isExpanded !== 'boolean') setUncontrolled(next);
    onToggle?.(next);
  };

  if (toolName === 'update_todo' && tasks.length > 0) {
    return (
      <div className="my-2 rounded-lg border border-violet-400/20 bg-zinc-900/70 px-3 py-2">
        <div className="mb-1.5 flex items-center gap-2 text-[11px] font-medium uppercase tracking-wide text-violet-300">
          <ListChecks size={13} /> Task list
        </div>
        <ul className="space-y-1">
          {tasks.map((task) => (
            <li key={task.id} className="flex items-center gap-2 text-xs text-zinc-200">
              {task.status === 'completed' ? (
                <Check size={13} className="text-emerald-400" />
              ) : task.status === 'in_progress' ? (
                <Loader2 size={13} className="animate-spin text-amber-300" />
              ) : (
                <CircleDot size={13} className="text-zinc-500" />
              )}
              <span className={task.status === 'completed' ? 'text-zinc-500 line-through' : ''}>{task.title}</span>
            </li>
          ))}
        </ul>
      </div>
    );
  }

  return (
    <div className="my-1 overflow-hidden rounded-lg border border-white/[0.06] bg-white/[0.02] backdrop-blur-sm">
      <button
        type="button"
        onClick={toggle}
        className="flex w-full items-center gap-2 px-3 py-1.5 text-left transition-colors hover:bg-white/[0.05]"
        aria-expanded={expanded}
      >
        {canExpand ? (
          expanded ? (
            <ChevronDown size={13} className="shrink-0 text-zinc-500" />
          ) : (
            <ChevronRight size={13} className="shrink-0 text-zinc-500" />
          )
        ) : (
          <span className="w-[13px]" />
        )}
        <ToolIcon name={toolName} className={`shrink-0 ${style.icon}`} />
        <span className={`shrink-0 rounded border px-1.5 py-[1px] text-[10px] font-medium uppercase tracking-wide ${style.badge}`}>
          {toolName.replace('_', ' ')}
        </span>
        <span className="truncate font-mono text-xs text-zinc-300">{label}</span>
        <span className="ml-auto flex shrink-0 items-center gap-1.5 text-[10px] text-zinc-500">
          {kind === 'use' && !isError ? (
            <Loader2 size={11} className="animate-spin" />
          ) : isError ? (
            <span className="text-rose-400">failed</span>
          ) : toolName === 'run_command' && exitCode !== null ? (
            <span className={exitCode === 0 ? 'text-emerald-400' : 'text-rose-400'}>exit {exitCode}</span>
          ) : (
            <Check size={11} className="text-emerald-400" />
          )}
        </span>
      </button>

      {/* The call row carries the path; the result row only carries the text. */}
      {toolName === 'send_file' && !isError && projectId && path && (
        <div className="border-t border-zinc-800 px-2.5 py-2">
          <a
            href={`/api/projects/${projectId}/files/download?path=${encodeURIComponent(path)}`}
            download
            className="inline-flex items-center gap-1.5 rounded-md border border-emerald-400/30 bg-emerald-400/10 px-2 py-1 text-[11px] font-medium text-emerald-300 transition hover:bg-emerald-400/20"
          >
            <Download size={12} />
            {path.split('/').pop() || 'Download'}
          </a>
          {typeof input.note === 'string' && input.note.trim() && (
            <p className="mt-1 text-[11px] text-zinc-400">{input.note}</p>
          )}
        </div>
      )}

      {expanded && (
        <div className="border-t border-zinc-800">
          {oldCode && newCode ? (
            <div className="space-y-1.5 p-1.5">
              <CodeBlock
                code={oldCode}
                language={languageFromPath(path)}
                label="before"
                maxHeight={220}
                className="border-rose-500/20"
              />
              <CodeBlock
                code={newCode}
                language={languageFromPath(path)}
                label="after"
                maxHeight={260}
                className="border-emerald-500/20"
              />
            </div>
          ) : toolName === 'run_command' ? (
            <CodeBlock
              code={`$ ${command}${body ? `\n${body}` : ''}`}
              language="bash"
              showCopy={false}
              maxHeight={320}
              label="terminal"
              className="border-0"
            />
          ) : (
            <CodeBlock
              code={body || '(no output)'}
              language={languageFromPath(path)}
              showCopy={Boolean(body)}
              maxHeight={320}
              label={path ? languageFromPath(path) : undefined}
              className="border-0"
            />
          )}
        </div>
      )}
    </div>
  );
}

export default AgentToolCard;
