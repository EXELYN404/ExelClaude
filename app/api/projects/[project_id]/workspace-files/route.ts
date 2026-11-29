/**
 * GET /api/projects/[id]/workspace-files
 * Flat snapshot of the project's files, consumed by the browser WebContainer
 * runtime when it boots a workspace.
 */

import { NextResponse } from 'next/server';
import { requireProjectAccess } from '@/lib/auth/guards';
import { prisma } from '@/lib/db/client';

interface RouteContext {
  params: Promise<{ project_id: string }>;
}

export async function GET(_request: Request, { params }: RouteContext) {
  try {
    const { project_id } = await params;
    await requireProjectAccess(project_id);

    const files = await prisma.projectFile.findMany({
      where: { projectId: project_id },
      select: { path: true, content: true },
      orderBy: { path: 'asc' },
    });

    return NextResponse.json({ success: true, data: { files } });
  } catch (error) {
    console.error('[API] Failed to load workspace files:', error);
    return NextResponse.json(
      { success: false, error: error instanceof Error ? error.message : 'Failed to load files' },
      { status: 500 },
    );
  }
}

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
