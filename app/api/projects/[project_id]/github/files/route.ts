import { NextRequest, NextResponse } from 'next/server';
import { requireProjectAccess } from '@/lib/auth/guards';
import { listProjectRepositoryFiles, readProjectRepositoryFile } from '@/lib/services/github';

interface RouteContext {
  params: Promise<{ project_id: string }>;
}

export async function GET(request: NextRequest, { params }: RouteContext) {
  try {
    const { project_id } = await params;
    const { user } = await requireProjectAccess(project_id);
    const path = request.nextUrl.searchParams.get('path');

    if (path) {
      const content = await readProjectRepositoryFile(user.id, project_id, path);
      if (content === null) {
        return NextResponse.json({ success: false, error: 'File not found' }, { status: 404 });
      }
      return NextResponse.json({ success: true, path, content });
    }

    const files = await listProjectRepositoryFiles(user.id, project_id);
    return NextResponse.json({ success: true, files });
  } catch (error) {
    console.error('[API] Failed to read GitHub repository files:', error);
    const status =
      error instanceof Error && 'status' in error
        ? (error as { status?: number }).status ?? 500
        : 500;
    return NextResponse.json(
      {
        success: false,
        error: 'Failed to read GitHub repository files',
        message: error instanceof Error ? error.message : 'Unknown error',
      },
      { status },
    );
  }
}

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
