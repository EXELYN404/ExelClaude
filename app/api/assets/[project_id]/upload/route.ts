import { NextResponse } from 'next/server';
import { randomUUID } from 'crypto';
import { requireProjectAccess } from '@/lib/auth/guards';
import { uploadProjectAsset } from '@/lib/services/assets';
import { classifyAttachment } from '@/lib/attachments';

const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;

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
    if (file.size > MAX_UPLOAD_BYTES) {
      return NextResponse.json(
        { success: false, error: 'File is larger than 10MB' },
        { status: 413 },
      );
    }

    const originalName = file.name || 'attachment';
    const rawExtension = originalName.includes('.') ? originalName.split('.').pop() ?? '' : '';
    const extension = /^[a-z0-9]{1,8}$/i.test(rawExtension) ? `.${rawExtension.toLowerCase()}` : '';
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
      mime: file.type || 'application/octet-stream',
      kind: classifyAttachment(originalName, file.type),
    });
  } catch (error) {
    console.error('[Assets Upload] Failed:', error);
    return NextResponse.json(
      {
        success: false,
        error: 'Failed to upload file',
        message: error instanceof Error ? error.message : 'Unknown error',
      },
      { status: 500 },
    );
  }
}

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
