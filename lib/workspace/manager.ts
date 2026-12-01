'use client';

import { previewUrlFor, sandboxClient, type SandboxMode } from '@/lib/sandbox/client';
import { pickVerificationCommand, summarizeBuildFailure } from '@/lib/workspace/verify';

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

export interface ProjectFileInput {
  path: string;
  content: string;
}

/** Raised when the generated project fails its build/type check. */
export class WorkspaceVerificationError extends Error {
  readonly output: string;
  readonly command: string;

  constructor(output: string, command: string) {
    super(`Build failed: ${command}`);
    this.name = 'WorkspaceVerificationError';
    this.output = output;
    this.command = command;
  }
}

type Listener<T> = (value: T) => void;

const STATUS_MESSAGES: Record<WorkspaceBootStatus, string> = {
  idle: 'Idle',
  booting: 'Starting Vercel Sandbox…',
  mounting: 'Syncing project files…',
  installing: 'Installing dependencies…',
  starting: 'Starting the dev server…',
  ready: 'Preview ready',
  error: 'Preview failed',
};

const VERIFY_TIMEOUT_MS = 300_000;

/**
 * Workspace runtime for the user's project.
 *
 * All execution happens inside a Vercel Sandbox microVM; this class is the thin
 * browser façade that keeps the terminal, the preview iframe and the agent in
 * sync with that VM.
 */
class WorkspaceManager {
  private serverUrl: string | null = null;
  private logSequence = 0;
  private startPromise: Promise<string> | null = null;
  private logListeners = new Set<Listener<WorkspaceLogLine>>();
  private progressListeners = new Set<Listener<BootProgress>>();
  private urlListeners = new Set<Listener<string>>();
  private projectId: string | null = null;
  private mode: SandboxMode = null;
  private shellBuffer = '';
  private shellOutput: ((data: string) => void) | null = null;
  private shellBusy = false;

  get supported(): boolean {
    return typeof window !== 'undefined';
  }

  get url(): string | null {
    return this.serverUrl;
  }

  get runtimeMode(): SandboxMode {
    return this.mode;
  }

  setProjectId(projectId: string): void {
    this.projectId = projectId;
  }

  get isRunning(): boolean {
    return this.mode === 'server' && this.serverUrl !== null;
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

  async start(files: ProjectFileInput[], options: { verify?: boolean } = {}): Promise<string> {
    if (this.serverUrl) return this.serverUrl;
    if (this.startPromise) return this.startPromise;
    this.startPromise = this.runStart(files, options).finally(() => {
      this.startPromise = null;
    });
    return this.startPromise;
  }

  private async runStart(files: ProjectFileInput[], options: { verify?: boolean } = {}): Promise<string> {
    if (!this.projectId) throw new Error('A project is required to start the workspace.');

    this.progress('booting', 'Menyiapkan Vercel Sandbox…');
    if (!(await sandboxClient.available(true))) {
      throw new Error(
        'Vercel Sandbox belum dikonfigurasi. Set VERCEL_OIDC_TOKEN atau VERCEL_TOKEN + VERCEL_TEAM_ID + VERCEL_PROJECT_ID.',
      );
    }

    try {
      this.progress('mounting', `Menyalin ${files.length} file ke sandbox…`);
      await sandboxClient.syncFiles(this.projectId, files, (done, total) => {
        if (done % 20 === 0 || done === total) {
          this.progress('mounting', `Menyalin file ${done}/${total}…`);
        }
      });

      this.progress('installing', 'Menyiapkan dependensi…');
      if (options.verify) await this.verify();

      this.progress('starting', 'Menjalankan dev server di sandbox…');
      const url = await sandboxClient.waitForPreview(this.projectId);

      this.mode = 'server';
      this.serverUrl = url;
      this.log('Workspace berjalan di Vercel Sandbox (microVM).', 'system');
      for (const listener of this.urlListeners) listener(url);
      this.progress('ready');
      return url;
    } catch (error) {
      const message = error instanceof Error ? error.message : 'sandbox unavailable';
      this.log(`Sandbox gagal: ${message}`, 'stderr');
      this.mode = null;
      this.serverUrl = null;
      this.progress('error', message);
      sandboxClient.resetHealth();
      throw error;
    }
  }

  /** Runs the project's build/type check inside the sandbox. */
  async verify(): Promise<void> {
    if (!this.projectId) throw new Error('A project is required to verify the build.');
    const pkg = await sandboxClient.readFile(this.projectId, 'package.json').then((r) => r.content).catch(() => null);
    const hasTsConfig = await sandboxClient
      .readFile(this.projectId, 'tsconfig.json')
      .then(() => true)
      .catch(() => false);
    const plan = pickVerificationCommand(pkg, hasTsConfig);
    if (!plan) {
      this.log('Tidak ada build/tsconfig — verifikasi dilewati.', 'system');
      return;
    }

    this.progress('starting', `Memverifikasi ${plan.label}…`);
    this.emitShell(`\x1b[38;5;245m$ ${plan.command}\x1b[0m\r\n`);
    const result = await sandboxClient.runCommand(this.projectId, plan.command, undefined, VERIFY_TIMEOUT_MS);
    this.emitShell(result.output);
    if (result.exitCode !== 0) {
      throw new WorkspaceVerificationError(summarizeBuildFailure(result.output), plan.command);
    }
    this.log(`Verifikasi ${plan.label} lolos.`, 'system');
  }

  /** Writes agent-produced files into the live sandbox without restarting it. */
  async syncFiles(files: ProjectFileInput[]): Promise<void> {
    if (!this.projectId || files.length === 0) return;
    try {
      await sandboxClient.syncFiles(this.projectId, files);
    } catch (error) {
      this.log(
        `Gagal menyinkronkan file ke sandbox: ${error instanceof Error ? error.message : 'unknown error'}`,
        'stderr',
      );
    }
  }

  async writeFile(path: string, content: string): Promise<void> {
    if (!this.projectId) return;
    await sandboxClient.writeFile(this.projectId, path, content);
  }

  async attachShell(
    _cols: number,
    _rows: number,
    onOutput: (data: string) => void,
  ): Promise<void> {
    // The panel unmounts the terminal whenever the user switches tabs, so the
    // sink always follows the newest terminal instead of the first one.
    this.shellOutput = onOutput;
    this.shellBuffer = '';
    onOutput('\x1b[38;5;245mEXELYN AI terminal — Vercel Sandbox (microVM)\x1b[0m\r\n$ ');
  }

  /** Writes agent output into the visible terminal, when one is attached. */
  private emitShell(text: string): void {
    if (!text) return;
    try {
      this.shellOutput?.(text);
    } catch {
      // The terminal was disposed between frames; the next mount re-attaches.
    }
  }

  writeToTerminal(text: string): void {
    this.emitShell(text);
  }

  detachShell(sink?: (data: string) => void): void {
    if (sink && this.shellOutput !== sink) return;
    this.shellOutput = null;
  }

  writeToShell(data: string): void {
    this.handleShellInput(data);
  }

  resizeShell(_cols: number, _rows: number): void {
    // The sandbox shell is command-based; the PTY size has no meaning here.
  }

  /** Line-buffered shell on top of the streaming exec endpoint. */
  private handleShellInput(data: string): void {
    const out = this.shellOutput;
    if (!out) return;
    if (this.shellBusy) return;
    for (const char of data) {
      if (char === '\r' || char === '\n') {
        out('\r\n');
        const command = this.shellBuffer.trim();
        this.shellBuffer = '';
        if (!command) {
          out('$ ');
          continue;
        }
        void this.execInShell(command);
      } else if (char === '\x7f') {
        if (this.shellBuffer.length > 0) {
          this.shellBuffer = this.shellBuffer.slice(0, -1);
          out('\b \b');
        }
      } else if (char === '\x03') {
        this.shellBuffer = '';
        out('^C\r\n$ ');
      } else if (char >= ' ') {
        this.shellBuffer += char;
        out(char);
      }
    }
  }

  private async execInShell(command: string): Promise<void> {
    const out = this.shellOutput;
    if (!out || !this.projectId) return;
    this.shellBusy = true;
    try {
      await sandboxClient.runCommandStream(this.projectId, command, (chunk) => {
        out(chunk.replace(/\r?\n/g, '\r\n'));
      });
    } catch (error) {
      out(`\x1b[31m${error instanceof Error ? error.message : 'command failed'}\x1b[0m\r\n`);
    } finally {
      this.shellBusy = false;
      out('$ ');
    }
  }

  /** True once a sandbox is known to exist, even while the server boots. */
  hasInstance(): boolean {
    return this.mode === 'server' && this.serverUrl !== null;
  }

  async runCommand(command: string): Promise<number> {
    const result = await this.runCommandCapture(command);
    return result.exitCode;
  }

  /** Runs a command in the VM and returns its combined output. */
  async runCommandCapture(
    command: string,
    timeoutMs = 120_000,
  ): Promise<{ output: string; exitCode: number }> {
    if (!this.projectId) throw new Error('A project is required to run a command.');
    this.emitShell(`\x1b[38;5;245m$ \x1b[0m\x1b[1m${command}\x1b[0m\r\n`);
    const result = await sandboxClient.runCommand(this.projectId, command, undefined, timeoutMs);
    this.emitShell(result.output);
    if (result.exitCode !== 0) this.emitShell(`\x1b[31m[exit ${result.exitCode}]\x1b[0m\r\n`);
    return result;
  }

  async stop(): Promise<void> {
    if (this.projectId) {
      await sandboxClient.stopPreview(this.projectId);
    }
    this.mode = null;
    this.serverUrl = null;
    this.shellOutput = null;
    this.shellBuffer = '';
    this.shellBusy = false;
    this.progress('idle');
  }

  /** Tears the VM down completely (used when the project is deleted). */
  async destroy(): Promise<void> {
    if (this.projectId) await sandboxClient.destroy(this.projectId);
    await this.stop();
  }
}

export const workspaceManager = new WorkspaceManager();
export const previewUrl = (projectId: string) => previewUrlFor(projectId);
