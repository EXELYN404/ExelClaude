/**
 * Preview manager for serverless deployments.
 *
 * There is no local dev server on Vercel. Preview runs inside the project's
 * cloud sandbox (E2B) and is exposed through the sandbox's public host.
 */

import { getProjectById, updateProject, updateProjectStatus } from './project';
import { createWorkspace } from '@/lib/workspace';


const PREVIEW_PORT = 3000;
const READY_TIMEOUT_MS = 90_000;

export interface PreviewStatus {
  status: 'stopped' | 'starting' | 'running' | 'unavailable' | 'error';
  url: string | null;
  port: number | null;
  message?: string;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function isPreviewReachable(url: string): Promise<boolean> {
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(5_000) });
    return response.status < 500;
  } catch {
    return false;
  }
}

async function waitForPreview(url: string): Promise<boolean> {
  const deadline = Date.now() + READY_TIMEOUT_MS;
  while (Date.now() < deadline) {
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(5_000) });
      if (response.status < 500) return true;
    } catch {
      // Not ready yet.
    }
    await sleep(2_000);
  }
  return false;
}

export const previewManager = {
  async start(projectId: string): Promise<PreviewStatus> {
    const project = await getProjectById(projectId);
    if (!project) throw new Error('Project not found');

    if (project.previewUrl) {
      if (await isPreviewReachable(project.previewUrl)) {
        return { status: 'running', url: project.previewUrl, port: project.previewPort ?? PREVIEW_PORT };
      }
      // The sandbox behind the stored URL has expired; start a fresh one.
      await updateProject(projectId, { previewUrl: null, previewPort: null });
    }

    const workspace = createWorkspace(project);
    if (!workspace.runCommand || !workspace.getPreviewUrl) {
      return {
        status: 'unavailable',
        url: null,
        port: null,
        message:
          'This project uses the database workspace. Enable the E2B sandbox (SANDBOX_PROVIDER=e2b) for a live preview.',
      };
    }

    const runCommand = workspace.runCommand.bind(workspace);
    const getPreviewUrl = workspace.getPreviewUrl.bind(workspace);
    await updateProjectStatus(projectId, 'running');

    try {
      await runCommand('npm install --no-audit --no-fund');
      if (workspace.startProcess) {
        await workspace.startProcess(`npm run dev -- --port ${PREVIEW_PORT}`);
      } else {
        await runCommand(
          `nohup npm run dev -- --port ${PREVIEW_PORT} > /tmp/exelyn-dev.log 2>&1 &`,
        );
      }

      const url = await getPreviewUrl();
      if (!url) {
        throw new Error('Sandbox did not expose a preview URL');
      }

      const ready = await waitForPreview(url);
      if (!ready) {
        throw new Error('Preview server did not become ready in time');
      }

      await updateProject(projectId, { previewUrl: url, previewPort: PREVIEW_PORT });
      return { status: 'running', url, port: PREVIEW_PORT };
    } catch (error) {
      await updateProjectStatus(projectId, 'error');
      return {
        status: 'error',
        url: null,
        port: null,
        message: error instanceof Error ? error.message : 'Failed to start preview',
      };
    }
  },

  async stop(projectId: string): Promise<PreviewStatus> {
    const project = await getProjectById(projectId);
    if (!project) throw new Error('Project not found');

    const workspace = createWorkspace(project);
    if (workspace.runCommand) {
      await workspace
        .runCommand(`pkill -f "next dev --port ${PREVIEW_PORT}" || true`)
        .catch(() => undefined);
    }
    await workspace.close?.();
    await updateProject(projectId, { previewUrl: null, previewPort: null });
    await updateProjectStatus(projectId, 'stopped');
    return { status: 'stopped', url: null, port: null };
  },

  async getStatus(projectId: string): Promise<PreviewStatus> {
    const project = await getProjectById(projectId);
    if (!project) throw new Error('Project not found');

    if (project.previewUrl) {
      if (await isPreviewReachable(project.previewUrl)) {
        return { status: 'running', url: project.previewUrl, port: project.previewPort ?? PREVIEW_PORT };
      }
      // The sandbox behind the stored URL has expired; start a fresh one.
      await updateProject(projectId, { previewUrl: null, previewPort: null });
    }

    const workspace = createWorkspace(project);
    if (!workspace.runCommand) {
      return { status: 'unavailable', url: null, port: null };
    }
    return { status: 'stopped', url: null, port: null };
  },

  async installDependencies(projectId: string): Promise<{ installed: boolean; output: string }> {
    const project = await getProjectById(projectId);
    if (!project) throw new Error('Project not found');

    const workspace = createWorkspace(project);
    if (!workspace.runCommand) {
      return {
        installed: false,
        output: 'Dependency installation requires the E2B sandbox provider.',
      };
    }

    const result = await workspace.runCommand('npm install --no-audit --no-fund');
    return {
      installed: result.exitCode === 0,
      output: [result.stdout, result.stderr].filter(Boolean).join('\n'),
    };
  },
};
