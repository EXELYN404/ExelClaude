import { requireProjectAccess } from '@/lib/auth/guards';
import { NextResponse } from 'next/server';
import { pushProjectToGitHub } from '@/lib/services/github';

interface RouteContext {
  params: Promise<{ project_id: string }>;
}

export async function POST(_request: Request, { params }: RouteContext) {
  try {
    const { project_id } = await params;
    const { user } = await requireProjectAccess(project_id);
    const result = await pushProjectToGitHub(user.id, project_id);
    return NextResponse.json({ success: true, message: 'Changes pushed to GitHub', commit_sha: result.commitSha });
  } catch (error) {
    console.error('[API] Failed to push to GitHub:', error);
    const status = error instanceof Error && 'status' in error ? (error as any).status ?? 500 : 500;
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
