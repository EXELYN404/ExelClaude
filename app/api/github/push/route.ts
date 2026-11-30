/**
 * POST /api/github/push
 *
 * Commits the project workspace to GitHub. With `mode: 'pr'` the commit lands on
 * a fresh branch and a pull request is opened against the base branch.
 */

import { NextResponse } from 'next/server';
import { requireProjectAccess } from '@/lib/auth/guards';
import { pushWorkspaceToGitHub } from '@/lib/services/github';

interface PushBody {
  projectId?: unknown;
  message?: unknown;
  mode?: unknown;
  branch?: unknown;
  baseBranch?: unknown;
  deletePaths?: unknown;
}

function readString(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}

export async function POST(request: Request) {
  try {
    const body = (await request.json().catch(() => ({}))) as PushBody;
    const projectId = readString(body.projectId);
    if (!projectId) {
      return NextResponse.json({ success: false, error: 'projectId is required' }, { status: 400 });
    }

    const mode = body.mode === 'pr' ? 'pr' : 'branch';
    const deletePaths = Array.isArray(body.deletePaths)
      ? body.deletePaths.filter((path): path is string => typeof path === 'string' && path.length > 0)
      : undefined;

    const { user } = await requireProjectAccess(projectId);
    const result = await pushWorkspaceToGitHub(user.id, projectId, {
      message: readString(body.message) ?? undefined,
      mode,
      branch: readString(body.branch),
      baseBranch: readString(body.baseBranch),
      deletePaths,
    });

    return NextResponse.json({
      success: true,
      data: result,
      commit_sha: result.commitSha,
      branch: result.branch,
      pull_request_url: result.pullRequestUrl ?? null,
    });
  } catch (error) {
    console.error('[API] Failed to push workspace to GitHub:', error);
    const status = error instanceof Error && 'status' in error ? (error as { status?: number }).status ?? 500 : 500;
    return NextResponse.json(
      {
        success: false,
        error: 'Failed to push to GitHub',
        message: error instanceof Error ? error.message : 'Unknown error',
      },
      { status },
    );
  }
}

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 300;
