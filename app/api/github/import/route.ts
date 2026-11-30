/**
 * POST /api/github/import
 *
 * Downloads a repository branch into a project workspace so the agent and the
 * browser WebContainer edit the user's real code.
 */

import { NextResponse } from 'next/server';
import { requireProjectAccess } from '@/lib/auth/guards';
import { importRepositoryIntoProject } from '@/lib/services/github';

interface ImportBody {
  owner?: unknown;
  repo?: unknown;
  branch?: unknown;
  projectId?: unknown;
}

function readString(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}

export async function POST(request: Request) {
  try {
    const body = (await request.json().catch(() => ({}))) as ImportBody;
    const owner = readString(body.owner);
    const repo = readString(body.repo);
    const branch = readString(body.branch);
    const projectId = readString(body.projectId);

    if (!owner || !repo) {
      return NextResponse.json({ success: false, error: 'owner and repo are required' }, { status: 400 });
    }
    if (!projectId) {
      return NextResponse.json({ success: false, error: 'projectId is required' }, { status: 400 });
    }

    const { user } = await requireProjectAccess(projectId);
    const result = await importRepositoryIntoProject(user.id, projectId, { owner, repo, branch });

    return NextResponse.json({
      success: true,
      data: {
        owner: result.owner,
        repo: result.repo,
        branch: result.branch,
        defaultBranch: result.defaultBranch,
        fileCount: result.fileCount,
        totalFiles: result.totalFiles,
        truncated: result.truncated,
        files: result.files,
      },
    });
  } catch (error) {
    console.error('[API] Failed to import GitHub repository:', error);
    const status = error instanceof Error && 'status' in error ? (error as { status?: number }).status ?? 500 : 500;
    return NextResponse.json(
      {
        success: false,
        error: 'Failed to import GitHub repository',
        message: error instanceof Error ? error.message : 'Unknown error',
      },
      { status },
    );
  }
}

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 300;
