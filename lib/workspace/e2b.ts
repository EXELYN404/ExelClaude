import { FileType, Sandbox } from 'e2b';
import { prisma } from '@/lib/db/client';
import { MemoryWorkspace, normalizeWorkspacePath } from './memory';
import type { CommandResult, FileEntry, Workspace } from './types';

const WORKDIR = '/home/user/app';
const PREVIEW_PORT = 3000;

function absolute(path: string): string {
  const normalized = normalizeWorkspacePath(path);
  return normalized ? `${WORKDIR}/${normalized}` : WORKDIR;
}

export class E2BWorkspace implements Workspace {
  readonly provider = 'e2b' as const;
  private sandbox: Sandbox | null = null;
  private memory: MemoryWorkspace;

  constructor(
    private readonly projectId: string,
    private sandboxId?: string | null,
  ) {
    this.memory = new MemoryWorkspace(projectId);
  }

  private async getSandbox(): Promise<Sandbox> {
    if (this.sandbox) return this.sandbox;

    const apiKey = process.env.E2B_API_KEY;
    if (!apiKey) {
      throw new Error('E2B_API_KEY is not configured');
    }

    if (this.sandboxId) {
      try {
        this.sandbox = await Sandbox.connect(this.sandboxId, { apiKey });
        return this.sandbox;
      } catch {
        // Sandbox expired; fall through and create a fresh one.
      }
    }

    const template = process.env.E2B_TEMPLATE || 'base';
    const sandbox = await Sandbox.create(template, {
      apiKey,
      timeoutMs: 60 * 60 * 1000,
    });
    this.sandbox = sandbox;
    this.sandboxId = sandbox.sandboxId;

    await prisma.project.update({
      where: { id: this.projectId },
      data: { sandboxProvider: 'e2b', sandboxId: sandbox.sandboxId },
    });

    const files = await prisma.projectFile.findMany({
      where: { projectId: this.projectId },
      select: { path: true, content: true },
    });
    if (files.length > 0) {
      await sandbox.files.writeFiles(
        files.map((file) => ({ path: absolute(file.path), data: file.content })),
      );
    }

    return sandbox;
  }

  async list(dir = ''): Promise<FileEntry[]> {
    try {
      const sandbox = await this.getSandbox();
      const entries = await sandbox.files.list(absolute(dir));
      return entries
        .map((entry) => ({
          path: entry.path.replace(`${WORKDIR}/`, ''),
          type: entry.type === FileType.DIR ? ('dir' as const) : ('file' as const),
          size: entry.size,
        }))
        .sort((a, b) => {
          if (a.type !== b.type) return a.type === 'dir' ? -1 : 1;
          return a.path.localeCompare(b.path);
        });
    } catch {
      return this.memory.list(dir);
    }
  }

  async read(path: string): Promise<string> {
    try {
      const sandbox = await this.getSandbox();
      return await sandbox.files.read(absolute(path));
    } catch {
      return this.memory.read(path);
    }
  }

  async write(path: string, content: string): Promise<void> {
    await this.memory.write(path, content);
    const sandbox = await this.getSandbox();
    await sandbox.files.write(absolute(path), content);
  }

  async remove(path: string): Promise<void> {
    const normalized = normalizeWorkspacePath(path);
    if (!normalized) throw new Error('A path is required');
    await this.memory.remove(normalized);
    try {
      const sandbox = await this.getSandbox();
      await sandbox.files.remove(absolute(normalized));
    } catch {
      // Sandbox is best-effort; the database copy is already gone.
    }
  }

  async exists(path: string): Promise<boolean> {
    try {
      const sandbox = await this.getSandbox();
      const info = await sandbox.files.getInfo(absolute(path));
      return Boolean(info);
    } catch {
      return this.memory.exists(path);
    }
  }

  async runCommand(command: string): Promise<CommandResult> {
    const sandbox = await this.getSandbox();
    const result = await sandbox.commands.run(command, {
      cwd: WORKDIR,
      timeoutMs: 120_000,
    });
    return {
      stdout: result.stdout ?? '',
      stderr: result.stderr ?? '',
      exitCode: result.exitCode ?? 0,
    };
  }

  async startProcess(command: string): Promise<void> {
    const sandbox = await this.getSandbox();
    await sandbox.commands.run(command, {
      cwd: WORKDIR,
      background: true,
    });
  }

  async getPreviewUrl(): Promise<string | null> {
    try {
      const sandbox = await this.getSandbox();
      return `https://${sandbox.getHost(PREVIEW_PORT)}`;
    } catch {
      return null;
    }
  }

  async close(): Promise<void> {
    // Keep the sandbox alive so a running preview survives between agent runs.
    // E2B reaps it when its timeout expires.
    this.sandbox = null;
  }
}
