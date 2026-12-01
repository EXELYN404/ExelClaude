/**
 * Append-only agent event log, modelled on OpenHands' `Action -> Observation`
 * stream: every tool call and its result are recorded with a stable signature
 * so the loop can look back instead of restarting from the first step.
 */

export type AgentEventKind = 'action' | 'observation' | 'message';

export interface AgentEvent {
  id: string;
  step: number;
  kind: AgentEventKind;
  tool: string;
  /** Stable identity of the call, e.g. `read_file:src/app.tsx`. */
  signature: string;
  ok: boolean;
  at: number;
}

export interface SerializedEventLog {
  nextId: number;
  events: AgentEvent[];
}

export function signatureOf(tool: string, target?: unknown): string {
  const raw = typeof target === 'string' ? target.trim() : '';
  return raw ? `${tool}:${raw}` : tool;
}

export class AgentEventLog {
  private events: AgentEvent[] = [];
  private nextId = 1;
  private step = 0;

  constructor(seed?: SerializedEventLog) {
    if (seed) {
      this.events = [...seed.events];
      this.nextId = seed.nextId;
      this.step = seed.events.reduce((max, event) => Math.max(max, event.step), 0);
    }
  }

  beginStep(): number {
    this.step += 1;
    return this.step;
  }

  record(kind: AgentEventKind, tool: string, signature: string, ok = true): AgentEvent {
    const event: AgentEvent = {
      id: `evt_${this.nextId++}`,
      step: this.step,
      kind,
      tool,
      signature,
      ok,
      at: Date.now(),
    };
    this.events.push(event);
    return event;
  }

  action(tool: string, target?: unknown): AgentEvent {
    return this.record('action', tool, signatureOf(tool, target));
  }

  observation(tool: string, target: unknown, ok: boolean): AgentEvent {
    return this.record('observation', tool, signatureOf(tool, target), ok);
  }

  message(ok = true): AgentEvent {
    return this.record('message', 'message', 'message', ok);
  }

  all(): readonly AgentEvent[] {
    return this.events;
  }

  tail(size: number): AgentEvent[] {
    return this.events.slice(-size);
  }

  /** Files the run has already written, newest last. */
  filesTouched(): string[] {
    const seen = new Set<string>();
    for (const event of this.events) {
      if (event.kind !== 'action' || event.tool !== 'write_file') continue;
      const path = event.signature.slice('write_file:'.length);
      if (path) seen.add(path);
    }
    return [...seen];
  }

  serialize(): SerializedEventLog {
    return { nextId: this.nextId, events: this.events };
  }

  static restore(raw: unknown): AgentEventLog | null {
    if (!raw || typeof raw !== 'object') return null;
    const candidate = raw as Partial<SerializedEventLog>;
    if (!Array.isArray(candidate.events)) return null;
    return new AgentEventLog({
      nextId: typeof candidate.nextId === 'number' ? candidate.nextId : candidate.events.length + 1,
      events: candidate.events as AgentEvent[],
    });
  }
}
