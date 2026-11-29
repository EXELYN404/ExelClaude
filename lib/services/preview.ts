/**
 * Preview status facade.
 *
 * The dev server now runs inside the user's browser (StackBlitz WebContainers),
 * so nothing here boots a sandbox or allocates a server. These endpoints exist
 * for the project list and older clients: they report where preview lives and
 * clean up any URL persisted by the previous E2B-based implementation.
 */

import { getProjectById, updateProject } from './project';

export interface PreviewStatus {
  status: 'stopped' | 'starting' | 'running' | 'unavailable' | 'error';
  url: string | null;
  port: number | null;
  message?: string;
}

const BROWSER_PREVIEW_MESSAGE =
  'Preview runs in your browser via WebContainers. Open the workspace preview to boot it — no server sandbox is required.';

export const previewManager = {
  async start(projectId: string): Promise<PreviewStatus> {
    const project = await getProjectById(projectId);
    if (!project) throw new Error('Project not found');

    return {
      status: 'unavailable',
      url: null,
      port: null,
      message: BROWSER_PREVIEW_MESSAGE,
    };
  },

  async stop(projectId: string): Promise<PreviewStatus> {
    const project = await getProjectById(projectId);
    if (!project) throw new Error('Project not found');

    if (project.previewUrl || project.previewPort) {
      await updateProject(projectId, { previewUrl: null, previewPort: null });
    }

    return { status: 'stopped', url: null, port: null };
  },

  async getStatus(projectId: string): Promise<PreviewStatus> {
    const project = await getProjectById(projectId);
    if (!project) throw new Error('Project not found');

    return {
      status: 'unavailable',
      url: null,
      port: null,
      message: BROWSER_PREVIEW_MESSAGE,
    };
  },

  async installDependencies(projectId: string): Promise<{ installed: boolean; output: string }> {
    const project = await getProjectById(projectId);
    if (!project) throw new Error('Project not found');

    return { installed: false, output: BROWSER_PREVIEW_MESSAGE };
  },
};
