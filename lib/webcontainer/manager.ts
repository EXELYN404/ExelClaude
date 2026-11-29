'use client';

import type { WebContainer, WebContainerProcess } from '@webcontainer/api';
import { buildFileSystemTree, hasPackageJson, normalizeFilePath, type ProjectFileInput } from './tree';

export type WorkspaceBootStatus =
  | 'idle'
  | 'booting'
  | 'mounting'
  | 'installing'
  | 'starting'
  | 'ready'
  | 'error';

export interface WorkspaceLogLine {
  id: number;
  stream: 'stdout' | 'stderr' | 'system';
  text: string;
}

export interface BootProgress {
  status: WorkspaceBootStatus;
  message?: string;
}

type Listener<T> = (value: T) => void;

const DEV_SERVER_TIMEOUT_MS = 180_000;

const STATUS_MESSAGES: Record<WorkspaceBootStatus, string> = {
  idle: 'Idle',
  booting: 'Booting WebContainer…',
  mounting: 'Mounting project files…',
  installing: 'Installing dependencies…',
  starting: 'Starting development server…',
  ready: 'Preview ready',
  error: 'Preview failed',
};

/**
 * Browser-native workspace runtime.
 *
 * Everything runs inside the user's tab (StackBlitz WebContainers), so there is
 * no server-side sandbox to boot, pay for, or time out. One instance per page is
 * a hard WebContainer limit, hence the singleton.
 */
class WebContainerManager {
  private instance: WebContainer | null = null;
  private bootPromise: Promise<WebContainer> | null = null;
  private devProcess: WebContainerProcess | null = null;
  private shellProcess: WebContainerProcess | null = null;
  private shellInput: WritableStreamDefaultWriter<string> | null = null;
  private serverUrl: string | null = null;
  private logSequence = 0;
  private startPromise: Promise<string> | null = null;
  private logListeners = new Set<Listener<WorkspaceLogLine>>();
  private progressListeners = new Set<Listener<BootProgress>>();
  private urlListeners = new Set<Listener<string>>();

  get supported(): boolean {
    if (typeof window === 'undefined') return false;
    return window.crossOriginIsolated && typeof SharedArrayBuffer !== 'undefined';
  }

  get url(): string | null {
    return this.serverUrl;
  }

  get isRunning(): boolean {
    return this.instance !== null && this.serverUrl !== null;
  }

  onLog(listener: Listener<WorkspaceLogLine>): () => void {
    this.logListeners.add(listener);
    return () => this.logListeners.delete(listener);
  }

  onProgress(listener: Listener<BootProgress>): () => void {
    this.progressListeners.add(listener);
    return () => this.progressListeners.delete(listener);
  }

  onServerReady(listener: Listener<string>): () => void {
    this.urlListeners.add(listener);
    if (this.serverUrl) listener(this.serverUrl);
    return () => this.urlListeners.delete(listener);
  }

  private log(text: string, stream: WorkspaceLogLine['stream'] = 'stdout') {
    const line: WorkspaceLogLine = { id: (this.logSequence += 1), stream, text };
    for (const listener of this.logListeners) listener(line);
  }

  private progress(status: WorkspaceBootStatus, message?: string) {
    const payload: BootProgress = { status, message: message ?? STATUS_MESSAGES[status] };
    for (const listener of this.progressListeners) listener(payload);
  }

  private async ensureInstance(): Promise<WebContainer> {
    if (this.instance) return this.instance;
    if (this.bootPromise) return this.bootPromise;

    this.bootPromise = (async () => {
      const { WebContainer } = await import('@webcontainer/api');
      const instance = await WebContainer.boot({ coep: 'credentialless' });
      this.instance = instance;
      instance.on('error', (error) => {
        this.log(`Runtime error: ${error.message}`, 'stderr');
        this.progress('error', error.message);
      });
      return instance;
    })();

    try {
      return await this.bootPromise;
    } catch (error) {
      this.bootPromise = null;
      throw error;
    }
  }

  /** Streams a process' combined output into the log listeners. */
  private pipeOutput(process: WebContainerProcess, terminal: boolean) {
    process.output
      .pipeTo(
        new WritableStream({
          write: (chunk) => {
            const text =
              typeof chunk === 'string' ? chunk : new TextDecoder().decode(chunk as Uint8Array);
            this.log(text.replace(/\r/g, ''));
          },
        }),
      )
      .catch(() => {
        // The stream closes when the process exits; nothing to do.
      });
    if (terminal) return;
  }

  async start(files: ProjectFileInput[]): Promise<string> {
    if (this.serverUrl && this.devProcess) return this.serverUrl;
    if (this.startPromise) return this.startPromise;
    this.startPromise = this.runStart(files).finally(() => {
      this.startPromise = null;
    });
    return this.startPromise;
  }

  private async runStart(files: ProjectFileInput[]): Promise<string> {
    if (!this.supported) {
      throw new Error(
        'This browser cannot run WebContainers. Enable cross-origin isolation (SharedArrayBuffer) or use a Chromium-based browser.',
      );
    }
    if (!hasPackageJson(files)) {
      throw new Error('This project has no package.json yet. Ask the agent to generate the app first.');
    }

    this.progress('booting');
    const instance = await this.ensureInstance();

    this.progress('mounting');
    await instance.mount(buildFileSystemTree(files));
    this.log(`Mounted ${files.length} files into the browser workspace`, 'system');

    this.progress('installing');
    const install = await instance.spawn('npm', ['install', '--no-audit', '--no-fund']);
    this.pipeOutput(install, false);
    const installExit = await install.exit;
    if (installExit !== 0) {
      throw new Error(`npm install failed with exit code ${installExit}`);
    }

    this.progress('starting');
    const url = await this.startDevServer(instance);
    this.serverUrl = url;
    for (const listener of this.urlListeners) listener(url);
    this.progress('ready');
    return url;
  }

  private startDevServer(instance: WebContainer): Promise<string> {
    return new Promise<string>((resolve, reject) => {
      let settled = false;
      const timer = setTimeout(() => {
        if (settled) return;
        settled = true;
        unsubscribe();
        reject(new Error('The development server did not report a port in time.'));
      }, DEV_SERVER_TIMEOUT_MS);

      const unsubscribe = instance.on('server-ready', (_port, url) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        unsubscribe();
        resolve(url);
      });

      instance
        .spawn('npm', ['run', 'dev'])
        .then((process) => {
          this.devProcess = process;
          this.pipeOutput(process, false);
          void process.exit.then((code) => {
            if (code !== 0 && !settled) {
              settled = true;
              clearTimeout(timer);
              unsubscribe();
              reject(new Error(`npm run dev exited with code ${code}`));
            }
            this.devProcess = null;
          });
        })
        .catch((error: unknown) => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          unsubscribe();
          reject(error instanceof Error ? error : new Error('Failed to start the dev server'));
        });
    });
  }

  /** Writes agent-produced files into the live container without remounting. */
  async syncFiles(files: ProjectFileInput[]): Promise<void> {
    if (!this.instance) return;
    for (const file of files) {
      const path = normalizeFilePath(file.path);
      if (!path) continue;
      try {
        await this.instance.fs.writeFile(path, file.content);
      } catch {
        // Directory may be missing; mount() on the next boot recreates it.
      }
    }
  }

  async writeFile(path: string, content: string): Promise<void> {
    if (!this.instance) return;
    await this.instance.fs.writeFile(normalizeFilePath(path), content);
  }

  async attachShell(
    cols: number,
    rows: number,
    onOutput: (data: string) => void,
  ): Promise<void> {
    const instance = await this.ensureInstance();
    if (this.shellProcess) return;

    const shell = await instance.spawn('jsh', { terminal: { cols, rows } });
    this.shellProcess = shell;
    this.shellInput = shell.input.getWriter();

    shell.output
      .pipeTo(new WritableStream({ write: (data) => onOutput(String(data)) }))
      .catch(() => undefined);

    void shell.exit.then(() => {
      this.shellProcess = null;
      this.shellInput = null;
      onOutput('\r\n[shell exited]\r\n');
    });
  }

  writeToShell(data: string): void {
    void this.shellInput?.write(data).catch(() => undefined);
  }

  resizeShell(cols: number, rows: number): void {
    this.shellProcess?.resize({ cols, rows });
  }

  async runCommand(command: string): Promise<number> {
    const instance = await this.ensureInstance();
    const [bin, ...args] = command.split(/\s+/);
    const process = await instance.spawn(bin, args);
    this.pipeOutput(process, false);
    return process.exit;
  }

  async stop(): Promise<void> {
    this.devProcess?.kill();
    this.devProcess = null;
    this.shellProcess?.kill();
    this.shellProcess = null;
    this.shellInput = null;
    this.serverUrl = null;

    if (this.instance) {
      this.instance.teardown();
      this.instance = null;
      this.bootPromise = null;
    }
    this.progress('idle');
  }
}

export const webcontainerManager = new WebContainerManager();
