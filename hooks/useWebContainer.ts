'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  webcontainerManager,
  type BootProgress,
  type WorkspaceBootStatus,
  type WorkspaceLogLine,
} from '@/lib/webcontainer/manager';
import type { ProjectFileInput } from '@/lib/webcontainer/tree';
import { sandboxClient } from '@/lib/sandbox/client';

const API_BASE = process.env.NEXT_PUBLIC_API_BASE || '';

interface WorkspaceFileResponse {
  success: boolean;
  data?: { files: ProjectFileInput[] };
  error?: string;
}

export interface UseWebContainerResult {
  supported: boolean;
  status: WorkspaceBootStatus;
  message: string;
  url: string | null;
  error: string | null;
  logs: WorkspaceLogLine[];
  isBooting: boolean;
  start: (options?: { verify?: boolean }) => Promise<void>;
  /** Boots with a build/type-check gate before the dev server starts. */
  startVerified: () => Promise<void>;
  /** Re-runs the build/type check on the live workspace. */
  verify: () => Promise<void>;
  stop: () => Promise<void>;
  syncFiles: (files: ProjectFileInput[]) => Promise<void>;
  writeFile: (path: string, content: string) => Promise<void>;
  clearLogs: () => void;
}

export function useWebContainer(projectId: string): UseWebContainerResult {
  const [status, setStatus] = useState<WorkspaceBootStatus>('idle');
  const [message, setMessage] = useState('');
  const [url, setUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [logs, setLogs] = useState<WorkspaceLogLine[]>([]);
  const [supported, setSupported] = useState(false);
  const startedFor = useRef<string | null>(null);

  useEffect(() => {
    webcontainerManager.setProjectId(projectId);
    setSupported(webcontainerManager.supported);
    // A reachable sandbox server makes the workspace usable even when the
    // browser cannot run WebContainers (no cross-origin isolation).
    void sandboxClient.available().then((reachable) => {
      if (reachable) setSupported(true);
    });
  }, [projectId]);

  useEffect(() => {
    const offProgress = webcontainerManager.onProgress(({ status: next, message: text }: BootProgress) => {
      setStatus(next);
      setMessage(text ?? '');
    });
    const offUrl = webcontainerManager.onServerReady((nextUrl) => setUrl(nextUrl));
    const offLog = webcontainerManager.onLog((line) => {
      setLogs((previous) => {
        const next = [...previous, line];
        return next.length > 500 ? next.slice(next.length - 500) : next;
      });
    });
    return () => {
      offProgress();
      offUrl();
      offLog();
    };
  }, []);

  const bootWorkspace = useCallback(
    async (options: { verify?: boolean } = {}) => {
    setError(null);
    try {
      if (startedFor.current && startedFor.current !== projectId) {
        await webcontainerManager.stop();
        setLogs([]);
      }
      const response = await fetch(`${API_BASE}/api/projects/${projectId}/workspace-files`, {
        cache: 'no-store',
      });
      if (!response.ok) {
        throw new Error(`Could not load project files (${response.status})`);
      }
      const payload = (await response.json()) as WorkspaceFileResponse;
      const files = payload.data?.files ?? [];
      startedFor.current = projectId;
      const nextUrl = await webcontainerManager.start(files, options);
      setUrl(nextUrl);
    } catch (bootError) {
      const text = bootError instanceof Error ? bootError.message : 'Failed to start the preview';
      setError(text);
      setStatus('error');
      setMessage(text);
      throw bootError;
    }
    },
    [projectId],
  );

  /** Manual start: failures land in `error`, never as an unhandled rejection. */
  const start = useCallback(
    async (options: { verify?: boolean } = {}) => {
      try {
        await bootWorkspace(options);
      } catch {
        // bootWorkspace already published the message.
      }
    },
    [bootWorkspace],
  );

  /** Boots the workspace and refuses to start the dev server if the build fails. */
  const startVerified = useCallback(() => bootWorkspace({ verify: true }), [bootWorkspace]);

  /** Re-runs the build/type check against the workspace that is already live. */
  const verify = useCallback(() => webcontainerManager.verify(), []);

  const stop = useCallback(async () => {
    await webcontainerManager.stop();
    startedFor.current = null;
    setUrl(null);
    setStatus('idle');
    setMessage('');
  }, []);

  const syncFiles = useCallback(async (files: ProjectFileInput[]) => {
    await webcontainerManager.syncFiles(files);
  }, []);

  const writeFile = useCallback(async (path: string, content: string) => {
    await webcontainerManager.writeFile(path, content);
  }, []);

  const clearLogs = useCallback(() => setLogs([]), []);

  return {
    supported,
    status,
    message,
    url,
    error,
    logs,
    isBooting: status === 'booting' || status === 'mounting' || status === 'installing' || status === 'starting',
    start,
    startVerified,
    verify,
    stop,
    syncFiles,
    writeFile,
    clearLogs,
  };
}
