import 'server-only';

import { getProjectById, updateProject } from '@/lib/services/project';
import {
  getProjectService,
  upsertProjectServiceConnection,
  updateProjectServiceData,
} from '@/lib/services/project-services';
import { readAllProjectFiles } from '@/lib/workspace/memory';
import { prisma } from '@/lib/db/client';
import {
  createRepositoryForUser,
  getAuthenticatedUser,
  getOctokitForUser,
  getRepositoryDetails,
  listRepositoryFiles,
  readRepositoryFile,
  repositoryExists,
  commitFiles,
  ensureBranch,
  importRepositoryTree,
  listBranches,
  createPullRequest,
} from '@/lib/github/contents';
import type { GitHubUserInfo, CreateRepoOptions, GitHubRepositoryInfo } from '@/types/shared';

export class GitHubError extends Error {
  constructor(message: string, readonly status?: number) {
    super(message);
    this.name = 'GitHubError';
  }
}

function translateGitHubError(error: unknown): never {
  const status = (error as { status?: number }).status;
  const message = error instanceof Error ? error.message : 'GitHub request failed';
  // "Bad credentials" reaches us as a 401 without the status field in some
  // Octokit versions, so the message alone has to be enough to detect it.
  const expired = status === 401 || /bad credentials|requires authentication/i.test(message);
  if (expired) {
    throw new GitHubError(
      'Koneksi GitHub sudah kedaluwarsa. Hubungkan ulang lewat tombol GitHub di header workspace.',
      401,
    );
  }
  if (status === 403) {
    throw new GitHubError(
      'GitHub menolak permintaan. Pastikan izin "repo" diberikan dan token belum kedaluwarsa.',
      403,
    );
  }
  if (status === 404) {
    throw new GitHubError('Repository GitHub tidak ditemukan.', 404);
  }
  if (status === 422) {
    throw new GitHubError(message, 422);
  }
  throw new GitHubError(message, status);
}

export async function getGithubUser(userId: string): Promise<GitHubUserInfo> {
  try {
    const user = await getAuthenticatedUser(userId);
    return { login: user.login, name: user.name ?? undefined, email: user.email ?? undefined };
  } catch (error) {
    translateGitHubError(error);
  }
}

export interface GithubContextState {
  connected: boolean;
  login: string | null;
  owner: string | null;
  repo: string | null;
  branch: string | null;
}

/** Never throws: the prompt needs a snapshot, not an error path. */
export async function getGithubContextState(
  userId: string,
  projectId: string,
): Promise<GithubContextState> {
  let login: string | null = null;
  try {
    const user = await getAuthenticatedUser(userId);
    login = user.login;
  } catch {
    return { connected: false, login: null, owner: null, repo: null, branch: null };
  }

  let owner: string | null = null;
  let repo: string | null = null;
  let branch: string | null = null;
  try {
    const service = await getProjectService(projectId, 'github');
    const data = service?.serviceData as Record<string, unknown> | undefined;
    if (typeof data?.owner === 'string' && typeof data?.repo_name === 'string') {
      owner = data.owner;
      repo = data.repo_name;
      branch = typeof data.default_branch === 'string' ? data.default_branch : null;
    }
  } catch {
    // No linked repo is a normal state, not a failure.
  }

  return { connected: true, login, owner, repo, branch };
}

export async function checkRepositoryAvailability(userId: string, repoName: string) {
  try {
    const user = await getAuthenticatedUser(userId);
    const exists = await repositoryExists(userId, user.login, repoName);
    return { exists, username: user.login };
  } catch (error) {
    translateGitHubError(error);
  }
}

export async function createRepository(userId: string, options: CreateRepoOptions) {
  try {
    const repo = await createRepositoryForUser(userId, options.repoName, {
      description: options.description,
      isPrivate: options.private ?? true,
    });
    return repo;
  } catch (error) {
    if ((error as { status?: number }).status === 422) {
      throw new GitHubError(
        `Repository name "${options.repoName}" is unavailable or already exists.`,
        422,
      );
    }
    translateGitHubError(error);
  }
}

export async function getGithubRepositoryDetails(
  userId: string,
  owner: string,
  repo: string,
): Promise<GitHubRepositoryInfo> {
  try {
    const details = await getRepositoryDetails(userId, owner, repo);
    return {
      id: details.id,
      name: details.name,
      full_name: details.fullName,
      owner: { login: details.owner, id: null },
      default_branch: details.defaultBranch,
    };
  } catch (error) {
    translateGitHubError(error);
  }
}

export async function listUserRepositories(userId: string) {
  try {
    const { octokit } = await getOctokitForUser(userId);
    const { data } = await octokit.rest.repos.listForAuthenticatedUser({
      per_page: 100,
      sort: 'updated',
    });

    return data.map((repo) => ({
      fullName: repo.full_name,
      owner: repo.owner.login,
      name: repo.name,
      private: repo.private,
      defaultBranch: repo.default_branch,
      htmlUrl: repo.html_url,
      description: repo.description,
      updatedAt: repo.updated_at,
    }));
  } catch (error) {
    translateGitHubError(error);
  }
}

export async function linkProjectToGitHub(
  userId: string,
  projectId: string,
  owner: string,
  repo: string,
) {
  const project = await getProjectById(projectId);
  if (!project) throw new GitHubError('Project not found', 404);

  try {
    const details = await getRepositoryDetails(userId, owner, repo);
    await upsertProjectServiceConnection(projectId, 'github', {
      owner: details.owner,
      repo_name: details.name,
      repo_url: details.htmlUrl,
      clone_url: details.cloneUrl,
      default_branch: details.defaultBranch,
      private: details.private,
      connected_at: new Date().toISOString(),
    });
    await updateProject(projectId, {
      repoPath: `${details.owner}/${details.name}`,
      repoBranch: details.defaultBranch,
    });
    return details;
  } catch (error) {
    translateGitHubError(error);
  }
}

async function getLinkedRepo(userId: string, projectId: string) {
  const service = await getProjectService(projectId, 'github');
  const data = service?.serviceData as Record<string, unknown> | undefined;
  if (typeof data?.owner !== 'string' || typeof data?.repo_name !== 'string') {
    throw new GitHubError('GitHub repository not connected', 400);
  }
  return {
    owner: data.owner,
    repo: data.repo_name,
    branch: typeof data.default_branch === 'string' ? data.default_branch : null,
  };
}

export async function listProjectRepositoryFiles(userId: string, projectId: string) {
  const linked = await getLinkedRepo(userId, projectId);
  return listRepositoryFiles(userId, linked);
}

export async function readProjectRepositoryFile(userId: string, projectId: string, path: string) {
  const linked = await getLinkedRepo(userId, projectId);
  return readRepositoryFile(userId, linked, path);
}

export async function connectProjectToGitHub(
  userId: string,
  projectId: string,
  options: CreateRepoOptions,
) {
  const project = await getProjectById(projectId);
  if (!project) {
    throw new Error('Project not found');
  }

  try {
    const user = await getAuthenticatedUser(userId);
    const repo = await createRepository(userId, options);
    const owner = (repo.owner?.login as string) ?? user.login;
    const defaultBranch = (repo.default_branch as string) ?? 'main';

    const files = await readAllProjectFiles(projectId);
    if (files.length > 0) {
      await commitFiles(
        userId,
        { owner, repo: repo.name, branch: defaultBranch },
        files,
        'Initial commit from EXELYN AI',
      );
    }

    await updateProject(projectId, {
      repoPath: `${owner}/${repo.name}`,
      repoBranch: defaultBranch,
    });

    const serviceData = {
      repo_url: repo.html_url,
      repo_name: repo.name,
      clone_url: repo.clone_url,
      default_branch: defaultBranch,
      owner,
    };

    await upsertProjectServiceConnection(projectId, 'github', serviceData);

    return serviceData;
  } catch (error) {
    if (error instanceof GitHubError) throw error;
    translateGitHubError(error);
  }
}

export interface PushOptions {
  message?: string;
  /** `branch` commits straight to the branch, `pr` commits to a new branch and opens a pull request. */
  mode?: 'branch' | 'pr';
  branch?: string | null;
  baseBranch?: string | null;
  deletePaths?: string[];
}

export interface PushResult {
  commitSha: string;
  branch: string;
  pullRequestUrl?: string;
  pullRequestNumber?: number;
}

/**
 * Commit the current workspace to GitHub. Optionally pushes to a fresh branch
 * and opens a pull request, so the user can review the agent's work first.
 */
export async function pushWorkspaceToGitHub(
  userId: string,
  projectId: string,
  options: PushOptions = {},
): Promise<PushResult> {
  const service = await getProjectService(projectId, 'github');
  const data = service?.serviceData as Record<string, unknown> | undefined;
  const owner = typeof data?.owner === 'string' ? data.owner : null;
  const repoName = typeof data?.repo_name === 'string' ? data.repo_name : null;
  if (!owner || !repoName) throw new GitHubError('GitHub repository not connected', 404);

  const baseBranch =
    options.baseBranch ||
    (typeof data?.default_branch === 'string' ? data.default_branch : null) ||
    'main';
  const targetBranch =
    options.mode === 'pr'
      ? options.branch || `exelyn/update-${new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)}`
      : options.branch || baseBranch;

  const files = await readAllProjectFiles(projectId);
  if (files.length === 0) throw new GitHubError('Workspace is empty; nothing to push', 400);

  try {
    if (targetBranch !== baseBranch) {
      await ensureBranch(userId, { owner, repo: repoName }, targetBranch, baseBranch);
    }

    const commitSha = await commitFiles(
      userId,
      { owner, repo: repoName, branch: targetBranch },
      files,
      options.message?.trim() || 'Update from EXELYN AI',
      { deletePaths: options.deletePaths },
    );

    let pullRequestUrl: string | undefined;
    let pullRequestNumber: number | undefined;
    if (options.mode === 'pr' && targetBranch !== baseBranch) {
      const pr = await createPullRequest(
        userId,
        { owner, repo: repoName },
        {
          title: options.message?.trim() || 'Update from EXELYN AI',
          head: targetBranch,
          base: baseBranch,
          body: 'Opened by EXELYN AI from the workspace.',
        },
      );
      pullRequestUrl = pr.url;
      pullRequestNumber = pr.number;
    }

    await updateProjectServiceData(projectId, 'github', {
      last_pushed_at: new Date().toISOString(),
      last_commit_sha: commitSha,
      active_branch: targetBranch,
    });

    return { commitSha, branch: targetBranch, pullRequestUrl, pullRequestNumber };
  } catch (error) {
    if (error instanceof GitHubError) throw error;
    translateGitHubError(error);
  }
}

/**
 * Download a repository branch into the project workspace so the agent and the
 * browser WebContainer work on the user's real code.
 */
export async function importRepositoryIntoProject(
  userId: string,
  projectId: string,
  input: { owner: string; repo: string; branch?: string | null },
) {
  const details = await getRepositoryDetails(userId, input.owner, input.repo);
  const branch = input.branch || details.defaultBranch;
  const imported = await importRepositoryTree(userId, {
    owner: details.owner,
    repo: details.name,
    branch,
  });

  if (imported.files.length === 0) {
    throw new GitHubError('That branch has no importable text files', 422);
  }

  await prisma.$transaction([
    prisma.projectFile.deleteMany({ where: { projectId } }),
    prisma.projectFile.createMany({
      data: imported.files.map((file) => ({
        projectId,
        path: file.path,
        content: file.content,
        size: Buffer.byteLength(file.content, 'utf8'),
      })),
    }),
  ]);

  await updateProject(projectId, {
    repoPath: `${details.owner}/${details.name}`,
    repoBranch: branch,
  });

  await upsertProjectServiceConnection(projectId, 'github', {
    owner: details.owner,
    repo_name: details.name,
    repo_url: details.htmlUrl,
    clone_url: details.cloneUrl,
    default_branch: details.defaultBranch,
    active_branch: branch,
    private: details.private,
    connected_at: new Date().toISOString(),
  });

  return {
    owner: details.owner,
    repo: details.name,
    branch,
    defaultBranch: details.defaultBranch,
    fileCount: imported.files.length,
    totalFiles: imported.totalFiles,
    truncated: imported.truncated,
    files: imported.files,
  };
}

export async function listRepositoryBranches(userId: string, owner: string, repo: string) {
  return listBranches(userId, owner, repo);
}

export async function pushProjectToGitHub(userId: string, projectId: string) {
  try {
    const project = await getProjectById(projectId);
    if (!project) {
      throw new Error('Project not found');
    }

    const service = await getProjectService(projectId, 'github');
    const data = service?.serviceData as Record<string, unknown> | undefined;
    const owner = typeof data?.owner === 'string' ? data.owner : null;
    const repoName = typeof data?.repo_name === 'string' ? data.repo_name : null;
    const branch = typeof data?.default_branch === 'string' ? data.default_branch : 'main';

    if (!owner || !repoName) {
      throw new GitHubError('GitHub repository not connected', 404);
    }

    const files = await readAllProjectFiles(projectId);
    if (files.length === 0) {
      throw new GitHubError('Workspace is empty; nothing to push', 400);
    }

    const sha = await commitFiles(
      userId,
      { owner, repo: repoName, branch },
      files,
      'Update from EXELYN AI',
    );

    await updateProjectServiceData(projectId, 'github', {
      last_pushed_at: new Date().toISOString(),
      last_commit_sha: sha,
    });

    return { commitSha: sha };
  } catch (error) {
    if (error instanceof GitHubError) throw error;
    if (error instanceof Error && error.message === 'Project not found') {
      throw new GitHubError('Project not found', 404);
    }
    translateGitHubError(error);
  }
}

/** Best-effort push after an agent run. No-op when the project is not linked. */
export async function autoSyncProjectToGitHub(
  userId: string,
  projectId: string,
): Promise<{ commitSha: string } | null> {
  const service = await getProjectService(projectId, 'github');
  if (!service) return null;
  return pushProjectToGitHub(userId, projectId);
}
