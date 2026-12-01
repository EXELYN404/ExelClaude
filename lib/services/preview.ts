/**
 * Preview status facade for the project list and older clients.
 *
 * The real work happens in `lib/sandbox/vercel`: these helpers only translate
 * the sandbox state into the shape the existing endpoints already return, and
 * keep `projects.preview_url` in step with it.
 */

import { getProjectById, updateProject } from './project';
import { previewStatus, startPreview, stopPreview } from '@/lib/sandbox/vercel';
import { previewUrlFor } from '@/lib/sandbox/client';

export interface PreviewStatus {
  status: 'stopped' | 'starting' | 'running' | 'unavailable' | 'error';
  url: string | null;
  port: number | null;
  message?: string;
}

export const previewManager = {
  async start(projectId: string): Promise<PreviewStatus> {
    const project = await getProjectById(projectId);
    if (!project) throw new Error('Project not found');

    const sandbox = await startPreview(projectId, true);
    if (sandbox.state === 'ready' && sandbox.url) {
      const url = previewUrlFor(projectId);
      await updateProject(projectId, { previewUrl: url, previewPort: sandbox.port ?? 3000 });
      return { status: 'running', url, port: sandbox.port ?? 3000 };
    }
    return {
      status: sandbox.state === 'error' ? 'error' : 'starting',
      url: null,
      port: sandbox.port,
      message: sandbox.error ?? 'The sandbox preview is starting.',
    };
  },

  async stop(projectId: string): Promise<PreviewStatus> {
    const project = await getProjectById(projectId);
    if (!project) throw new Error('Project not found');

    await stopPreview(projectId);
    if (project.previewUrl || project.previewPort) {
      await updateProject(projectId, { previewUrl: null, previewPort: null });
    }
    return { status: 'stopped', url: null, port: null };
  },

  async getStatus(projectId: string): Promise<PreviewStatus> {
    const project = await getProjectById(projectId);
    if (!project) throw new Error('Project not found');

    const sandbox = await previewStatus(projectId);
    if (sandbox.state === 'ready' && sandbox.url) {
      return { status: 'running', url: previewUrlFor(projectId), port: sandbox.port };
    }
    if (sandbox.state === 'error') {
      return { status: 'error', url: null, port: sandbox.port, message: sandbox.error ?? undefined };
    }
    if (sandbox.state === 'starting' || sandbox.state === 'installing') {
      return { status: 'starting', url: null, port: sandbox.port };
    }
    return { status: 'stopped', url: null, port: null };
  },

  async installDependencies(projectId: string): Promise<{ installed: boolean; output: string }> {
    const project = await getProjectById(projectId);
    if (!project) throw new Error('Project not found');

    const { runCommand } = await import('@/lib/sandbox/vercel');
    const result = await runCommand(projectId, 'npm install --no-audit --no-fund', undefined, 300_000);
    return { installed: result.exitCode === 0, output: result.output };
  },
};
