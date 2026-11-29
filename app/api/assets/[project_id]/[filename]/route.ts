import { NextResponse } from 'next/server';
import { requireProjectAccess } from '@/lib/auth/guards';
import { getProjectAssetUrl } from '@/lib/services/assets';

interface RouteContext {
  params: Promise<{ project_id: string; filename: string }>;
}

export async function GET(_request: Request, { params }: RouteContext) {
  const { project_id, filename } = await params;
  await requireProjectAccess(project_id);

  try {
    const url = await getProjectAssetUrl(project_id, filename);
    return NextResponse.redirect(url, 307);
  } catch (error) {
    console.error('[Assets Get] Failed:', error);
    return NextResponse.json({ success: false, error: 'Image not found' }, { status: 404 });
  }
}

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
