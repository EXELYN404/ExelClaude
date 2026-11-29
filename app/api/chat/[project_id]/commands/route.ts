import { NextResponse } from 'next/server';
import { requireProjectAccess } from '@/lib/auth/guards';
import { listPendingCommands } from '@/lib/services/commands';

interface RouteContext {
  params: Promise<{ project_id: string }>;
}

export async function GET(_request: Request, { params }: RouteContext) {
  try {
    const { project_id } = await params;
    await requireProjectAccess(project_id);
    const commands = await listPendingCommands(project_id);
    return NextResponse.json({ success: true, data: { commands } });
  } catch (error) {
    console.error('[API] Failed to list commands:', error);
    return NextResponse.json(
      { success: false, error: error instanceof Error ? error.message : 'Failed to list commands' },
      { status: 500 },
    );
  }
}

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
