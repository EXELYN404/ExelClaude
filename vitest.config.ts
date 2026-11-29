import { readFileSync } from 'node:fs';
import { defineConfig } from 'vitest/config';

function loadEnvFile(path: string): void {
  let raw: string;
  try {
    raw = readFileSync(new URL(path, import.meta.url), 'utf8');
  } catch {
    return;
  }
  for (const line of raw.split('\n')) {
    const match = /^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/.exec(line);
    if (!match) continue;
    const [, key, value] = match;
    if (process.env[key] !== undefined) continue;
    process.env[key] = value.replace(/^['"]|['"]$/g, '');
  }
}

loadEnvFile('./.env.local');

export default defineConfig({
  test: {
    include: ['tests/**/*.test.ts'],
    environment: 'node',
    fileParallelism: false,
    // Database-backed tests talk to a remote Postgres over the network.
    testTimeout: 60_000,
    hookTimeout: 60_000,
  },
  resolve: {
    alias: {
      '@': new URL('./', import.meta.url).pathname,
      'server-only': new URL('./tests/support/server-only-stub.ts', import.meta.url).pathname,
    },
  },
});
