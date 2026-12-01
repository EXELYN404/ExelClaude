'use client';

import { useEffect, useRef } from 'react';
import type { Terminal as XTerm } from '@xterm/xterm';
import type { FitAddon as XFitAddon } from '@xterm/addon-fit';
import '@xterm/xterm/css/xterm.css';
import { webcontainerManager } from '@/lib/webcontainer/manager';

interface WorkspaceTerminalProps {
  /** Shell is only useful once the container exists. */
  active: boolean;
  className?: string;
}

const THEME = {
  background: '#070709',
  foreground: '#E4E4E7',
  cursor: '#A1A1AA',
  cursorAccent: '#070709',
  selectionBackground: 'rgba(255,255,255,0.16)',
  black: '#18181B',
  red: '#F87171',
  green: '#4ADE80',
  yellow: '#FBBF24',
  blue: '#60A5FA',
  magenta: '#C084FC',
  cyan: '#22D3EE',
  white: '#E4E4E7',
  brightBlack: '#71717A',
  brightRed: '#FCA5A5',
  brightGreen: '#86EFAC',
  brightYellow: '#FDE68A',
  brightBlue: '#93C5FD',
  brightMagenta: '#D8B4FE',
  brightCyan: '#67E8F9',
  brightWhite: '#FFFFFF',
};

export function WorkspaceTerminal({ active, className }: WorkspaceTerminalProps) {
  const hostRef = useRef<HTMLDivElement>(null);
  const termRef = useRef<XTerm | null>(null);
  const attachedRef = useRef(false);

  useEffect(() => {
    if (!active || !hostRef.current || termRef.current) return;

    let disposed = false;
    let observer: ResizeObserver | null = null;
    let write: ((data: string) => void) | null = null;

    void (async () => {
      const [{ Terminal }, { FitAddon }] = await Promise.all([
        import('@xterm/xterm'),
        import('@xterm/addon-fit'),
      ]);
      if (disposed || !hostRef.current) return;

      const term = new Terminal({
        convertEol: true,
        cursorBlink: true,
        fontFamily:
          'ui-monospace, SFMono-Regular, "SF Mono", Menlo, Consolas, "Liberation Mono", monospace',
        fontSize: 12,
        lineHeight: 1.4,
        scrollback: 5_000,
        theme: THEME,
      });
      const fit = new FitAddon();
      term.loadAddon(fit);
      term.open(hostRef.current);
      fit.fit();

      termRef.current = term;

      // Follow new output only while the user is already at the bottom, so a
      // manual scroll up (reading earlier output) is not yanked away.
      write = (data: string) => {
        const buffer = term.buffer.active;
        const atBottom = buffer.baseY - buffer.viewportY <= 2;
        term.write(data, () => {
          if (atBottom && !disposed) term.scrollToBottom();
        });
      };

      // The server shell prints its own banner in attachShell.
      if (webcontainerManager.runtimeMode !== 'server') {
        term.write('\x1b[38;5;245mEXELYN AI terminal — running inside your browser\x1b[0m\r\n');
        if (!webcontainerManager.hasInstance()) {
          term.write('\x1b[38;5;245mStarting the workspace — the first boot takes a few seconds…\x1b[0m\r\n');
        }
      }

      term.onData((data) => webcontainerManager.writeToShell(data));

      try {
        await webcontainerManager.attachShell(term.cols, term.rows, (data) => {
          if (!disposed) write?.(data);
        });
        attachedRef.current = true;
      } catch (error) {
        term.write(
          `\x1b[31m${error instanceof Error ? error.message : 'Shell unavailable'}\x1b[0m\r\n`,
        );
      }

      observer = new ResizeObserver(() => {
        if (disposed) return;
        try {
          fit.fit();
          webcontainerManager.resizeShell(term.cols, term.rows);
        } catch {
          // Container hidden (0x0); the next resize recovers.
        }
      });
      observer.observe(hostRef.current);
    })();

    return () => {
      disposed = true;
      observer?.disconnect();
      webcontainerManager.detachShell(write ?? undefined);
      termRef.current?.dispose();
      termRef.current = null;
      attachedRef.current = false;
    };
  }, [active]);

  return (
    <div
      className={`relative h-full w-full overflow-hidden bg-[#070709] ${className ?? ''}`}
      onMouseDown={() => termRef.current?.focus()}
    >
      <div ref={hostRef} className="h-full w-full px-3 py-2" />
    </div>
  );
}
