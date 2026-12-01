import { prisma } from '@/lib/db/client';
import type { FileEntry, Workspace } from './types';

export function normalizeWorkspacePath(input: string): string {
  const normalized = input.replace(/\\/g, '/').replace(/^\/+/, '').trim();
  const parts = normalized.split('/').filter((part) => part.length > 0 && part !== '.');
  if (parts.some((part) => part === '..')) {
    throw new Error('Invalid path: parent traversal is not allowed');
  }
  return parts.join('/');
}

export class MemoryWorkspace implements Workspace {
  readonly provider = 'memory' as const;

  constructor(private readonly projectId: string) {}

  async list(dir = ''): Promise<FileEntry[]> {
    const prefix = normalizeWorkspacePath(dir);
    const files = await prisma.projectFile.findMany({
      where: {
        projectId: this.projectId,
        ...(prefix ? { path: { startsWith: `${prefix}/` } } : {}),
      },
      select: { path: true, size: true },
      orderBy: { path: 'asc' },
    });

    const entries = new Map<string, FileEntry>();
    for (const file of files) {
      const relative = prefix ? file.path.slice(prefix.length + 1) : file.path;
      const [head, ...rest] = relative.split('/');
      if (rest.length === 0) {
        entries.set(file.path, { path: file.path, type: 'file', size: file.size });
      } else {
        const dirPath = prefix ? `${prefix}/${head}` : head;
        entries.set(dirPath, { path: dirPath, type: 'dir' });
      }
    }

    return Array.from(entries.values()).sort((a, b) => {
      if (a.type !== b.type) return a.type === 'dir' ? -1 : 1;
      return a.path.localeCompare(b.path);
    });
  }

  async readMany(paths: string[]): Promise<Record<string, string>> {
    if (paths.length === 0) return {};
    const files = await prisma.projectFile.findMany({
      where: { projectId: this.projectId, path: { in: paths } },
      select: { path: true, content: true },
    });
    const out: Record<string, string> = {};
    for (const file of files) out[file.path] = file.content;
    return out;
  }

  async paths(): Promise<string[]> {
    const files = await prisma.projectFile.findMany({
      where: { projectId: this.projectId },
      select: { path: true },
      orderBy: { path: 'asc' },
    });
    return files.map((file) => file.path);
  }

  async read(path: string): Promise<string> {
    const normalized = normalizeWorkspacePath(path);
    const file = await prisma.projectFile.findUnique({
      where: { projectId_path: { projectId: this.projectId, path: normalized } },
    });
    if (!file) {
      throw new Error(`File not found: ${normalized}`);
    }
    return file.content;
  }

  async write(path: string, content: string): Promise<void> {
    const normalized = normalizeWorkspacePath(path);
    if (!normalized) throw new Error('A file path is required');
    await prisma.projectFile.upsert({
      where: { projectId_path: { projectId: this.projectId, path: normalized } },
      create: {
        projectId: this.projectId,
        path: normalized,
        content,
        size: Buffer.byteLength(content, 'utf8'),
      },
      update: {
        content,
        size: Buffer.byteLength(content, 'utf8'),
      },
    });
  }

  async remove(path: string): Promise<void> {
    const normalized = normalizeWorkspacePath(path);
    if (!normalized) return;
    await prisma.projectFile.deleteMany({
      where: {
        projectId: this.projectId,
        OR: [{ path: normalized }, { path: { startsWith: `${normalized}/` } }],
      },
    });
  }

  async exists(path: string): Promise<boolean> {
    const normalized = normalizeWorkspacePath(path);
    const count = await prisma.projectFile.count({
      where: { projectId: this.projectId, path: normalized },
    });
    return count > 0;
  }
}

export async function listProjectFiles(projectId: string): Promise<FileEntry[]> {
  return new MemoryWorkspace(projectId).list();
}

export async function readProjectFile(projectId: string, path: string): Promise<string> {
  return new MemoryWorkspace(projectId).read(path);
}

const TEMPLATE_FILES: Record<string, string> = {
  'package.json': JSON.stringify(
    {
      name: 'generated-app',
      version: '1.0.0',
      private: true,
      scripts: { dev: 'next dev', build: 'next build', start: 'next start' },
      dependencies: { next: '15.5.6', react: '19.0.0', 'react-dom': '19.0.0' },
      devDependencies: {
        typescript: '^5.7.2',
        '@types/node': '^22.10.0',
        '@types/react': '^19.0.0',
        '@types/react-dom': '^19.0.0',
        autoprefixer: '^10.4.20',
        postcss: '^8.4.49',
        tailwindcss: '^3.4.17',
      },
    },
    null,
    2,
  ),
  'next.config.js': `/** @type {import('next').NextConfig} */\nconst nextConfig = { reactStrictMode: true };\nmodule.exports = nextConfig;\n`,
  'tsconfig.json': JSON.stringify(
    {
      compilerOptions: {
        target: 'ES2020',
        lib: ['dom', 'dom.iterable', 'esnext'],
        allowJs: true,
        skipLibCheck: true,
        strict: false,
        noEmit: true,
        esModuleInterop: true,
        module: 'esnext',
        moduleResolution: 'bundler',
        resolveJsonModule: true,
        isolatedModules: true,
        jsx: 'preserve',
        plugins: [{ name: 'next' }],
      },
      include: ['next-env.d.ts', '**/*.ts', '**/*.tsx'],
      exclude: ['node_modules'],
    },
    null,
    2,
  ),
  'app/layout.tsx': `import './globals.css';\n\nexport const metadata = { title: 'My App', description: 'Built with EXELYN AI' };\n\nexport default function RootLayout({ children }: { children: React.ReactNode }) {\n  return (\n    <html lang="en">\n      <body>{children}</body>\n    </html>\n  );\n}\n`,
  'postcss.config.js': `module.exports = { plugins: { tailwindcss: {}, autoprefixer: {} } };\n`,
  'tailwind.config.js': `/** @type {import('tailwindcss').Config} */\nmodule.exports = { content: ['./app/**/*.{ts,tsx}', './components/**/*.{ts,tsx}'], theme: { extend: {} }, plugins: [] };\n`,
  'app/globals.css': `@tailwind base;\n@tailwind components;\n@tailwind utilities;\n\n* { box-sizing: border-box; }\nbody { margin: 0; font-family: ui-sans-serif, system-ui, sans-serif; background: #fafafa; color: #111; }\n`,
  'app/page.tsx': `export default function Home() {\n  return (\n    <main style={{ minHeight: '100vh', display: 'grid', placeItems: 'center', padding: 24 }}>\n      <div style={{ maxWidth: 560, textAlign: 'center' }}>\n        <h1 style={{ fontSize: 40, marginBottom: 12 }}>Your app starts here</h1>\n        <p style={{ color: '#555', lineHeight: 1.6 }}>\n          Ask the assistant to build something. Every file it writes is stored in your workspace.\n        </p>\n      </div>\n    </main>\n  );\n}\n`,
  'README.md': `# Generated app\n\nThis workspace was created by EXELYN AI. Edit files through the chat or connect GitHub to push them.\n`,
};

export async function seedWorkspace(projectId: string): Promise<void> {
  const existing = await prisma.projectFile.count({ where: { projectId } });
  if (existing > 0) return;

  await prisma.projectFile.createMany({
    data: Object.entries(TEMPLATE_FILES).map(([path, content]) => ({
      projectId,
      path,
      content,
      size: Buffer.byteLength(content, 'utf8'),
    })),
    skipDuplicates: true,
  });
}

export async function writeProjectFiles(
  projectId: string,
  files: Array<{ path: string; content: string }>,
): Promise<void> {
  const workspace = new MemoryWorkspace(projectId);
  for (const file of files) {
    await workspace.write(file.path, file.content);
  }
}

export async function readAllProjectFiles(
  projectId: string,
): Promise<Array<{ path: string; content: string }>> {
  return prisma.projectFile.findMany({
    where: { projectId },
    select: { path: true, content: true },
    orderBy: { path: 'asc' },
  });
}
