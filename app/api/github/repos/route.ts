import { NextResponse } from 'next/server';
import { requireUser } from '@/lib/auth/guards';
import { listRepositoryBranches, listUserRepositories } from '@/lib/services/github';

export async function GET(request: Request) {
  try {
    const { user } = await requireUser();
    const url = new URL(request.url);
    const owner = url.searchParams.get('owner');
    const repo = url.searchParams.get('repo');

    // ?owner=x&repo=y lists the branches of one repository for the branch picker.
    if (owner && repo) {
      const branches = await listRepositoryBranches(user.id, owner, repo);
      return NextResponse.json({ success: true, branches });
    }

    const repositories = await listUserRepositories(user.id);
    return NextResponse.json({ success: true, repositories });
  } catch (error) {
    console.error('[API] Failed to list GitHub repositories:', error);
    const status =
      error instanceof Error && 'status' in error
        ? (error as { status?: number }).status ?? 500
        : 500;
    return NextResponse.json(
      {
        success: false,
        error: 'Failed to list GitHub repositories',
        message: error instanceof Error ? error.message : 'Unknown error',
      },
      { status },
    );
  }
}

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
