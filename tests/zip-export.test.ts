import { describe, expect, it } from 'vitest';

import { createWorkspaceZipBuffer } from '@/lib/utils/zip';

const files: Record<string, string> = {
  'app/page.tsx': 'export default function Page() { return null; }',
  'app/globals.css': 'body { margin: 0; }',
  'package.json': '{ "name": "x" }',
  'node_modules/next/index.js': 'junk',
  '.env.local': 'SECRET=1',
};

const workspace = {
  paths: async () => Object.keys(files),
  readMany: async (paths: string[]) =>
    Object.fromEntries(paths.map((path) => [path, files[path]])),
};

describe('workspace zip export', () => {
  it('archives the project files', async () => {
    const { buffer, fileCount } = await createWorkspaceZipBuffer(workspace);

    expect(buffer.subarray(0, 2).toString()).toBe('PK');
    expect(fileCount).toBe(3);
    expect(buffer.includes(Buffer.from('app/page.tsx'))).toBe(true);
    expect(buffer.includes(Buffer.from('globals.css'))).toBe(true);
  });

  it('skips dependencies and secrets', async () => {
    const { buffer } = await createWorkspaceZipBuffer(workspace);

    expect(buffer.includes(Buffer.from('node_modules'))).toBe(false);
    expect(buffer.includes(Buffer.from('.env.local'))).toBe(false);
  });

  it('refuses an empty workspace instead of writing an empty archive', async () => {
    await expect(
      createWorkspaceZipBuffer({ paths: async () => [], readMany: async () => ({}) }),
    ).rejects.toThrow(/no files/i);
  });
});
