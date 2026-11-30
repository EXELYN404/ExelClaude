/**
 * Cancellation contract for a run.
 *
 * The stop button must end the work server-side, not just the animation in the
 * browser: the registry aborts the in-flight model stream, the agent loop
 * refuses to start another step, and a late result must never overwrite the
 * `cancelled` status.
 */
export class RunCancelledError extends Error {
  constructor(message = 'Run cancelled by user') {
    super(message);
    this.name = 'RunCancelledError';
  }
}

export function isRunCancelled(error: unknown): boolean {
  return error instanceof RunCancelledError || (error instanceof Error && error.name === 'RunCancelledError');
}

/** Terminal status a run writes when it stops. */
export function terminalStatusFor(cancelled: boolean): 'cancelled' | 'completed' {
  return cancelled ? 'cancelled' : 'completed';
}

/**
 * A cancelled run keeps whatever it already streamed, but it must not persist a
 * partial answer as the final assistant message.
 */
export function shouldPersistFinalMessage(cancelled: boolean): boolean {
  return !cancelled;
}

/**
 * Notices a cancel that arrived on another serverless instance.
 *
 * `/stop` can be served by a different instance than the one running the agent,
 * so the in-memory registry is not enough: the run re-reads its request row and
 * flips `cancelled` itself. Returns the teardown.
 */
export function startCancelPoll(options: {
  requestId: string;
  lookup: (requestId: string) => Promise<string | null | undefined>;
  onCancelled: () => void;
  intervalMs?: number;
}): () => void {
  const timer = setInterval(() => {
    void options
      .lookup(options.requestId)
      .then((status) => {
        if (status === 'cancelled') options.onCancelled();
      })
      .catch(() => undefined);
  }, options.intervalMs ?? 1_500);
  // A live timer would keep the serverless function from settling.
  (timer as unknown as { unref?: () => void }).unref?.();
  return () => clearInterval(timer);
}
