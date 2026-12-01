'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { usePathname } from 'next/navigation';
import {
  AlertCircle,
  Check,
  ChevronDown,
  GitBranch,
  GitPullRequest,
  Github,
  Loader2,
  Lock,
  RefreshCw,
  Search,
  X,
} from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';

const API_BASE = process.env.NEXT_PUBLIC_API_BASE ?? '';

interface Repository {
  fullName: string;
  owner: string;
  name: string;
  private: boolean;
  defaultBranch: string;
  htmlUrl: string;
  updatedAt: string | null;
}

interface Connection {
  connected: boolean;
  source: 'oauth' | 'pat' | null;
  login: string | null;
  needsReauth: boolean;
}

interface RepoDeliveryMenuProps {
  projectId: string;
  /** Called after a repository is imported into the workspace. */
  onImported?: () => void | Promise<void>;
}

export function RepoDeliveryMenu({ projectId, onImported }: RepoDeliveryMenuProps) {
  const pathname = usePathname();
  const { signInWithGitHub } = useAuth();
  const panelRef = useRef<HTMLDivElement>(null);

  const [open, setOpen] = useState(false);
  const [connection, setConnection] = useState<Connection | null>(null);
  const [loadingConnection, setLoadingConnection] = useState(false);
  const [repos, setRepos] = useState<Repository[]>([]);
  const [loadingRepos, setLoadingRepos] = useState(false);
  const [query, setQuery] = useState('');
  const [selectedRepo, setSelectedRepo] = useState<Repository | null>(null);
  const [branches, setBranches] = useState<string[]>([]);
  const [branch, setBranch] = useState('');
  const [loadingBranches, setLoadingBranches] = useState(false);

  const [importing, setImporting] = useState(false);
  const [importResult, setImportResult] = useState<string | null>(null);

  const [message, setMessage] = useState('');
  const [pushMode, setPushMode] = useState<'branch' | 'pr'>('branch');
  const [pushing, setPushing] = useState(false);
  const [pushResult, setPushResult] = useState<{ text: string; url?: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [needsReconnect, setNeedsReconnect] = useState(false);

  const loadConnection = useCallback(async (): Promise<Connection | null> => {
    setLoadingConnection(true);
    try {
      const response = await fetch(`${API_BASE}/api/github/status`, { cache: 'no-store' });
      const payload = await response.json().catch(() => ({}));
      const next: Connection | null = response.ok ? (payload.connection ?? null) : null;
      setConnection(next);
      return next;
    } catch {
      setConnection(null);
      return null;
    } finally {
      setLoadingConnection(false);
    }
  }, []);

  const loadRepos = useCallback(async () => {
    setLoadingRepos(true);
    setError(null);
    setNeedsReconnect(false);
    try {
      const response = await fetch(`${API_BASE}/api/github/repos`, { cache: 'no-store' });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) {
        setNeedsReconnect(response.status === 401);
        throw new Error(payload?.message || payload?.error || 'Could not load repositories');
      }
      setRepos(Array.isArray(payload.repositories) ? payload.repositories : []);
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : 'Could not load repositories');
    } finally {
      setLoadingRepos(false);
    }
  }, []);

  useEffect(() => {
    if (!open) return;
    void (async () => {
      const current = await loadConnection();
      // Repository listing 401s without a grant, so only ask once connected.
      if (current?.connected) await loadRepos();
    })();
  }, [open, loadConnection, loadRepos]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: MouseEvent) => {
      if (panelRef.current && !panelRef.current.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    return () => document.removeEventListener('mousedown', onPointerDown);
  }, [open]);

  const importRepo = useCallback(async (repo: Repository, targetBranch: string) => {
    setImporting(true);
    setError(null);
    setImportResult(null);
    try {
      const response = await fetch(`${API_BASE}/api/github/import`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          owner: repo.owner,
          repo: repo.name,
          branch: targetBranch,
          projectId,
        }),
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(payload?.message || payload?.error || 'Import failed');
      const count = payload?.data?.fileCount ?? 0;
      setImportResult(
        `${payload?.data?.owner}/${payload?.data?.repo}@${payload?.data?.branch} · ${count} file dimuat`,
      );
      await onImported?.();
    } catch (importError) {
      setError(importError instanceof Error ? importError.message : 'Import failed');
    } finally {
      setImporting(false);
    }
  }, [projectId, onImported]);

  const selectRepo = useCallback(async (repo: Repository) => {
    setSelectedRepo(repo);
    setBranch(repo.defaultBranch);
    setBranches([repo.defaultBranch]);
    setLoadingBranches(true);
    let target = repo.defaultBranch;
    try {
      const params = new URLSearchParams({ owner: repo.owner, repo: repo.name });
      const response = await fetch(`${API_BASE}/api/github/repos?${params.toString()}`, {
        cache: 'no-store',
      });
      const payload = await response.json().catch(() => ({}));
      if (response.ok && Array.isArray(payload.branches) && payload.branches.length > 0) {
        setBranches(payload.branches);
        target = payload.branches.includes(repo.defaultBranch) ? repo.defaultBranch : payload.branches[0];
        setBranch(target);
      }
    } catch {
      // Keep the default branch; the import can still proceed.
    } finally {
      setLoadingBranches(false);
    }
    await importRepo(repo, target);
  }, [importRepo]);

  const handleImport = useCallback(async () => {
    if (!selectedRepo) return;
    await importRepo(selectedRepo, branch);
  }, [importRepo, selectedRepo, branch]);

  const handlePush = useCallback(async () => {
    if (!selectedRepo) return;
    setPushing(true);
    setError(null);
    setPushResult(null);
    try {
      const response = await fetch(`${API_BASE}/api/github/push`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          projectId,
          message: message.trim() || undefined,
          mode: pushMode,
          baseBranch: branch || selectedRepo.defaultBranch,
        }),
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(payload?.message || payload?.error || 'Push failed');
      const sha = String(payload?.commit_sha ?? '').slice(0, 7);
      setPushResult({
        text: payload?.pull_request_url
          ? `Pull request dibuat · commit ${sha}`
          : `Commit ${sha} terkirim ke ${payload?.branch ?? branch}`,
        url: payload?.pull_request_url ?? undefined,
      });
    } catch (pushError) {
      setError(pushError instanceof Error ? pushError.message : 'Push failed');
    } finally {
      setPushing(false);
    }
  }, [selectedRepo, projectId, message, pushMode, branch]);

  const filteredRepos = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return repos.slice(0, 60);
    return repos.filter((repo) => repo.fullName.toLowerCase().includes(needle)).slice(0, 60);
  }, [repos, query]);

  const label = selectedRepo ? selectedRepo.fullName : 'GitHub';

  return (
    <div className="relative" ref={panelRef}>
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        className="flex h-8 items-center gap-1.5 rounded-lg border border-white/10 bg-white/[0.03] px-2.5 text-xs text-zinc-300 transition-colors hover:border-white/20 hover:text-white"
        title="GitHub repositories"
      >
        <Github size={14} />
        <span className="hidden max-w-[160px] truncate sm:inline">{label}</span>
        <ChevronDown size={12} className="text-zinc-500" />
      </button>

      {open && (
        <div className="absolute right-0 top-10 z-50 w-[min(92vw,380px)] overflow-hidden rounded-xl border border-white/10 bg-[#0B0B0E] shadow-[0_24px_60px_-20px_rgba(0,0,0,0.9)]">
          <div className="flex items-center justify-between border-b border-white/10 px-3 py-2.5">
            <div className="flex items-center gap-2 text-xs font-medium text-zinc-200">
              <Github size={14} /> Repositories
            </div>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => void loadRepos()}
                className="rounded p-1 text-zinc-500 hover:text-zinc-200"
                title="Refresh"
              >
                <RefreshCw size={12} className={loadingRepos ? 'animate-spin' : undefined} />
              </button>
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="rounded p-1 text-zinc-500 hover:text-zinc-200"
                title="Close"
              >
                <X size={13} />
              </button>
            </div>
          </div>

          {loadingConnection ? (
            <div className="flex items-center gap-2 px-4 py-6 text-xs text-zinc-500">
              <Loader2 size={12} className="animate-spin" /> Memeriksa koneksi GitHub...
            </div>
          ) : !connection?.connected ? (
            <div className="space-y-3 p-4 text-xs text-zinc-400">
              <p>Hubungkan akun GitHub untuk memuat repositori, mengedit, dan push langsung dari workspace.</p>
              <button
                type="button"
                onClick={() => void signInWithGitHub(pathname || '/app')}
                className="flex w-full items-center justify-center gap-2 rounded-lg bg-white px-3 py-2 text-xs font-medium text-black hover:bg-zinc-200"
              >
                <Github size={13} /> Connect GitHub account
              </button>
            </div>
          ) : (
            <div className="space-y-3 p-3">
              <div className="flex items-center gap-2 rounded-lg border border-white/10 bg-white/[0.03] px-2 py-1.5">
                <Search size={12} className="text-zinc-500" />
                <input
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  placeholder="Cari repositori..."
                  className="w-full bg-transparent text-xs text-zinc-200 placeholder:text-zinc-600 focus:outline-none"
                />
              </div>

              <div className="max-h-52 space-y-1 overflow-y-auto pr-0.5">
                {loadingRepos && repos.length === 0 && (
                  <div className="flex items-center gap-2 px-1 py-3 text-xs text-zinc-500">
                    <Loader2 size={12} className="animate-spin" /> Memuat repositori...
                  </div>
                )}
                {!loadingRepos && filteredRepos.length === 0 && (
                  <div className="px-1 py-3 text-xs text-zinc-500">Tidak ada repositori yang cocok.</div>
                )}
                {filteredRepos.map((repo) => {
                  const active = selectedRepo?.fullName === repo.fullName;
                  return (
                    <button
                      key={repo.fullName}
                      type="button"
                      onClick={() => void selectRepo(repo)}
                      className={`flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-xs transition-colors ${
                        active ? 'bg-white/10 text-white' : 'text-zinc-300 hover:bg-white/[0.06]'
                      }`}
                    >
                      {repo.private ? (
                        <Lock size={11} className="shrink-0 text-zinc-500" />
                      ) : (
                        <Github size={11} className="shrink-0 text-zinc-500" />
                      )}
                      <span className="truncate">{repo.fullName}</span>
                      {active && <Check size={12} className="ml-auto shrink-0 text-emerald-400" />}
                    </button>
                  );
                })}
              </div>

              {selectedRepo && (
                <div className="space-y-2 border-t border-white/10 pt-3">
                  <label className="flex items-center gap-2 text-[11px] text-zinc-500">
                    <GitBranch size={11} /> Branch
                    <select
                      value={branch}
                      onChange={(event) => setBranch(event.target.value)}
                      disabled={loadingBranches}
                      className="ml-auto h-7 max-w-[60%] rounded-md border border-white/10 bg-[#070709] px-2 text-xs text-zinc-200 focus:outline-none"
                    >
                      {branches.map((name) => (
                        <option key={name} value={name}>
                          {name}
                        </option>
                      ))}
                    </select>
                  </label>

                  <button
                    type="button"
                    onClick={() => void handleImport()}
                    disabled={importing}
                    className="flex w-full items-center justify-center gap-2 rounded-lg bg-white px-3 py-2 text-xs font-medium text-black transition-colors hover:bg-zinc-200 disabled:opacity-60"
                  >
                    {importing ? <Loader2 size={12} className="animate-spin" /> : <GitBranch size={12} />}
                    {importing ? 'Memuat repo...' : 'Re-sync'}
                  </button>

                  <div className="space-y-2 rounded-lg border border-white/10 p-2">
                    <div className="text-[11px] font-medium text-zinc-300">Commit &amp; Push</div>
                    <input
                      value={message}
                      onChange={(event) => setMessage(event.target.value)}
                      placeholder="Pesan commit (opsional)"
                      className="w-full rounded-md border border-white/10 bg-[#070709] px-2 py-1.5 text-xs text-zinc-200 placeholder:text-zinc-600 focus:border-white/20 focus:outline-none"
                    />
                    <div className="flex items-center gap-1 rounded-md border border-white/10 bg-white/[0.03] p-0.5 text-[11px]">
                      <button
                        type="button"
                        onClick={() => setPushMode('branch')}
                        className={`flex flex-1 items-center justify-center gap-1 rounded px-2 py-1 ${
                          pushMode === 'branch' ? 'bg-white/10 text-white' : 'text-zinc-400'
                        }`}
                      >
                        <GitBranch size={10} /> Branch aktif
                      </button>
                      <button
                        type="button"
                        onClick={() => setPushMode('pr')}
                        className={`flex flex-1 items-center justify-center gap-1 rounded px-2 py-1 ${
                          pushMode === 'pr' ? 'bg-white/10 text-white' : 'text-zinc-400'
                        }`}
                      >
                        <GitPullRequest size={10} /> Pull request
                      </button>
                    </div>
                    <button
                      type="button"
                      onClick={() => void handlePush()}
                      disabled={pushing}
                      className="flex w-full items-center justify-center gap-2 rounded-lg border border-white/15 bg-white/[0.06] px-3 py-2 text-xs font-medium text-zinc-100 transition-colors hover:bg-white/10 disabled:opacity-60"
                    >
                      {pushing ? <Loader2 size={12} className="animate-spin" /> : <GitPullRequest size={12} />}
                      {pushing ? 'Mengirim...' : pushMode === 'pr' ? 'Commit & buka PR' : 'Commit & Push'}
                    </button>
                  </div>
                </div>
              )}

              {importResult && (
                <div className="flex items-start gap-1.5 rounded-md border border-emerald-900/60 bg-emerald-950/30 px-2 py-1.5 text-[11px] text-emerald-300">
                  <Check size={11} className="mt-0.5 shrink-0" /> <span>{importResult}</span>
                </div>
              )}
              {pushResult && (
                <div className="flex items-start gap-1.5 rounded-md border border-emerald-900/60 bg-emerald-950/30 px-2 py-1.5 text-[11px] text-emerald-300">
                  <Check size={11} className="mt-0.5 shrink-0" />
                  <span>
                    {pushResult.text}
                    {pushResult.url && (
                      <a href={pushResult.url} target="_blank" rel="noopener noreferrer" className="ml-1 underline">
                        buka PR
                      </a>
                    )}
                  </span>
                </div>
              )}
              {error && (
                <div className="flex items-start gap-1.5 rounded-md border border-red-900/60 bg-red-950/30 px-2 py-1.5 text-[11px] text-red-300">
                  <AlertCircle size={11} className="mt-0.5 shrink-0" />
                  <span className="flex-1">{error}</span>
                  {needsReconnect && (
                    <button
                      type="button"
                      onClick={() => void signInWithGitHub(pathname || '/app')}
                      className="shrink-0 rounded border border-red-800 px-1.5 py-0.5 text-[10px] text-red-200 hover:bg-red-900/40"
                    >
                      Hubungkan ulang
                    </button>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export default RepoDeliveryMenu;
