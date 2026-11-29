import { NextResponse } from 'next/server';
import { randomUUID } from 'crypto';
import { requireProjectAccess } from '@/lib/auth/guards';
import { uploadProjectAsset } from '@/lib/services/assets';

interface RouteContext {
  params: Promise<{ project_id: string }>;
}

export async function POST(request: Request, { params }: RouteContext) {
  try {
    const { project_id } = await params;
    await requireProjectAccess(project_id);

    const formData = await request.formData();
    const file = formData.get('file');

    if (!(file instanceof File)) {
      return NextResponse.json({ success: false, error: 'File field is required' }, { status: 400 });
    }
    if (!file.type.startsWith('image/')) {
      return NextResponse.json({ success: false, error: 'File must be an image' }, { status: 400 });
    }

    const originalName = file.name || 'image.png';
    const extension = originalName.includes('.') ? `.${originalName.split('.').pop()}` : '.png';
    const filename = `${randomUUID()}${extension}`;

    const uploaded = await uploadProjectAsset(
      project_id,
      filename,
      Buffer.from(await file.arrayBuffer()),
      file.type,
    );

    return NextResponse.json({
      success: true,
      path: `assets/${filename}`,
      filename,
      original_filename: originalName,
      public_url: uploaded.publicUrl,
      url: uploaded.publicUrl,
    });
  } catch (error) {
    console.error('[Assets Upload] Failed:', error);
    return NextResponse.json(
      {
        success: false,
        error: 'Failed to upload image',
        message: error instanceof Error ? error.message : 'Unknown error',
      },
      { status: 500 },
    );
  }
}

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
