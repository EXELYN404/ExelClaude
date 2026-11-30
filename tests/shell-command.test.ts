import { describe, expect, it } from 'vitest';
import { needsShell, splitCommand } from '@/lib/webcontainer/shell-command';

describe('splitCommand', () => {
  it('splits a plain command into binary and arguments', () => {
    expect(splitCommand('npm run build')).toEqual(['npm', 'run', 'build']);
  });

  it('keeps quoted arguments together', () => {
    expect(splitCommand('git commit -m "fix: login flow"')).toEqual([
      'git',
      'commit',
      '-m',
      'fix: login flow',
    ]);
  });

  it('returns nothing for an empty command', () => {
    expect(splitCommand('   ')).toEqual([]);
  });
});

describe('needsShell', () => {
  it('treats simple commands as direct spawns', () => {
    expect(needsShell('npm install')).toBe(false);
    expect(needsShell('ls -la')).toBe(false);
    expect(needsShell('node scripts/build.mjs')).toBe(false);
  });

  it('routes chaining, pipes and redirection through the shell', () => {
    expect(needsShell('npm install && npm run dev')).toBe(true);
    expect(needsShell('ls | grep components')).toBe(true);
    expect(needsShell('echo hi > out.txt')).toBe(true);
    expect(needsShell('npm run build; npm test')).toBe(true);
    expect(needsShell('cat $(ls)')).toBe(true);
  });

  it('routes globs and home shortcuts through the shell', () => {
    expect(needsShell('rm -rf .next/*')).toBe(true);
    expect(needsShell('ls ~/project')).toBe(true);
  });
});
