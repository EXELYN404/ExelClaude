import { NextResponse } from 'next/server';
import { requireProjectAccess } from '@/lib/auth/guards';
import { uploadProjectAsset } from '@/lib/services/assets';

interface RouteContext {
  params: Promise<{ project_id: string }>;
}

export async function POST(request: Request, { params }: RouteContext) {
  try {
    const { project_id } = await params;
    await requireProjectAccess(project_id);

    const body = await request.json();
    const b64 = typeof body?.b64_png === 'string' ? body.b64_png : null;
    if (!b64) {
      return NextResponse.json({ success: false, error: 'b64_png is required' }, { status: 400 });
    }

    const uploaded = await uploadProjectAsset(
      project_id,
      'logo.png',
      Buffer.from(b64, 'base64'),
      'image/png',
    );

    return NextResponse.json({
      success: true,
      path: 'assets/logo.png',
      public_url: uploaded.publicUrl,
    });
  } catch (error) {
    console.error('[Assets Logo] Failed:', error);
    return NextResponse.json(
      {
        success: false,
        error: 'Failed to save logo',
        message: error instanceof Error ? error.message : 'Unknown error',
      },
      { status: 500 },
    );
  }
}

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
