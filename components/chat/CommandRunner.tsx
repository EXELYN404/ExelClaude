'use client';

import { useCallback, useEffect, useRef } from 'react';
import { webcontainerManager } from '@/lib/webcontainer/manager';

interface PendingCommand {
  id: string;
  command: string;
  expiresAt: string;
  createdAt: string;
}

/**
 * Executes the agent's shell commands inside the user's WebContainer and posts
 * the output back. Runs on the client because the container lives in the tab;
 * nothing user-authored ever executes on the server.
 */
interface CommandRunnerProps {
  projectId: string;
  active: boolean;
  /** Boots the WebContainer; a command needs a live container to run in. */
  onEnsureWorkspace?: () => Promise<unknown>;
}

export default function CommandRunner({ projectId, active, onEnsureWorkspace }: CommandRunnerProps) {
  const inFlight = useRef<Set<string>>(new Set());

  const execute = useCallback(
    async (item: PendingCommand) => {
      if (inFlight.current.has(item.id)) return;
      inFlight.current.add(item.id);
      let output = '';
      let exitCode = 1;
      try {
        if (!webcontainerManager.hasInstance() && onEnsureWorkspace) {
          await onEnsureWorkspace();
        }
        const result = await webcontainerManager.runCommandCapture(item.command);
        output = result.output;
        exitCode = result.exitCode;
      } catch (error) {
        output = error instanceof Error ? error.message : 'Command failed to run';
      } finally {
        inFlight.current.delete(item.id);
      }

      try {
        await fetch(`/api/chat/${projectId}/commands/${item.id}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ output, exitCode }),
        });
      } catch {
        // the turn times out and reports it to the agent
      }
    },
    [projectId, onEnsureWorkspace],
  );

  useEffect(() => {
    let cancelled = false;

    const tick = async () => {
      try {
        const response = await fetch(`/api/chat/${projectId}/commands`, { cache: 'no-store' });
        if (!response.ok || cancelled) return;
        const payload = await response.json();
        const items: PendingCommand[] = Array.isArray(payload?.data?.commands) ? payload.data.commands : [];
        for (const item of items) void execute(item);
      } catch {
        // transient network failure; next tick retries
      }
    };

    if (!active) return;
    void tick();
    const timer = setInterval(tick, 2000);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [active, execute, projectId]);

  return null;
}
