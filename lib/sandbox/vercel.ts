import 'server-only';

import { Readable, Writable } from 'node:stream';
import type { Sandbox } from '@vercel/sandbox';
import { prisma } from '@/lib/db/client';

/**
 * The SDK is imported lazily: a failure to load the workspace runtime must cost
 * the user their preview, never the chat turn that merely imported this module.
 */
let sdk: Promise<typeof import('@vercel/sandbox')> | null = null;
function sandboxSdk(): Promise<typeof import('@vercel/sandbox')> {
  sdk ??= import('@vercel/sandbox');
  return sdk;
}

/**
 * Server-side workspace runtime backed by Vercel Sandbox microVMs.
 *
 * Every project gets one long-lived sandbox. Its id is persisted on the project
 * row so a cold serverless invocation can resume the same VM instead of paying
 * for a fresh boot; when the VM has timed out, the next call boots a new one and
 * replays `project_files` (the database is the source of truth, the VM is a
 * mirror).
 */

export interface SandboxFile {
  path: string;
  content: string;
}

export interface SandboxExecResult {
  output: string;
  exitCode: number;
}

export interface SandboxListEntry {
  name: string;
  path: string;
  type: 'file' | 'directory';
  size: number;
  modified: number;
}

export type PreviewState = 'idle' | 'starting' | 'installing' | 'ready' | 'error' | 'stopped';

export interface SandboxPreviewStatus {
  state: PreviewState;
  url: string | null;
  port: number | null;
  error: string | null;
}

const PREVIEW_PORT = Number(process.env.SANDBOX_PREVIEW_PORT ?? 3000);
const SANDBOX_TIMEOUT_MS = Number(process.env.SANDBOX_TIMEOUT_MS ?? 45 * 60 * 1000);
const IDLE_TIMEOUT_MS = Number(process.env.SANDBOX_IDLE_MS ?? 15 * 60 * 1000);
const MAX_OUTPUT = 20_000;
const IGNORED_PREFIXES = ['node_modules/', '.git/', '.next/', '.next-prod/', 'dist/', 'build/'];
const DEV_LOG = '/tmp/exelyn-dev.log';

interface Credentials {
  token: string;
  teamId: string;
  projectId: string;
}

function credentials(): Credentials | null {
  // On Vercel the platform injects a short-lived OIDC token; the SDK picks it up
  // on its own, so passing a static token would only make it staler.
  if (process.env.VERCEL_OIDC_TOKEN?.trim()) return null;

  const token = process.env.VERCEL_TOKEN?.trim();
  const teamId = (process.env.VERCEL_TEAM_ID || process.env.VERCEL_TEAM || '').trim();
  const projectId = (process.env.VERCEL_PROJECT_ID || process.env.VERCEL_PROJECT || '').trim();
  if (!token) return null;
  if (!teamId || !projectId) {
    throw new Error(
      'Vercel Sandbox needs either VERCEL_OIDC_TOKEN or all of VERCEL_TOKEN, VERCEL_TEAM_ID and VERCEL_PROJECT_ID.',
    );
  }
  return { token, teamId, projectId };
}

function withCredentials<T extends object>(params: T): T & Partial<Credentials> {
  const creds = credentials();
  return creds ? { ...params, ...creds } : params;
}

const instances = new Map<string, Promise<Sandbox>>();
const activity = new Map<string, number>();
const synced = new Set<string>();

const now = () => Date.now();

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function isIgnored(path: string): boolean {
  return IGNORED_PREFIXES.some((prefix) => path.startsWith(prefix));
}

function sandboxName(projectId: string): string {
  const safe = projectId.toLowerCase().replace(/[^a-z0-9-]/g, '-').slice(0, 40);
  return `exelyn-${safe}`;
}

function touch(projectId: string): void {
  activity.set(projectId, now());
}

async function readProjectSandboxId(projectId: string): Promise<string | null> {
  const row = await prisma.project.findUnique({
    where: { id: projectId },
    select: { sandboxId: true, sandboxProvider: true },
  });
  if (!row || row.sandboxProvider !== 'vercel') return null;
  return row.sandboxId ?? null;
}

async function saveProjectSandboxId(projectId: string, sandboxId: string | null): Promise<void> {
  await prisma.project
    .update({
      where: { id: projectId },
      data: { sandboxProvider: sandboxId ? 'vercel' : null, sandboxId },
    })
    .catch(() => undefined);
}

/** Sandboxes are addressed by name; our names are deterministic per project. */
async function resume(name: string): Promise<Sandbox | null> {
  try {
    const { Sandbox } = await sandboxSdk();
    const sandbox = await Sandbox.get(withCredentials({ name }));
    return sandbox.status === 'running' ? sandbox : null;
  } catch {
    return null;
  }
}

async function boot(projectId: string): Promise<Sandbox> {
  const { Sandbox } = await sandboxSdk();
  const sandbox = await Sandbox.create(
    withCredentials({
      name: sandboxName(projectId),
      ports: [PREVIEW_PORT],
      timeout: SANDBOX_TIMEOUT_MS,
      resources: { vcpus: Number(process.env.SANDBOX_VCPUS ?? 2) },
      env: {
        PORT: String(PREVIEW_PORT),
        HOSTNAME: '0.0.0.0',
        NEXT_TELEMETRY_DISABLED: '1',
        CI: '1',
      },
      tags: { app: 'exelyn', project: projectId.slice(0, 32) },
    }),
  );
  await saveProjectSandboxId(projectId, sandbox.name);
  return sandbox;
}

/**
 * Returns the running sandbox for a project, booting or resuming one as needed.
 * Concurrent callers share a single boot promise so a burst of requests cannot
 * pay for two VMs.
 */
export async function ensureSandbox(projectId: string): Promise<Sandbox> {
  const pending = instances.get(projectId);
  if (pending) {
    const resolved = await pending.catch(() => null);
    if (resolved && resolved.status === 'running') {
      touch(projectId);
      return resolved;
    }
    instances.delete(projectId);
  }

  const created = (async () => {
    const known = await readProjectSandboxId(projectId);
    const existing = known ? await resume(known) : null;
    if (existing) return existing;
    if (known) await saveProjectSandboxId(projectId, null);
    return boot(projectId);
  })();

  instances.set(projectId, created);
  try {
    const sandbox = await created;
    touch(projectId);
    return sandbox;
  } catch (error) {
    instances.delete(projectId);
    throw error;
  }
}

export async function existingSandbox(projectId: string): Promise<Sandbox | null> {
  const pending = instances.get(projectId);
  if (pending) {
    const resolved = await pending.catch(() => null);
    if (resolved && resolved.status === 'running') return resolved;
    instances.delete(projectId);
  }
  const known = await readProjectSandboxId(projectId);
  if (!known) return null;
  const sandbox = await resume(known);
  if (!sandbox) {
    await saveProjectSandboxId(projectId, null);
    return null;
  }
  instances.set(projectId, Promise.resolve(sandbox));
  return sandbox;
}

/** Cheap liveness probe for the workspace hook. */
export async function isSandboxAvailable(): Promise<boolean> {
  try {
    credentials();
    return true;
  } catch {
    return false;
  }
}

export async function writeFiles(
  projectId: string,
  files: SandboxFile[],
  onProgress?: (done: number, total: number) => void,
): Promise<number> {
  if (files.length === 0) return 0;
  const sandbox = await ensureSandbox(projectId);
  const usable = files.filter((file) => file.path && !isIgnored(file.path));

  const batchSize = 25;
  let done = 0;
  for (let index = 0; index < usable.length; index += batchSize) {
    const batch = usable.slice(index, index + batchSize);
    await sandbox.writeFiles(batch.map((file) => ({ path: file.path, content: file.content })));
    done += batch.length;
    onProgress?.(done, usable.length);
  }
  touch(projectId);
  return done;
}

export async function writeFile(projectId: string, path: string, content: string): Promise<void> {
  if (!path || isIgnored(path)) return;
  const sandbox = await ensureSandbox(projectId);
  await sandbox.fs.writeFile(path, content);
  touch(projectId);
}

/** Writes a file only when a VM is already alive: a mirror must not boot one. */
export async function mirrorFileIfActive(
  projectId: string,
  path: string,
  content: string,
): Promise<void> {
  if (!path || isIgnored(path)) return;
  const sandbox = await existingSandbox(projectId);
  if (!sandbox) return;
  await sandbox.fs.writeFile(path, content).catch(() => undefined);
}

export async function mirrorDeleteIfActive(projectId: string, path: string): Promise<void> {
  if (!path || isIgnored(path)) return;
  const sandbox = await existingSandbox(projectId);
  if (!sandbox) return;
  await sandbox.fs.rm(path, { recursive: true, force: true }).catch(() => undefined);
}

export async function readFile(projectId: string, path: string): Promise<string> {
  const sandbox = await ensureSandbox(projectId);
  touch(projectId);
  return sandbox.fs.readFile(path, 'utf8');
}

export async function editFile(
  projectId: string,
  path: string,
  oldText: string,
  newText: string,
  replaceAll = false,
): Promise<number> {
  const sandbox = await ensureSandbox(projectId);
  const current = await sandbox.fs.readFile(path, 'utf8');
  if (!current.includes(oldText)) {
    throw new Error(`Text not found in ${path}`);
  }
  const next = replaceAll ? current.split(oldText).join(newText) : current.replace(oldText, newText);
  const replacements = replaceAll ? current.split(oldText).length - 1 : 1;
  await sandbox.fs.writeFile(path, next);
  touch(projectId);
  return replacements;
}

export async function deleteFile(projectId: string, path: string): Promise<void> {
  const sandbox = await ensureSandbox(projectId);
  await sandbox.fs.rm(path, { recursive: true, force: true });
  touch(projectId);
}

export async function listFiles(projectId: string, dir = ''): Promise<SandboxListEntry[]> {
  const sandbox = await ensureSandbox(projectId);
  touch(projectId);
  const target = dir.replace(/^\/+/, '') || '.';
  const entries = await sandbox.fs.readdir(target, { withFileTypes: true });
  const result: SandboxListEntry[] = [];
  for (const entry of entries.slice(0, 400)) {
    const name = String(entry.name);
    if (name === 'node_modules' || name === '.git' || name === '.next') continue;
    const path = dir ? `${dir.replace(/\/+$/, '')}/${name}` : name;
    const isDirectory = entry.isDirectory();
    let size = 0;
    let modified = 0;
    if (!isDirectory) {
      const stats = await sandbox.fs.stat(path).catch(() => null);
      size = stats?.size ?? 0;
      modified = stats?.mtimeMs ?? 0;
    }
    result.push({ name, path, type: isDirectory ? 'directory' : 'file', size, modified });
  }
  return result;
}

/** Repo map (paths + exported symbols) for the agent prompt. */
export async function repoMap(projectId: string): Promise<{ map: string; files: number }> {
  const rows = await prisma.projectFile.findMany({
    where: { projectId },
    select: { path: true, content: true },
    orderBy: { path: 'asc' },
    take: 400,
  });
  const lines: string[] = [];
  for (const row of rows) {
    if (isIgnored(row.path)) continue;
    const symbols = Array.from(
      row.content.matchAll(/export\s+(?:default\s+)?(?:async\s+)?(?:function|const|class|interface|type)\s+([A-Za-z0-9_$]+)/g),
    )
      .map((match) => match[1])
      .slice(0, 8);
    lines.push(symbols.length ? `${row.path}: ${symbols.join(', ')}` : row.path);
  }
  return { map: lines.join('\n').slice(0, 20_000), files: lines.length };
}

export async function runCommand(
  projectId: string,
  command: string,
  cwd?: string,
  timeoutMs = 120_000,
): Promise<SandboxExecResult> {
  const sandbox = await ensureSandbox(projectId);
  touch(projectId);
  const finished = await sandbox.runCommand({
    cmd: 'bash',
    args: ['-lc', command],
    ...(cwd ? { cwd } : {}),
    timeoutMs,
  });
  const [stdout, stderr] = await Promise.all([finished.stdout(), finished.stderr()]);
  const output = `${stdout}${stderr}`.replace(/\r/g, '');
  return {
    output: output.length > MAX_OUTPUT ? `${output.slice(0, MAX_OUTPUT)}\n…[truncated]` : output,
    exitCode: finished.exitCode,
  };
}

/**
 * Runs a command and streams stdout/stderr as they arrive, so the terminal tab
 * fills in live instead of waiting for the final exit code.
 */
export async function runCommandStream(
  projectId: string,
  command: string,
  cwd?: string,
  timeoutMs = 300_000,
): Promise<ReadableStream<Uint8Array>> {
  const sandbox = await ensureSandbox(projectId);
  touch(projectId);

  const encoder = new TextEncoder();
  let controllerRef: ReadableStreamDefaultController<Uint8Array> | null = null;
  const readable = new ReadableStream<Uint8Array>({
    start(controller) {
      controllerRef = controller;
    },
  });

  const push = (chunk: Buffer | string) => {
    if (!controllerRef) return;
    try {
      controllerRef.enqueue(typeof chunk === 'string' ? encoder.encode(chunk) : new Uint8Array(chunk));
    } catch {
      // The reader went away (tab closed); the command finishes on its own.
    }
  };

  const sink = () =>
    new Writable({
      write(chunk, _encoding, callback) {
        push(chunk as Buffer);
        callback();
      },
    });

  void sandbox
    .runCommand({
      cmd: 'bash',
      args: ['-lc', command],
      ...(cwd ? { cwd } : {}),
      timeoutMs,
      stdout: sink(),
      stderr: sink(),
    })
    .then(async (finished) => {
      push(`\n[exit ${finished.exitCode}]\n`);
    })
    .catch((error: unknown) => {
      push(`\n[error] ${error instanceof Error ? error.message : 'command failed'}\n`);
    })
    .finally(() => {
      try {
        controllerRef?.close();
      } catch {
        // already closed
      }
    });

  return readable;
}

async function hasNodeModules(sandbox: Sandbox): Promise<boolean> {
  return sandbox.fs.exists('node_modules/.package-lock.json').catch(() => false);
}

function previewUrl(sandbox: Sandbox): string | null {
  const route = sandbox.routes?.find((entry) => entry.port === PREVIEW_PORT);
  if (!route) return null;
  try {
    return sandbox.domain(PREVIEW_PORT);
  } catch {
    return null;
  }
}

const INSTALL_LOG = '/tmp/exelyn-install.log';
const INSTALL_EXIT = '/tmp/exelyn-install.exit';
const PREVIEW_WANT = '/tmp/exelyn-preview-want';
const INSTALL_STARTED = '/tmp/exelyn-install.started';

interface PreviewProbe {
  deps: boolean;
  dev: boolean;
  install: 'none' | 'running' | 'ok' | 'failed';
  wanted: boolean;
  port: string;
}

// Every field has to come from the VM itself: a serverless invocation has no
// memory of what an earlier one started, and the client polls this repeatedly.
const PROBE_SCRIPT = [
  // `.bin/next` only exists once the install finished; node_modules/.bin exists
  // while npm is still populating it.
  '[ -x node_modules/.bin/next ] && echo deps=1 || echo deps=0',
  'ps -ef | grep -q "[n]ext dev" && echo dev=1 || echo dev=0',
  `if [ -f ${INSTALL_EXIT} ]; then c=$(cat ${INSTALL_EXIT}); if [ "$c" = "0" ]; then echo install=ok; else echo install=failed; fi`,
  `elif [ -f ${INSTALL_STARTED} ]; then echo install=running`,
  'else echo install=none; fi',
  `[ -f ${PREVIEW_WANT} ] && echo want=1 || echo want=0`,
  `code=$(curl -s -o /dev/null -w "%{http_code}" --max-time 4 http://127.0.0.1:${PREVIEW_PORT}/ 2>/dev/null || true); echo port=\${code:-000}`,
].join('\n');

async function probePreview(sandbox: Sandbox): Promise<PreviewProbe> {
  const empty: PreviewProbe = { deps: false, dev: false, install: 'none', wanted: false, port: '000' };
  try {
    const result = await sandbox.runCommand({
      cmd: 'bash',
      args: ['-lc', PROBE_SCRIPT],
      timeoutMs: 20_000,
    });
    const out = await result.stdout();
    return {
      deps: out.includes('deps=1'),
      dev: out.includes('dev=1'),
      install: out.includes('install=ok')
        ? 'ok'
        : out.includes('install=failed')
          ? 'failed'
          : out.includes('install=running')
            ? 'running'
            : 'none',
      wanted: out.includes('want=1'),
      port: out.match(/port=(\d{3}|000)/)?.[1] ?? '000',
    };
  } catch {
    return empty;
  }
}

// The public route answers 502 "not listening" until the dev server binds, so
// the readiness check has to happen inside the VM.
function previewAnswers(sandbox: Sandbox, probe: PreviewProbe): string | null {
  if (probe.port === '000') return null;
  return previewUrl(sandbox);
}

async function markPreviewWanted(sandbox: Sandbox): Promise<void> {
  await sandbox
    .runCommand({ cmd: 'bash', args: ['-lc', `touch ${PREVIEW_WANT}`], timeoutMs: 10_000 })
    .catch(() => undefined);
}

async function startDevServer(sandbox: Sandbox): Promise<void> {
  // The kill runs on its own: in one script the pkill pattern also matches the
  // launch line, so the shell kills itself before npm starts.
  await sandbox
    .runCommand({
      cmd: 'bash',
      args: ['-lc', 'pkill -f "[n]ext dev" >/dev/null 2>&1; pkill -f "[n]pm run dev" >/dev/null 2>&1; true'],
      timeoutMs: 20_000,
    })
    .catch(() => undefined);

  // `detached` + setsid + </dev/null: the dev server has to outlive the
  // invocation that started it.
  await sandbox
    .runCommand({
      cmd: 'bash',
      args: ['-lc', `setsid nohup npm run dev > ${DEV_LOG} 2>&1 < /dev/null &`],
      detached: true,
    })
    .catch(() => undefined);
}

async function startDependencyInstall(sandbox: Sandbox): Promise<void> {
  // npm install takes minutes; it runs inside the VM while this request returns
  // 'installing', because an invocation here is capped well below that.
  const inner = `npm install --no-audit --no-fund > ${INSTALL_LOG} 2>&1; echo $? > ${INSTALL_EXIT}`;
  await sandbox.runCommand({
    cmd: 'bash',
    args: [
      '-lc',
      `rm -f ${INSTALL_EXIT}; touch ${INSTALL_STARTED}; setsid nohup bash -lc '${inner}' > /dev/null 2>&1 < /dev/null &`,
    ],
    detached: true,
  });
}

async function installFailureLog(sandbox: Sandbox): Promise<string> {
  const result = await sandbox
    .runCommand({ cmd: 'bash', args: ['-lc', `tail -n 40 ${INSTALL_LOG} 2>/dev/null || true`], timeoutMs: 15_000 })
    .catch(() => null);
  const output = result ? await result.stdout() : '';
  return `npm install failed\n${output.slice(0, 1_500)}`.trim();
}

/**
 * Derives the preview state from the VM and nudges it forward. Safe to call
 * from any instance: nothing is cached in process memory.
 */
async function previewFromSandbox(projectId: string): Promise<SandboxPreviewStatus> {
  const sandbox = await existingSandbox(projectId);
  if (!sandbox) return { state: 'idle', url: null, port: PREVIEW_PORT, error: null };

  const probe = await probePreview(sandbox);

  if (probe.install === 'running') {
    return { state: 'installing', url: null, port: PREVIEW_PORT, error: null };
  }

  if (probe.deps) {
    const answered = previewAnswers(sandbox, probe);
    if (answered) {
      touch(projectId);
      return { state: 'ready', url: answered, port: PREVIEW_PORT, error: null };
    }
    if (!probe.dev && probe.wanted) await startDevServer(sandbox);
    return { state: 'starting', url: null, port: PREVIEW_PORT, error: null };
  }

  if (probe.install === 'failed') {
    return { state: 'error', url: null, port: PREVIEW_PORT, error: await installFailureLog(sandbox) };
  }
  if (probe.wanted) {
    if (probe.install === 'none') await startDependencyInstall(sandbox);
    return { state: 'installing', url: null, port: PREVIEW_PORT, error: null };
  }
  return { state: 'idle', url: null, port: PREVIEW_PORT, error: null };
}

/** Copies every project file into the VM once per sandbox generation. */
/** Copies every project file into the VM once per sandbox generation. */
export async function syncProjectFiles(projectId: string): Promise<void> {
  const sandbox = await ensureSandbox(projectId);
  if (synced.has(sandbox.name)) return;

  const rows = await prisma.projectFile.findMany({
    where: { projectId },
    select: { path: true, content: true },
  });
  await writeFiles(
    projectId,
    rows.filter((row) => !isIgnored(row.path)),
  );
  synced.add(sandbox.name);
}

export async function startPreview(projectId: string, force = false): Promise<SandboxPreviewStatus> {
  try {
    const sandbox = await ensureSandbox(projectId);
    await syncProjectFiles(projectId);
    await markPreviewWanted(sandbox);

    if (force) {
      await sandbox
        .runCommand({
          cmd: 'bash',
          args: [
            '-lc',
            `pkill -f "[n]ext dev" >/dev/null 2>&1; pkill -f "[n]pm run dev" >/dev/null 2>&1; rm -f ${INSTALL_EXIT} ${INSTALL_STARTED}; true`,
          ],
          timeoutMs: 20_000,
        })
        .catch(() => undefined);
    }

    if (force) await startDependencyInstall(sandbox);

    return await previewFromSandbox(projectId);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Preview failed to start';
    return { state: 'error', url: null, port: PREVIEW_PORT, error: message };
  }
}

export async function previewStatus(projectId: string): Promise<SandboxPreviewStatus> {
  try {
    return await previewFromSandbox(projectId);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Preview status unavailable';
    return { state: 'error', url: null, port: PREVIEW_PORT, error: message };
  }
}

/** Starts `npm install` in the background; progress is reported by previewStatus. */
export async function startInstall(projectId: string): Promise<void> {
  const sandbox = await ensureSandbox(projectId);
  await markPreviewWanted(sandbox);
  await startDependencyInstall(sandbox);
  touch(projectId);
}

export async function previewUpstream(projectId: string): Promise<string | null> {
  const sandbox = await existingSandbox(projectId);
  if (!sandbox) return null;
  return previewUrl(sandbox);
}

export async function stopPreview(projectId: string): Promise<void> {
  const sandbox = await existingSandbox(projectId);
  if (!sandbox) return;
  await sandbox
    .runCommand({
      cmd: 'bash',
      args: [
        '-lc',
        `rm -f ${PREVIEW_WANT}; pkill -f "[n]ext dev" >/dev/null 2>&1; pkill -f "[n]pm run dev" >/dev/null 2>&1; true`,
      ],
      timeoutMs: 15_000,
    })
    .catch(() => undefined);
}

export async function destroySandbox(projectId: string): Promise<void> {
  const pending = instances.get(projectId);
  instances.delete(projectId);
  activity.delete(projectId);
  const sandbox = pending ? await pending.catch(() => null) : await existingSandbox(projectId);
  if (sandbox) {
    synced.delete(sandbox.name);
    await sandbox.stop().catch(() => undefined);
  }
  await saveProjectSandboxId(projectId, null);
}

/** Stops VMs nobody touched for a while: sandboxes bill while they run. */
export async function sweepIdle(): Promise<void> {
  const cutoff = now() - IDLE_TIMEOUT_MS;
  for (const [projectId, lastUsed] of activity) {
    if (lastUsed > cutoff) continue;
    await destroySandbox(projectId).catch(() => undefined);
  }
}

/** Reads the dev-server log, e.g. when the preview never answered. */
export async function devLog(projectId: string, lines = 60): Promise<string> {
  const result = await runCommand(projectId, `tail -n ${lines} ${DEV_LOG} 2>/dev/null || true`, undefined, 15_000);
  return result.output;
}

export const previewPort = PREVIEW_PORT;
