/**
 * GET /api/projects/[id]/files/fingerprint
 * Cheap change detector: the chat page uses it to decide whether a finished
 * agent turn actually touched files before it boots a WebContainer preview,
 * which costs hundreds of MB in the browser.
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

    const aggregate = await prisma.projectFile.aggregate({
      where: { projectId: project_id },
      _count: { _all: true },
      _sum: { size: true },
      _max: { updatedAt: true },
    });

    const count = aggregate._count._all;
    const bytes = aggregate._sum.size ?? 0;
    const updatedAt = aggregate._max.updatedAt?.toISOString() ?? '';

    return NextResponse.json({
      success: true,
      data: { count, bytes, version: `${count}:${bytes}:${updatedAt}` },
    });
  } catch (error) {
    console.error('[API] Failed to fingerprint project files:', error);
    return NextResponse.json(
      { success: false, error: error instanceof Error ? error.message : 'Failed to fingerprint files' },
      { status: 500 },
    );
  }
}

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
