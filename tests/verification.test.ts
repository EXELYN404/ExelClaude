import { describe, expect, it } from 'vitest';
import { TurnVerification, isVerificationCommand } from '@/lib/agent/verification';

describe('verification commands', () => {
  it('recognises build and type-check invocations', () => {
    expect(isVerificationCommand('npm run build')).toBe(true);
    expect(isVerificationCommand('npx tsc --noEmit')).toBe(true);
    expect(isVerificationCommand('npm run lint')).toBe(true);
    expect(isVerificationCommand('npm test')).toBe(true);
    expect(isVerificationCommand('ls -la')).toBe(false);
    expect(isVerificationCommand('cat tsconfig.json')).toBe(false);
  });
});

describe('TurnVerification gate', () => {
  it('lets a turn with no edits finish', () => {
    expect(new TurnVerification().gate()).toBeNull();
  });

  it('refuses finish after an edit until a check passes', () => {
    const tracker = new TurnVerification();
    tracker.noteWrite();
    expect(tracker.gate()).toContain('VERIFICATION_REQUIRED');

    tracker.noteCommand('npm run build', 1, 'error TS2322: type mismatch');
    const refusal = tracker.gate();
    expect(refusal).toContain('VERIFICATION_REQUIRED');
    expect(refusal).toContain('error TS2322');

    tracker.noteCommand('npm run build', 0, 'compiled successfully');
    expect(tracker.gate()).toBeNull();
  });

  it('requires a new check after a later edit', () => {
    const tracker = new TurnVerification();
    tracker.noteWrite();
    tracker.noteCommand('npx tsc --noEmit', 0, 'ok');
    expect(tracker.gate()).toBeNull();

    tracker.noteWrite();
    expect(tracker.gate()).toContain('VERIFICATION_REQUIRED');
  });

  it('stops refusing after three attempts so a turn cannot hang', () => {
    const tracker = new TurnVerification();
    tracker.noteWrite();
    tracker.gate();
    tracker.gate();
    tracker.gate();
    expect(tracker.gate()).toBeNull();
  });

  it('ignores non-verification commands', () => {
    const tracker = new TurnVerification();
    tracker.noteWrite();
    expect(tracker.noteCommand('ls', 0, '')).toBeNull();
    expect(tracker.gate()).toContain('VERIFICATION_REQUIRED');
  });
});
