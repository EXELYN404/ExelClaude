/**
 * POST /api/sandbox/exec
 *
 * Runs a command in the project's Vercel Sandbox and streams its output as it
 * arrives (`text/plain` chunks). The terminal tab reads this directly, so a slow
 * build prints line by line instead of landing in one block at the end.
 */

import { isHttpError, requireProjectAccess } from '@/lib/auth/guards';
import { runCommandStream } from '@/lib/sandbox/vercel';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 300;

const PROJECT_ID_RE = /^[A-Za-z0-9_-]{1,64}$/;

export async function POST(request: Request) {
  let payload: Record<string, unknown>;
  try {
    payload = (await request.json()) as Record<string, unknown>;
  } catch {
    return Response.json({ success: false, error: 'Invalid JSON body' }, { status: 400 });
  }

  const projectId = typeof payload.projectId === 'string' ? payload.projectId : '';
  const command = typeof payload.command === 'string' ? payload.command.trim() : '';
  const cwd = typeof payload.cwd === 'string' && payload.cwd.trim() ? payload.cwd.trim() : undefined;

  if (!PROJECT_ID_RE.test(projectId)) {
    return Response.json({ success: false, error: 'Invalid projectId' }, { status: 400 });
  }
  if (!command) {
    return Response.json({ success: false, error: 'command is required' }, { status: 400 });
  }

  try {
    await requireProjectAccess(projectId);
  } catch (error) {
    if (isHttpError(error)) {
      return Response.json({ success: false, error: error.message }, { status: error.status });
    }
    return Response.json({ success: false, error: 'Not authorised' }, { status: 403 });
  }

  try {
    const stream = await runCommandStream(projectId, command, cwd);
    return new Response(stream, {
      headers: {
        'Content-Type': 'text/plain; charset=utf-8',
        'Cache-Control': 'no-store, no-transform',
        'X-Accel-Buffering': 'no',
      },
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Command failed to start';
    return Response.json({ success: false, error: message }, { status: 502 });
  }
}
