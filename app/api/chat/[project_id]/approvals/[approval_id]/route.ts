import { NextResponse } from 'next/server';
import { requireProjectAccess } from '@/lib/auth/guards';
import { decideApproval } from '@/lib/services/approvals';

interface RouteContext {
  params: Promise<{ project_id: string; approval_id: string }>;
}

export async function POST(request: Request, { params }: RouteContext) {
  try {
    const { project_id, approval_id } = await params;
    await requireProjectAccess(project_id);

    const body = (await request.json().catch(() => ({}))) as { decision?: unknown };
    if (body.decision !== 'approve' && body.decision !== 'reject') {
      return NextResponse.json({ success: false, error: 'decision must be approve or reject' }, { status: 400 });
    }

    const metadata = await decideApproval(project_id, approval_id, body.decision);
    if (!metadata) {
      return NextResponse.json({ success: false, error: 'Approval not found' }, { status: 404 });
    }

    return NextResponse.json({ success: true, data: metadata });
  } catch (error) {
    console.error('[API] Failed to decide approval:', error);
    return NextResponse.json(
      { success: false, error: error instanceof Error ? error.message : 'Failed to decide approval' },
      { status: 500 },
    );
  }
}

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
