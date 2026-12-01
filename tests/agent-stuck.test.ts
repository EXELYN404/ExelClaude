import { describe, expect, it } from 'vitest';
import { AgentEventLog } from '@/lib/agent/events';
import { detectStuck } from '@/lib/agent/stuck';

function repeat(log: AgentEventLog, tool: string, target: string, times: number, ok = true) {
  for (let i = 0; i < times; i += 1) {
    log.beginStep();
    log.action(tool, target);
    log.observation(tool, target, ok);
  }
}

describe('detectStuck', () => {
  it('stays quiet on a varied run', () => {
    const log = new AgentEventLog();
    repeat(log, 'read_file', 'a.ts', 1);
    repeat(log, 'read_file', 'b.ts', 1);
    repeat(log, 'list_files', '.', 2);
    expect(detectStuck(log.all()).isStuck).toBe(false);
  });

  it('flags a repeated listing with a listing-specific hint', () => {
    const log = new AgentEventLog();
    repeat(log, 'list_files', '.', 4);
    const result = detectStuck(log.all());
    expect(result.isStuck).toBe(true);
    expect(result.pattern).toBe('action_observation_loop');
    expect(result.hint).toContain('already in context');
  });

  it('flags a repeatedly failing call', () => {
    const log = new AgentEventLog();
    repeat(log, 'run_command', 'npm test', 4, false);
    const result = detectStuck(log.all());
    expect(result.isStuck).toBe(true);
    expect(result.pattern).toBe('action_error_loop');
  });

  it('flags an alternating pair', () => {
    const log = new AgentEventLog();
    for (let i = 0; i < 3; i += 1) {
      repeat(log, 'read_file', 'a.ts', 1);
      repeat(log, 'read_file', 'b.ts', 1);
    }
    const result = detectStuck(log.all());
    expect(result.isStuck).toBe(true);
    expect(result.pattern).toBe('alternating_pattern');
  });

  it('records touched files and restores a serialized log', () => {
    const log = new AgentEventLog();
    repeat(log, 'write_file', 'src/a.ts', 1);
    repeat(log, 'write_file', 'src/b.ts', 1);
    expect(log.filesTouched()).toEqual(['src/a.ts', 'src/b.ts']);
    const restored = AgentEventLog.restore(log.serialize());
    expect(restored?.filesTouched()).toEqual(['src/a.ts', 'src/b.ts']);
  });
});
