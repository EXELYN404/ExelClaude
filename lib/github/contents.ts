import 'server-only';

import { Octokit } from 'octokit';
import { getGithubToken } from '@/lib/auth/provider-token';

export interface RepoRef {
  owner: string;
  repo: string;
  branch?: string | null;
}

export interface RepoFile {
  path: string;
  content: string;
}

export class GitHubAuthError extends Error {
  readonly status = 401;
  constructor(message = 'GitHub account not connected. Sign in with GitHub again.') {
    super(message);
    this.name = 'GitHubAuthError';
  }
}

export async function getOctokitForUser(userId: string): Promise<{ octokit: Octokit; login: string | null }> {
  const auth = await getGithubToken(userId);
  if (!auth) throw new GitHubAuthError();
  return { octokit: new Octokit({ auth: auth.token }), login: auth.login };
}

export async function getAuthenticatedUser(userId: string) {
  const { octokit } = await getOctokitForUser(userId);
  const { data } = await octokit.rest.users.getAuthenticated();
  return {
    login: data.login,
    name: data.name,
    email: data.email,
    avatarUrl: data.avatar_url,
  };
}

export async function repositoryExists(userId: string, owner: string, repo: string): Promise<boolean> {
  const { octokit } = await getOctokitForUser(userId);
  try {
    await octokit.rest.repos.get({ owner, repo });
    return true;
  } catch (error) {
    const status = (error as { status?: number }).status;
    if (status === 404) return false;
    throw error;
  }
}

export async function createRepositoryForUser(
  userId: string,
  name: string,
  options?: { description?: string; isPrivate?: boolean },
) {
  const { octokit } = await getOctokitForUser(userId);
  const { data } = await octokit.rest.repos.createForAuthenticatedUser({
    name,
    description: options?.description,
    private: options?.isPrivate ?? true,
    auto_init: true,
  });
  return data;
}

export async function getRepositoryDetails(userId: string, owner: string, repo: string) {
  const { octokit } = await getOctokitForUser(userId);
  const { data } = await octokit.rest.repos.get({ owner, repo });
  return {
    id: data.id,
    name: data.name,
    fullName: data.full_name,
    owner: data.owner.login,
    defaultBranch: data.default_branch,
    htmlUrl: data.html_url,
    cloneUrl: data.clone_url,
    private: data.private,
  };
}

export async function listRepositoryFiles(
  userId: string,
  { owner, repo, branch }: RepoRef,
): Promise<Array<{ path: string; size: number }>> {
  const { octokit } = await getOctokitForUser(userId);
  const ref = branch || (await octokit.rest.repos.get({ owner, repo })).data.default_branch;
  const { data: tree } = await octokit.rest.git.getTree({
    owner,
    repo,
    tree_sha: ref,
    recursive: '1',
  });

  return (tree.tree ?? [])
    .filter((item) => item.type === 'blob' && item.path)
    .map((item) => ({ path: item.path as string, size: item.size ?? 0 }));
}

export async function readRepositoryFile(
  userId: string,
  { owner, repo, branch }: RepoRef,
  path: string,
): Promise<string | null> {
  const { octokit } = await getOctokitForUser(userId);
  try {
    const { data } = await octokit.rest.repos.getContent({
      owner,
      repo,
      path,
      ...(branch ? { ref: branch } : {}),
    });

    if (Array.isArray(data) || data.type !== 'file') return null;
    return Buffer.from(data.content, data.encoding as BufferEncoding).toString('utf8');
  } catch (error) {
    if ((error as { status?: number }).status === 404) return null;
    throw error;
  }
}

const IGNORED_REPO_PREFIXES = [
  'node_modules/',
  '.next/',
  '.git/',
  '.vercel/',
  '.turbo/',
  '.cache/',
  'data/',
  'dist/',
  'build/',
  'coverage/',
  '.ssh/',
  '.aws/',
];

const IGNORED_FILE_NAMES = new Set([
  '.DS_Store',
  '.env',
  '.npmrc',
  '.pypirc',
  '.git-credentials',
  'id_rsa',
  'id_ed25519',
]);

/** Secrets and build output must never reach a user's GitHub repository. */
export function isIgnoredRepoPath(path: string): boolean {
  const clean = path.replace(/^\/+/, '');
  if (IGNORED_REPO_PREFIXES.some((prefix) => clean.startsWith(prefix))) return true;

  const name = clean.split('/').pop() ?? clean;
  if (IGNORED_FILE_NAMES.has(name) || name.endsWith('.log')) return true;
  if (name === '.env' || (name.startsWith('.env.') && name !== '.env.example')) return true;
  if (/\.(pem|key|p12|pfx)$/i.test(name)) return true;
  if (/^(service-account|firebase-adminsdk).*\.json$/i.test(name)) return true;
  return false;
}

export async function commitFiles(
  userId: string,
  { owner, repo, branch }: RepoRef,
  files: RepoFile[],
  message: string,
  options?: { deletePaths?: string[] },
): Promise<string> {
  const { octokit } = await getOctokitForUser(userId);
  const targetBranch =
    branch || (await octokit.rest.repos.get({ owner, repo })).data.default_branch;

  const { data: ref } = await octokit.rest.git.getRef({
    owner,
    repo,
    ref: `heads/${targetBranch}`,
  });
  const baseSha = ref.object.sha;

  const { data: baseCommit } = await octokit.rest.git.getCommit({
    owner,
    repo,
    commit_sha: baseSha,
  });

  const publishable = files.filter((file) => !isIgnoredRepoPath(file.path));
  const tree = [
    ...publishable.map((file) => ({
      path: file.path,
      mode: '100644' as const,
      type: 'blob' as const,
      content: file.content,
    })),
    ...(options?.deletePaths ?? []).map((path) => ({
      path,
      mode: '100644' as const,
      type: 'blob' as const,
      sha: null as unknown as string,
    })),
  ];

  const { data: createdTree } = await octokit.rest.git.createTree({
    owner,
    repo,
    base_tree: baseCommit.tree.sha,
    tree,
  });

  const { data: commit } = await octokit.rest.git.createCommit({
    owner,
    repo,
    message,
    tree: createdTree.sha,
    parents: [baseSha],
  });

  await octokit.rest.git.updateRef({
    owner,
    repo,
    ref: `heads/${targetBranch}`,
    sha: commit.sha,
  });

  return commit.sha;
}


/** Text files larger than this are skipped when importing a repository. */
const MAX_IMPORT_FILE_BYTES = 300_000;
const MAX_IMPORT_FILES = 600;
const BINARY_EXTENSIONS = /\.(png|jpe?g|gif|webp|ico|bmp|avif|woff2?|ttf|otf|eot|mp4|mov|mp3|wav|pdf|zip|gz|tar|7z|rar|exe|dll|so|dylib|class|jar|wasm|db|sqlite)$/i;

export interface ImportedRepo {
  files: RepoFile[];
  truncated: boolean;
  totalFiles: number;
}

/**
 * Recursively read a repository branch into flat `{ path, content }` entries
 * ready to be written into the project sandbox. Heavy folders, binaries and oversized files
 * are skipped so a big repo never blows up the browser workspace.
 */
export async function importRepositoryTree(
  userId: string,
  { owner, repo, branch }: RepoRef,
): Promise<ImportedRepo> {
  const { octokit } = await getOctokitForUser(userId);
  const ref = branch || (await octokit.rest.repos.get({ owner, repo })).data.default_branch;
  const { data: tree } = await octokit.rest.git.getTree({
    owner,
    repo,
    tree_sha: ref,
    recursive: '1',
  });

  const candidates = (tree.tree ?? []).filter(
    (item) =>
      item.type === 'blob' &&
      item.path &&
      !isIgnoredRepoPath(item.path) &&
      !BINARY_EXTENSIONS.test(item.path) &&
      (item.size ?? 0) <= MAX_IMPORT_FILE_BYTES,
  );

  const selected = candidates.slice(0, MAX_IMPORT_FILES);
  const files: RepoFile[] = [];
  const concurrency = 8;

  for (let index = 0; index < selected.length; index += concurrency) {
    const batch = selected.slice(index, index + concurrency);
    const results = await Promise.all(
      batch.map(async (item) => {
        try {
          const { data: blob } = await octokit.rest.git.getBlob({
            owner,
            repo,
            file_sha: item.sha as string,
          });
          const content = Buffer.from(blob.content, blob.encoding as BufferEncoding).toString('utf8');
          return { path: item.path as string, content };
        } catch {
          return null;
        }
      }),
    );
    for (const result of results) if (result) files.push(result);
  }

  return {
    files,
    truncated: candidates.length > selected.length,
    totalFiles: candidates.length,
  };
}

/** Create a branch pointing at an existing commit. No-op when it already exists. */
export async function ensureBranch(
  userId: string,
  { owner, repo }: RepoRef,
  branch: string,
  fromBranch: string,
): Promise<void> {
  const { octokit } = await getOctokitForUser(userId);
  try {
    const { data: base } = await octokit.rest.git.getRef({ owner, repo, ref: `heads/${fromBranch}` });
    await octokit.rest.git.createRef({
      owner,
      repo,
      ref: `refs/heads/${branch}`,
      sha: base.object.sha,
    });
  } catch (error) {
    const status = (error as { status?: number }).status;
    // 422 = ref already exists, which is exactly the state we want.
    if (status === 422) return;
    throw error;
  }
}

export async function listBranches(userId: string, owner: string, repo: string) {
  const { octokit } = await getOctokitForUser(userId);
  const { data } = await octokit.rest.repos.listBranches({ owner, repo, per_page: 100 });
  return data.map((branch) => branch.name);
}

export interface UserRepository {
  fullName: string;
  owner: string;
  name: string;
  defaultBranch: string;
  private: boolean;
  description: string | null;
  updatedAt: string | null;
}

/** Repositories the connected account can push to, newest activity first. */
export async function listUserRepositories(userId: string, limit = 50): Promise<UserRepository[]> {
  const { octokit } = await getOctokitForUser(userId);
  const { data } = await octokit.rest.repos.listForAuthenticatedUser({
    per_page: Math.min(Math.max(limit, 1), 100),
    sort: 'updated',
    affiliation: 'owner,collaborator,organization_member',
  });
  return data.map((repo) => ({
    fullName: repo.full_name,
    owner: repo.owner?.login ?? repo.full_name.split('/')[0],
    name: repo.name,
    defaultBranch: repo.default_branch ?? 'main',
    private: Boolean(repo.private),
    description: repo.description ?? null,
    updatedAt: repo.updated_at ?? null,
  }));
}

export async function createPullRequest(
  userId: string,
  { owner, repo }: RepoRef,
  input: { title: string; head: string; base: string; body?: string },
) {
  const { octokit } = await getOctokitForUser(userId);
  const { data } = await octokit.rest.pulls.create({
    owner,
    repo,
    title: input.title,
    head: input.head,
    base: input.base,
    body: input.body,
  });
  return { number: data.number, url: data.html_url };
}
