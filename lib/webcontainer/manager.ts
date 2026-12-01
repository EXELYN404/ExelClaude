'use client';

import type { WebContainer, WebContainerProcess } from '@webcontainer/api';
import { previewUrlFor, sandboxClient, type SandboxMode } from '@/lib/sandbox/client';
import { needsShell, splitCommand } from './shell-command';
import { pickVerificationCommand, summarizeBuildFailure } from '@/lib/workspace/verify';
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
  private projectId: string | null = null;
  private mode: SandboxMode = null;
  private shellBuffer = '';
  private shellOutput: ((data: string) => void) | null = null;

  get supported(): boolean {
    if (typeof window === 'undefined') return false;
    return window.crossOriginIsolated && typeof SharedArrayBuffer !== 'undefined';
  }

  get url(): string | null {
    return this.serverUrl;
  }

  /** 'server' = Hugging Face sandbox, 'browser' = WebContainer fallback. */
  get runtimeMode(): SandboxMode {
    return this.mode;
  }

  setProjectId(projectId: string): void {
    this.projectId = projectId;
  }

  get isRunning(): boolean {
    return (this.instance !== null || this.mode === 'server') && this.serverUrl !== null;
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

  async start(files: ProjectFileInput[], options: { verify?: boolean } = {}): Promise<string> {
    if (this.serverUrl && this.devProcess) return this.serverUrl;
    if (this.startPromise) return this.startPromise;
    this.startPromise = this.runStart(files, options).finally(() => {
      this.startPromise = null;
    });
    return this.startPromise;
  }

  private async runStart(files: ProjectFileInput[], options: { verify?: boolean } = {}): Promise<string> {
    const serverUrl = await this.startServerSandbox(files, options);
    if (serverUrl) return serverUrl;
    return this.runBrowserStart(files, options);
  }

  /**
   * Boots the workspace on the Hugging Face sandbox (16 GB RAM). Returns null
   * whenever the server is cold, unreachable or fails, so the caller can fall
   * back to the in-browser runtime without the user noticing.
   */
  private async startServerSandbox(
    files: ProjectFileInput[],
    options: { verify?: boolean } = {},
  ): Promise<string | null> {
    if (!this.projectId) return null;

    this.progress('booting', 'Menghubungkan ke sandbox server (16 GB RAM)…');
    if (!(await sandboxClient.available())) {
      this.log('Sandbox server tidak merespons — memakai WebContainer di browser.', 'system');
      return null;
    }

    try {
      this.progress('mounting', `Menyalin ${files.length} file ke workspace server…`);
      await sandboxClient.syncFiles(this.projectId, files, (done, total) => {
        if (done % 10 === 0 || done === total) {
          this.progress('mounting', `Menyalin file ${done}/${total}…`);
        }
      });

      this.progress('installing', 'Menyiapkan dependensi & dev server di server…');
      if (options.verify) await this.verifyServerBuild(files);
      const url = await sandboxClient.waitForPreview(this.projectId, 240_000);

      this.mode = 'server';
      this.serverUrl = url;
      this.log('Workspace berjalan di sandbox server 16 GB RAM; browser tetap ringan.', 'system');
      for (const listener of this.urlListeners) listener(url);
      this.progress('ready');
      return url;
    } catch (error) {
      const message = error instanceof Error ? error.message : 'sandbox server unavailable';
      this.log(`Sandbox server gagal (${message}). Beralih ke WebContainer.`, 'stderr');
      sandboxClient.resetHealth();
      void sandboxClient.stopPreview(this.projectId).catch(() => undefined);
      return null;
    }
  }

  private async runBrowserStart(
    files: ProjectFileInput[],
    options: { verify?: boolean } = {},
  ): Promise<string> {
    this.mode = 'browser';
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

    if (options.verify) await this.verifyBrowserBuild();

    this.progress('starting');
    const url = await this.startDevServer(instance);
    this.serverUrl = url;
    for (const listener of this.urlListeners) listener(url);
    this.progress('ready');
    return url;
  }

  /** Runs the project's build/type check against the live browser workspace. */
  async verify(): Promise<void> {
    if (this.mode === 'server' && this.projectId) {
      const pkg = await sandboxClient.readFile(this.projectId, 'package.json').then((r) => r.content).catch(() => null);
      const hasTsConfig = await sandboxClient
        .readFile(this.projectId, 'tsconfig.json')
        .then(() => true)
        .catch(() => false);
      await this.runServerVerification(pkg, hasTsConfig);
      return;
    }
    if (!this.instance) {
      throw new Error('Preview is not running. Start it before verifying the build.');
    }
    await this.verifyBrowserBuild();
  }

  private async verifyBrowserBuild(): Promise<void> {
    if (!this.instance) return;
    const read = async (path: string) => {
      try {
        return await this.instance!.fs.readFile(path, 'utf-8');
      } catch {
        return null;
      }
    };
    const pkg = await read('package.json');
    const hasTsConfig = (await read('tsconfig.json')) !== null;
    const plan = pickVerificationCommand(pkg, hasTsConfig);
    if (!plan) {
      this.log('Tidak ada build/tsconfig — verifikasi dilewati.', 'system');
      return;
    }

    this.progress('starting', `Memverifikasi ${plan.label}…`);
    const result = await this.runCommandCapture(plan.command, 300_000);
    if (result.exitCode !== 0) {
      throw new WorkspaceVerificationError(summarizeBuildFailure(result.output), plan.command);
    }
    this.log(`Verifikasi ${plan.label} lolos.`, 'system');
  }

  private async verifyServerBuild(files: ProjectFileInput[]): Promise<void> {
    if (!this.projectId) return;
    const pkg = files.find((file) => normalizeFilePath(file.path) === 'package.json')?.content ?? null;
    const hasTsConfig = files.some((file) => normalizeFilePath(file.path) === 'tsconfig.json');
    await this.runServerVerification(pkg, hasTsConfig);
  }

  private async runServerVerification(pkg: string | null, hasTsConfig: boolean): Promise<void> {
    if (!this.projectId) return;
    const plan = pickVerificationCommand(pkg, hasTsConfig);
    if (!plan) {
      this.log('Tidak ada build/tsconfig — verifikasi dilewati.', 'system');
      return;
    }

    this.progress('starting', `Memverifikasi ${plan.label}…`);
    this.emitShell(`\x1b[38;5;245m$ ${plan.command}\x1b[0m\r\n`);
    const result = await sandboxClient.runCommand(this.projectId, plan.command, undefined, 300_000);
    this.emitShell(result.output);
    if (result.exitCode !== 0) {
      throw new WorkspaceVerificationError(summarizeBuildFailure(result.output), plan.command);
    }
    this.log(`Verifikasi ${plan.label} lolos.`, 'system');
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

  /** Writes agent-produced files into the live workspace without remounting. */
  async syncFiles(files: ProjectFileInput[]): Promise<void> {
    if (this.mode === 'server' && this.projectId) {
      try {
        await sandboxClient.syncFiles(this.projectId, files);
      } catch (error) {
        this.log(
          `Gagal menyinkronkan file ke server: ${error instanceof Error ? error.message : 'unknown error'}`,
          'stderr',
        );
      }
      return;
    }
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
    if (this.mode === 'server' && this.projectId) {
      await sandboxClient.writeFile(this.projectId, normalizeFilePath(path), content);
      return;
    }
    if (!this.instance) return;
    await this.instance.fs.writeFile(normalizeFilePath(path), content);
  }

  async attachShell(
    cols: number,
    rows: number,
    onOutput: (data: string) => void,
  ): Promise<void> {
    // The panel unmounts the terminal whenever the user switches tabs, so the
    // sink has to follow the newest terminal instead of the first one.
    this.shellOutput = onOutput;

    if (this.mode === 'server' && this.projectId) {
      this.shellBuffer = '';
      onOutput('\x1b[38;5;245mEXELYN AI terminal — server sandbox (16 GB RAM)\x1b[0m\r\n$ ');
      return;
    }
    const instance = await this.ensureInstance();
    if (this.shellProcess) {
      try {
        this.shellProcess.resize({ cols, rows });
      } catch {
        // Process already exited; shellProcess is cleared by its exit handler.
      }
      return;
    }

    const shell = await instance.spawn('jsh', { terminal: { cols, rows } });
    this.shellProcess = shell;
    this.shellInput = shell.input.getWriter();

    shell.output
      .pipeTo(
        new WritableStream({
          // A terminal that unmounted mid-write must not abort the pipe, or the
          // shell goes silent for the rest of the session.
          write: (data) => this.emitShell(String(data)),
        }),
      )
      .catch(() => undefined);

    void shell.exit.then(() => {
      this.shellProcess = null;
      this.shellInput = null;
      this.emitShell('\r\n[shell exited]\r\n');
    });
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

  /** Public hook for the workspace UI: show agent activity in the shell. */
  writeToTerminal(text: string): void {
    this.emitShell(text);
  }

  /** Stops routing shell output to a terminal that is going away. */
  detachShell(sink?: (data: string) => void): void {
    if (sink && this.shellOutput !== sink) return;
    this.shellOutput = null;
  }

  writeToShell(data: string): void {
    if (this.mode === 'server') {
      this.handleServerShellInput(data);
      return;
    }
    void this.shellInput?.write(data).catch(() => undefined);
  }

  /** Line-buffered shell emulation on top of the sandbox exec endpoint. */
  private handleServerShellInput(data: string): void {
    const out = this.shellOutput;
    if (!out) return;
    for (const char of data) {
      if (char === '\r' || char === '\n') {
        out('\r\n');
        const command = this.shellBuffer.trim();
        this.shellBuffer = '';
        if (!command) {
          out('$ ');
          continue;
        }
        void this.execInServerShell(command);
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

  private async execInServerShell(command: string): Promise<void> {
    const out = this.shellOutput;
    if (!out || !this.projectId) return;
    try {
      const result = await sandboxClient.runCommand(this.projectId, command);
      if (result.output) out(result.output.replace(/\r?\n/g, '\r\n'));
      if (result.exitCode !== 0) out(`\x1b[31m[exit ${result.exitCode}]\x1b[0m\r\n`);
    } catch (error) {
      out(`\x1b[31m${error instanceof Error ? error.message : 'command failed'}\x1b[0m\r\n`);
    }
    out('$ ');
  }

  resizeShell(cols: number, rows: number): void {
    this.shellProcess?.resize({ cols, rows });
  }

  /** True once a runtime exists, even if the dev server is still booting. */
  hasInstance(): boolean {
    return this.instance !== null || (this.mode === 'server' && this.serverUrl !== null);
  }

  async runCommand(command: string): Promise<number> {
    const result = await this.runCommandCapture(command);
    return result.exitCode;
  }

  /**
   * Runs a command and returns its combined output so the agent can read it.
   * A command needs a booted container: starting one costs ~1GB, so callers
   * must ask the user to open the preview first instead of booting silently.
   */
  async runCommandCapture(
    command: string,
    timeoutMs = 60_000,
  ): Promise<{ output: string; exitCode: number }> {
    if (this.mode === 'server' && this.projectId) {
      this.emitShell(`\x1b[38;5;245m$ \x1b[0m\x1b[1m${command}\x1b[0m\r\n`);
      try {
        const result = await sandboxClient.runCommand(this.projectId, command, undefined, timeoutMs);
        this.emitShell(result.output);
        if (result.exitCode !== 0) this.emitShell(`\x1b[31m[exit ${result.exitCode}]\x1b[0m\r\n`);
        return result;
      } catch (error) {
        // A sleeping/unreachable Space must not look like a command failure:
        // drop the cached health so the next start falls back to the browser.
        sandboxClient.resetHealth();
        this.mode = null;
        this.serverUrl = null;
        const detail = error instanceof Error ? error.message : 'sandbox unavailable';
        this.log(`Sandbox server tidak merespons (${detail}).`, 'stderr');
        throw new Error(
          `Sandbox server sedang tidak tersedia (${detail}). Buka ulang preview untuk memakai runtime browser, lalu ulangi perintahnya.`,
        );
      }
    }
    if (!this.instance) {
      throw new Error('Preview is not running. Ask the user to start the preview, then retry.');
    }

    const [bin, ...args] = splitCommand(command);
    if (!bin) throw new Error('A command is required');

    this.emitShell(`\x1b[38;5;245m$ \x1b[0m\x1b[1m${command}\x1b[0m\r\n`);
    const useShell = needsShell(command);
    let process: WebContainerProcess;
    try {
      process = useShell
        ? await this.instance.spawn('jsh', ['-c', command])
        : await this.instance.spawn(bin, args);
    } catch (error) {
      if (!useShell) throw error;
      process = await this.instance.spawn(bin, args);
    }
    let output = '';
    const reader = process.output.getReader();
    const decoder = new TextDecoder();

    const drain = (async () => {
      try {
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          const chunk = typeof value === 'string' ? value : decoder.decode(value as Uint8Array, { stream: true });
          this.emitShell(chunk);
          output += chunk;
          if (output.length > 20_000) output = output.slice(0, 20_000);
        }
      } catch {
        // stream closes when the process exits
      }
    })();

    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<'timeout'>((resolve) => {
      timer = setTimeout(() => resolve('timeout'), timeoutMs);
    });

    const exitCode = await Promise.race([process.exit, timeout]);
    if (timer) clearTimeout(timer);

    if (exitCode === 'timeout') {
      try {
        process.kill();
      } catch {
        // already gone
      }
      await Promise.race([drain, new Promise((resolve) => setTimeout(resolve, 500))]);
      return { output: `${output}\n[timed out after ${Math.round(timeoutMs / 1000)}s]`, exitCode: 124 };
    }

    await Promise.race([drain, new Promise((resolve) => setTimeout(resolve, 500))]);
    const code = typeof exitCode === 'number' ? exitCode : 1;
    if (code !== 0) this.emitShell(`\x1b[31m[exit ${code}]\x1b[0m\r\n`);
    return { output: output.replace(/\r/g, ''), exitCode: code };
  }

  async stop(): Promise<void> {
    if (this.mode === 'server' && this.projectId) {
      void sandboxClient.stopPreview(this.projectId).catch(() => undefined);
    }
    this.mode = null;
    this.shellOutput = null;
    this.shellBuffer = '';
    // A half-booted container can throw from kill()/teardown(); every step is
    // guarded so the caller always ends up with a cleared instance and the
    // browser actually releases the runtime's memory.
    try {
      this.devProcess?.kill();
    } catch {
      // already gone
    }
    this.devProcess = null;
    try {
      this.shellProcess?.kill();
    } catch {
      // already gone
    }
    this.shellProcess = null;
    this.shellInput = null;
    this.serverUrl = null;

    if (this.instance) {
      try {
        this.instance.teardown();
      } catch {
        // teardown is best effort
      }
      this.instance = null;
      this.bootPromise = null;
    }
    this.progress('idle');
  }
}

export const webcontainerManager = new WebContainerManager();
