/**
 * GET /api/projects/[project_id]/files/download?path=…
 * Streams one workspace file to the browser as a download.
 */

import { NextRequest, NextResponse } from 'next/server';
import { requireProjectAccess } from '@/lib/auth/guards';
import { getProjectById } from '@/lib/services/project';
import { createWorkspace } from '@/lib/workspace';

interface RouteContext {
  params: Promise<{ project_id: string }>;
}

const MIME_BY_EXT: Record<string, string> = {
  md: 'text/markdown; charset=utf-8',
  txt: 'text/plain; charset=utf-8',
  csv: 'text/csv; charset=utf-8',
  json: 'application/json; charset=utf-8',
  html: 'text/html; charset=utf-8',
  css: 'text/css; charset=utf-8',
  js: 'text/javascript; charset=utf-8',
  ts: 'text/plain; charset=utf-8',
  tsx: 'text/plain; charset=utf-8',
  jsx: 'text/plain; charset=utf-8',
  svg: 'image/svg+xml',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  gif: 'image/gif',
  pdf: 'application/pdf',
  zip: 'application/zip',
};

export async function GET(request: NextRequest, { params }: RouteContext) {
  try {
    const { project_id } = await params;
    await requireProjectAccess(project_id);

    const path = request.nextUrl.searchParams.get('path')?.trim();
    if (!path) {
      return NextResponse.json({ success: false, error: 'path is required' }, { status: 400 });
    }

    const project = await getProjectById(project_id);
    if (!project) {
      return NextResponse.json({ success: false, error: 'Project not found' }, { status: 404 });
    }

    const workspace = createWorkspace(project);
    if (!(await workspace.exists(path))) {
      return NextResponse.json({ success: false, error: 'File not found' }, { status: 404 });
    }

    const content = await workspace.read(path);
    const filename = path.split('/').pop() || 'file';
    const extension = filename.includes('.') ? filename.split('.').pop()!.toLowerCase() : '';
    const mime = MIME_BY_EXT[extension] ?? 'application/octet-stream';

    return new NextResponse(content, {
      status: 200,
      headers: {
        'Content-Type': mime,
        'Content-Disposition': `attachment; filename="${filename.replace(/"/g, '')}"`,
        'Cache-Control': 'no-store',
      },
    });
  } catch (error) {
    console.error('[API] Failed to download project file:', error);
    return NextResponse.json(
      { success: false, error: error instanceof Error ? error.message : 'Download failed' },
      { status: 500 },
    );
  }
}

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
