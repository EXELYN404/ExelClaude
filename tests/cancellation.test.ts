import { describe, expect, it, vi } from 'vitest';

import {
  RunCancelledError,
  isRunCancelled,
  shouldPersistFinalMessage,
  startCancelPoll,
  terminalStatusFor,
} from '@/lib/agent/cancellation';
import { activeRunRegistry } from '@/lib/services/cli/run-registry';

describe('cancellation contract', () => {
  it('treats a RunCancelledError as a cancel, not a failure', () => {
    expect(isRunCancelled(new RunCancelledError())).toBe(true);
    expect(isRunCancelled(new Error('boom'))).toBe(false);
    expect(isRunCancelled(undefined)).toBe(false);
  });

  it('keeps the name across a serialisation round trip', () => {
    const clone = Object.assign(new Error('x'), { name: 'RunCancelledError' });
    expect(isRunCancelled(clone)).toBe(true);
  });

  it('writes "cancelled" as the terminal status', () => {
    expect(terminalStatusFor(true)).toBe('cancelled');
    expect(terminalStatusFor(false)).toBe('completed');
  });

  it('never persists a partial answer as the final message', () => {
    expect(shouldPersistFinalMessage(true)).toBe(false);
    expect(shouldPersistFinalMessage(false)).toBe(true);
  });
});

describe('active run registry', () => {
  it('calls the run cancel hook so the server stops, not just the UI', () => {
    const cancel = vi.fn();
    const handle = activeRunRegistry.register('p-cancel', 'agent', cancel, 'req-1');

    const result = activeRunRegistry.stop('p-cancel');

    expect(cancel).toHaveBeenCalledTimes(1);
    expect(result).toMatchObject({ stopped: true, requestId: 'req-1' });
    expect(handle.isAborted()).toBe(true);
    handle.unregister();
  });

  it('is idempotent when the user clicks stop twice', () => {
    const cancel = vi.fn();
    const handle = activeRunRegistry.register('p-twice', 'agent', cancel, 'req-2');

    activeRunRegistry.stop('p-twice');
    activeRunRegistry.stop('p-twice');

    expect(cancel).toHaveBeenCalledTimes(2);
    handle.unregister();
    expect(activeRunRegistry.isRunning('p-twice')).toBe(false);
  });

  it('cannot stop a run of another project', () => {
    const cancel = vi.fn();
    const handle = activeRunRegistry.register('p-owner', 'agent', cancel, 'req-3');

    expect(activeRunRegistry.stop('p-other')).toEqual({ stopped: false });
    expect(cancel).not.toHaveBeenCalled();
    expect(handle.isAborted()).toBe(false);
    handle.unregister();
  });

  it('ignores a stop that arrives after the run finished', () => {
    const cancel = vi.fn();
    const handle = activeRunRegistry.register('p-race', 'agent', cancel, 'req-4');

    handle.unregister();
    expect(activeRunRegistry.stop('p-race')).toEqual({ stopped: false });
    expect(cancel).not.toHaveBeenCalled();
  });

  it('keeps the newest run when a stale handle unregisters', () => {
    const first = activeRunRegistry.register('p-restart', 'agent', vi.fn(), 'req-5');
    const second = activeRunRegistry.register('p-restart', 'agent', vi.fn(), 'req-6');

    first.unregister();

    expect(activeRunRegistry.getActive('p-restart')?.requestId).toBe('req-6');
    second.unregister();
    expect(activeRunRegistry.getActive('p-restart')).toBeNull();
  });
});

describe('cross-instance cancel poll', () => {
  it('fires when another instance marked the request cancelled', async () => {
    vi.useFakeTimers();
    const onCancelled = vi.fn();
    const stop = startCancelPoll({
      requestId: 'req-x',
      lookup: async () => 'cancelled',
      onCancelled,
      intervalMs: 10,
    });

    await vi.advanceTimersByTimeAsync(25);
    stop();
    vi.useRealTimers();

    expect(onCancelled).toHaveBeenCalled();
  });

  it('keeps the run alive while the row is still running', async () => {
    vi.useFakeTimers();
    const onCancelled = vi.fn();
    const stop = startCancelPoll({
      requestId: 'req-y',
      lookup: async () => 'processing',
      onCancelled,
      intervalMs: 10,
    });

    await vi.advanceTimersByTimeAsync(50);
    stop();
    vi.useRealTimers();

    expect(onCancelled).not.toHaveBeenCalled();
  });

  it('survives a lookup failure instead of killing the run', async () => {
    vi.useFakeTimers();
    const onCancelled = vi.fn();
    const stop = startCancelPoll({
      requestId: 'req-z',
      lookup: async () => {
        throw new Error('db down');
      },
      onCancelled,
      intervalMs: 10,
    });

    await vi.advanceTimersByTimeAsync(30);
    stop();
    vi.useRealTimers();

    expect(onCancelled).not.toHaveBeenCalled();
  });

  it('stops polling after teardown', async () => {
    vi.useFakeTimers();
    const lookup = vi.fn(async () => 'processing');
    const stop = startCancelPoll({ requestId: 'req-w', lookup, onCancelled: () => {}, intervalMs: 10 });

    await vi.advanceTimersByTimeAsync(25);
    stop();
    const callsAtStop = lookup.mock.calls.length;
    await vi.advanceTimersByTimeAsync(50);
    vi.useRealTimers();

    expect(lookup.mock.calls.length).toBe(callsAtStop);
  });
});
