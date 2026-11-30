import { describe, expect, it } from 'vitest';
import { pickVerificationCommand, summarizeBuildFailure } from '@/lib/workspace/verify';

describe('pickVerificationCommand', () => {
  it('prefers the build script', () => {
    const pkg = JSON.stringify({ scripts: { build: 'next build', dev: 'next dev' } });
    expect(pickVerificationCommand(pkg, true)).toEqual({ command: 'npm run build', label: 'build' });
  });

  it('falls back to tsc when there is no build script', () => {
    const pkg = JSON.stringify({ scripts: { dev: 'next dev' } });
    expect(pickVerificationCommand(pkg, true)?.command).toBe('npx tsc --noEmit --pretty false');
  });

  it('skips projects without a build script or tsconfig', () => {
    const pkg = JSON.stringify({ scripts: { dev: 'vite' } });
    expect(pickVerificationCommand(pkg, false)).toBeNull();
  });

  it('ignores placeholder build scripts', () => {
    const pkg = JSON.stringify({ scripts: { build: 'echo "no build"' } });
    expect(pickVerificationCommand(pkg, true)?.label).toBe('type check');
  });

  it('survives a missing or broken package.json', () => {
    expect(pickVerificationCommand(null, true)?.label).toBe('type check');
    expect(pickVerificationCommand('{ not json', true)?.label).toBe('type check');
    expect(pickVerificationCommand(null, false)).toBeNull();
  });
});

describe('summarizeBuildFailure', () => {
  it('drops npm noise and keeps the errors', () => {
    const output = [
      '> app@0.1.0 build',
      '> next build',
      'npm warn deprecated inflight@1.0.6',
      '',
      './app/page.tsx:12:5 - Type error: Property "foo" does not exist.',
      '',
      'Failed to compile.',
    ].join('\n');
    const summary = summarizeBuildFailure(output);
    expect(summary).toContain('Type error');
    expect(summary).toContain('Failed to compile.');
    expect(summary).not.toContain('npm warn');
    expect(summary).not.toContain('> next build');
  });

  it('caps long output and reports what was dropped', () => {
    const output = Array.from({ length: 20 }, (_, i) => `error ${i}`).join('\n');
    const summary = summarizeBuildFailure(output, 5).split('\n');
    expect(summary).toHaveLength(6);
    expect(summary[5]).toContain('15 more line(s)');
  });

  it('handles empty output', () => {
    expect(summarizeBuildFailure('')).toBe('Build failed without output.');
  });
});
