/**
 * POST /api/sandbox
 *
 * Authenticated control plane for the project's Vercel Sandbox. The browser
 * never holds Vercel credentials: every action is authorised here and executed
 * through `lib/sandbox/vercel`.
 */

import { NextResponse } from 'next/server';
import { isHttpError, requireProjectAccess, requireUser } from '@/lib/auth/guards';
import {
  deleteFile,
  destroySandbox,
  editFile,
  ensureSandbox,
  isSandboxAvailable,
  listFiles,
  previewStatus,
  readFile,
  repoMap,
  runCommand,
  startPreview,
  stopPreview,
  sweepIdle,
  writeFile,
} from '@/lib/sandbox/vercel';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 300;

const PROJECT_ID_RE = /^[A-Za-z0-9_-]{1,64}$/;

type Payload = Record<string, unknown>;

function asString(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

function requireString(value: unknown, field: string): string {
  if (typeof value !== 'string' || !value.trim()) throw new Error(`'${field}' is required`);
  return value;
}

interface Action {
  projectScoped: boolean;
  run: (projectId: string, payload: Payload) => Promise<unknown>;
}

const ACTIONS: Record<string, Action> = {
  health: {
    projectScoped: false,
    run: async () => {
      if (!(await isSandboxAvailable())) throw new Error('Vercel Sandbox is not configured');
      return { status: 'ok' };
    },
  },
  ensure: {
    projectScoped: true,
    run: async (projectId) => {
      const sandbox = await ensureSandbox(projectId);
      return { sandboxId: sandbox.name, status: sandbox.status };
    },
  },
  repo_map: {
    projectScoped: true,
    run: (projectId) => repoMap(projectId),
  },
  list_files: {
    projectScoped: true,
    run: async (projectId, payload) => ({ files: await listFiles(projectId, asString(payload.path)) }),
  },
  read_file: {
    projectScoped: true,
    run: async (projectId, payload) => {
      const path = requireString(payload.path, 'path');
      return { path, content: await readFile(projectId, path) };
    },
  },
  write_file: {
    projectScoped: true,
    run: async (projectId, payload) => {
      const path = requireString(payload.path, 'path');
      const content = asString(payload.content);
      await writeFile(projectId, path, content);
      return { path, bytes: Buffer.byteLength(content, 'utf8') };
    },
  },
  edit_file: {
    projectScoped: true,
    run: async (projectId, payload) => {
      const path = requireString(payload.path, 'path');
      const replacements = await editFile(
        projectId,
        path,
        requireString(payload.oldText, 'oldText'),
        asString(payload.newText),
        Boolean(payload.replaceAll),
      );
      return { path, replacements };
    },
  },
  delete_file: {
    projectScoped: true,
    run: async (projectId, payload) => {
      const path = requireString(payload.path, 'path');
      await deleteFile(projectId, path);
      return { path, deleted: true };
    },
  },
  run_command: {
    projectScoped: true,
    run: (projectId, payload) =>
      runCommand(
        projectId,
        requireString(payload.command, 'command'),
        asString(payload.cwd) || undefined,
        Math.min(Number(payload.timeout) || 120, 300) * 1_000,
      ),
  },
  start_preview: {
    projectScoped: true,
    run: (projectId, payload) => startPreview(projectId, Boolean(payload.force)),
  },
  stop_preview: {
    projectScoped: true,
    run: async (projectId) => {
      await stopPreview(projectId);
      return { stopped: true };
    },
  },
  preview_status: {
    projectScoped: true,
    run: (projectId) => previewStatus(projectId),
  },
  destroy: {
    projectScoped: true,
    run: async (projectId) => {
      await destroySandbox(projectId);
      return { destroyed: true };
    },
  },
};

export async function POST(request: Request) {
  let payload: Payload;
  try {
    payload = (await request.json()) as Payload;
  } catch {
    return NextResponse.json({ success: false, error: 'Invalid JSON body' }, { status: 400 });
  }

  const action = asString(payload.action);
  const route = ACTIONS[action];
  if (!route) {
    return NextResponse.json({ success: false, error: `Unknown action '${action}'` }, { status: 400 });
  }

  try {
    const projectId = asString(payload.projectId);
    if (route.projectScoped) {
      if (!PROJECT_ID_RE.test(projectId)) {
        return NextResponse.json({ success: false, error: 'Invalid projectId' }, { status: 400 });
      }
      await requireProjectAccess(projectId);
      void sweepIdle().catch(() => undefined);
    } else {
      await requireUser();
    }

    const data = await route.run(projectId, payload);
    return NextResponse.json({ success: true, data });
  } catch (error) {
    if (isHttpError(error)) {
      return NextResponse.json({ success: false, error: error.message }, { status: error.status });
    }
    const message = error instanceof Error ? error.message : 'Sandbox request failed';
    console.error('[sandbox] action failed:', action, message);
    return NextResponse.json({ success: false, error: message }, { status: 502 });
  }
}
