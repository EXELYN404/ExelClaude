/**
 * POST /api/chat/[project_id]/stop
 * Stop / cancel any in-flight AI generation for the project.
 */

import { NextRequest, NextResponse } from 'next/server';
import { requireProjectAccess } from '@/lib/auth/guards';
import { prisma } from '@/lib/db/client';
import { activeRunRegistry } from '@/lib/services/cli/run-registry';
import { streamManager } from '@/lib/services/stream';

interface RouteContext {
  params: Promise<{ project_id: string }>;
}

export async function POST(_request: NextRequest, { params }: RouteContext) {
  try {
    const { project_id } = await params;
    // Anyone could cancel anyone's run before this guard.
    await requireProjectAccess(project_id);

    // The registry aborts the in-flight model stream and makes the agent loop
    // refuse another step, so this really stops the work and not just the UI.
    const result = activeRunRegistry.stop(project_id);

    await prisma.userRequest.updateMany({
      where: {
        projectId: project_id,
        status: { in: ['pending', 'processing', 'active', 'running'] },
      },
      data: {
        status: 'cancelled',
        errorMessage: null,
        completedAt: new Date(),
      },
    });

    streamManager.publish(project_id, {
      type: 'status',
      data: {
        status: 'cancelled',
        message: 'Dibatalkan oleh pengguna',
        ...(result.requestId ? { requestId: result.requestId } : {}),
      },
    });

    return NextResponse.json({
      success: true,
      status: 'cancelled',
      stopped: result.stopped,
      requestId: result.requestId ?? null,
      provider: result.provider ?? null,
    });
  } catch (error) {
    console.error('[API] Failed to stop AI generation:', error);
    return NextResponse.json(
      {
        success: false,
        error: 'Failed to stop generation',
        message: error instanceof Error ? error.message : 'Unknown error',
      },
      { status: 500 },
    );
  }
}

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
