import { NextResponse } from 'next/server';
import { requireProjectAccess } from '@/lib/auth/guards';
import { completeCommandRun } from '@/lib/services/commands';

interface RouteContext {
  params: Promise<{ project_id: string; message_id: string }>;
}

export async function POST(request: Request, { params }: RouteContext) {
  try {
    const { project_id, message_id } = await params;
    await requireProjectAccess(project_id);

    const body = (await request.json().catch(() => ({}))) as { output?: unknown; exitCode?: unknown };
    const output = typeof body.output === 'string' ? body.output : '';
    const exitCode = typeof body.exitCode === 'number' ? body.exitCode : 1;

    const metadata = await completeCommandRun(project_id, message_id, { output, exitCode });
    if (!metadata) {
      return NextResponse.json({ success: false, error: 'Command not found' }, { status: 404 });
    }

    return NextResponse.json({ success: true, data: metadata });
  } catch (error) {
    console.error('[API] Failed to complete command:', error);
    return NextResponse.json(
      { success: false, error: error instanceof Error ? error.message : 'Failed to complete command' },
      { status: 500 },
    );
  }
}

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
