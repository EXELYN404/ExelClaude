/**
 * GET /api/projects/[project_id]/export
 * Download project source code as a standard ZIP archive (excluding node_modules/.next/.git).
 */

import { NextRequest, NextResponse } from 'next/server';
import { getProjectById } from '@/lib/services/project';
import { createWorkspace } from '@/lib/workspace';
import { createWorkspaceZipBuffer } from '@/lib/utils/zip';

interface RouteContext {
  params: Promise<{ project_id: string }>;
}

function toSafeFilename(name: string): string {
  const slug = name
    .toLowerCase()
    .replace(/[^a-z0-9-_]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return slug || 'EXELYN AI-project';
}

export async function GET(_request: NextRequest, { params }: RouteContext) {
  try {
    const { project_id } = await params;
    const project = await getProjectById(project_id);
    if (!project) {
      return NextResponse.json({ success: false, error: 'Project not found' }, { status: 404 });
    }

    const workspace = createWorkspace(project);
    const hasFiles = (await workspace.paths?.()) ?? [];
    if (hasFiles.length === 0) {
      return NextResponse.json(
        { success: false, error: 'Project has no files to export' },
        { status: 404 },
      );
    }

    const { buffer, fileCount } = await createWorkspaceZipBuffer(workspace);
    const filename = `${toSafeFilename(project.name)}.zip`;

    return new NextResponse(new Uint8Array(buffer), {
      status: 200,
      headers: {
        'Content-Type': 'application/zip',
        'Content-Disposition': `attachment; filename="${filename}"`,
        'Content-Length': String(buffer.length),
        'X-Export-File-Count': String(fileCount),
        'Cache-Control': 'no-store',
      },
    });
  } catch (error) {
    console.error('[API] Failed to export project ZIP:', error);
    return NextResponse.json(
      {
        success: false,
        error: error instanceof Error ? error.message : 'Failed to export project',
      },
      { status: 500 },
    );
  }
}

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
