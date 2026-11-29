import { describe, expect, it } from 'vitest';
import {
  buildCommandMetadata,
  isCommandPending,
  isRiskyCommand,
  parseCommandMetadata,
} from '@/lib/chat/commands';

describe('command metadata', () => {
  it('starts pending and expires', () => {
    const metadata = buildCommandMetadata('ls -la', 30_000);
    expect(metadata.status).toBe('pending');
    expect(isCommandPending(metadata)).toBe(true);
    expect(isCommandPending(metadata, Date.now() + 60_000)).toBe(false);
  });

  it('round trips through JSON and rejects foreign payloads', () => {
    const metadata = { ...buildCommandMetadata('npm run build'), status: 'done' as const, output: 'ok', exitCode: 0 };
    expect(parseCommandMetadata(JSON.stringify(metadata))).toEqual(metadata);
    expect(parseCommandMetadata('{"kind":"approval"}')).toBeNull();
    expect(parseCommandMetadata('broken')).toBeNull();
  });
});

describe('isRiskyCommand', () => {
  it('lets read-only inspection through', () => {
    for (const command of ['ls -la', 'cat package.json', 'grep -r TODO src', 'node -v', 'npm run build']) {
      expect(isRiskyCommand(command)).toBe(false);
    }
  });

  it('flags destructive and networked commands', () => {
    for (const command of ['rm -rf app', 'mv a b', 'git push origin main', 'curl https://x.test', 'sudo ls', 'echo hi > file.txt']) {
      expect(isRiskyCommand(command)).toBe(true);
    }
  });
});
