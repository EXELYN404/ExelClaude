import 'server-only';

import { getProjectById, updateProject } from '@/lib/services/project';
import {
  getProjectService,
  upsertProjectServiceConnection,
  updateProjectServiceData,
} from '@/lib/services/project-services';
import { readAllProjectFiles } from '@/lib/workspace/memory';
import {
  createRepositoryForUser,
  getAuthenticatedUser,
  getOctokitForUser,
  getRepositoryDetails,
  listRepositoryFiles,
  readRepositoryFile,
  repositoryExists,
  commitFiles,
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
  if (status === 401) {
    throw new GitHubError('GitHub authorization expired. Sign in with GitHub again.', 401);
  }
  if (status === 403) {
    throw new GitHubError(
      'GitHub denied the request. Make sure the app has the "repo" scope and the token has not expired.',
      403,
    );
  }
  if (status === 404) {
    throw new GitHubError('GitHub repository not found', 404);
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
