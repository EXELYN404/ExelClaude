import { NextRequest, NextResponse } from 'next/server';
import { requireProjectAccess } from '@/lib/auth/guards';
import { linkProjectToGitHub } from '@/lib/services/github';

interface RouteContext {
  params: Promise<{ project_id: string }>;
}

export async function POST(request: NextRequest, { params }: RouteContext) {
  try {
    const { project_id } = await params;
    const { user } = await requireProjectAccess(project_id);
    const body = await request.json().catch(() => ({}));

    const fullName =
      typeof body?.full_name === 'string'
        ? body.full_name
        : typeof body?.fullName === 'string'
          ? body.fullName
          : '';
    const [owner, repo] = fullName.split('/');

    if (!owner || !repo) {
      return NextResponse.json(
        { success: false, error: 'full_name must be in the form owner/repository' },
        { status: 400 },
      );
    }

    const result = await linkProjectToGitHub(user.id, project_id, owner, repo);
    return NextResponse.json({ success: true, repository: result });
  } catch (error) {
    console.error('[API] Failed to link GitHub repository:', error);
    const status =
      error instanceof Error && 'status' in error
        ? (error as { status?: number }).status ?? 500
        : 500;
    return NextResponse.json(
      {
        success: false,
        error: 'Failed to link GitHub repository',
        message: error instanceof Error ? error.message : 'Unknown error',
      },
      { status },
    );
  }
}

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
