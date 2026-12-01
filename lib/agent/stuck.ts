/**
 * Ported from OpenHands' StuckDetector: the same four patterns and thresholds,
 * so a run that repeats `list_files` or loops on a failing command is stopped
 * with a hint instead of burning the whole turn.
 */

import type { AgentEvent } from './events';

export interface StuckThresholds {
  actionObservation: number;
  actionError: number;
  monologue: number;
  alternating: number;
}

export const STUCK_THRESHOLDS: StuckThresholds = {
  actionObservation: 4,
  actionError: 4,
  monologue: 4,
  alternating: 6,
};

export type StuckPattern =
  | 'action_observation_loop'
  | 'action_error_loop'
  | 'monologue'
  | 'alternating_pattern';

export interface StuckResult {
  isStuck: boolean;
  pattern?: StuckPattern;
  repetitions?: number;
  hint?: string;
}

/** Collapse the log into `tool:target|ok` pairs in step order. */
function pairs(events: readonly AgentEvent[]): string[] {
  const out: string[] = [];
  for (let i = 0; i + 1 < events.length; i += 1) {
    const action = events[i];
    const observation = events[i + 1];
    if (action.kind !== 'action' || observation.kind !== 'observation') continue;
    if (action.signature !== observation.signature) continue;
    out.push(`${action.signature}|${observation.ok ? 'ok' : 'err'}`);
  }
  return out;
}

function trailingRepeats(values: string[]): { value: string; count: number } {
  const last = values.at(-1);
  if (!last) return { value: '', count: 0 };
  let count = 0;
  for (let i = values.length - 1; i >= 0 && values[i] === last; i -= 1) count += 1;
  return { value: last, count };
}

export function detectStuck(
  events: readonly AgentEvent[],
  thresholds: StuckThresholds = STUCK_THRESHOLDS,
): StuckResult {
  const list = pairs(events);
  const { value, count } = trailingRepeats(list);

  if (count >= thresholds.actionError && value.endsWith('|err')) {
    return {
      isStuck: true,
      pattern: 'action_error_loop',
      repetitions: count,
      hint: 'The same call keeps failing. Change the approach instead of retrying it.',
    };
  }

  if (count >= thresholds.actionObservation && value.endsWith('|ok')) {
    const tool = value.split('|')[0].split(':')[0];
    return {
      isStuck: true,
      pattern: 'action_observation_loop',
      repetitions: count,
      hint:
        tool === 'list_files'
          ? 'This listing is already in context. Use it and move on to editing.'
          : 'The same call keeps returning the same result. Use what is already in context.',
    };
  }

  if (list.length >= thresholds.alternating) {
    const window = list.slice(-thresholds.alternating);
    const alternates = window.every((entry, index) =>
      index < 2 ? true : entry === window[index - 2],
    );
    if (alternates && new Set(window).size === 2) {
      return {
        isStuck: true,
        pattern: 'alternating_pattern',
        repetitions: thresholds.alternating,
        hint: 'Two calls are alternating without progress. Consolidate them into one decisive step.',
      };
    }
  }

  const actionsSinceMessage = (() => {
    let seen = 0;
    for (let i = events.length - 1; i >= 0; i -= 1) {
      const event = events[i];
      if (event.kind === 'message') break;
      if (event.kind === 'action') seen += 1;
    }
    return seen;
  })();

  if (actionsSinceMessage >= thresholds.monologue) {
    return {
      isStuck: true,
      pattern: 'monologue',
      repetitions: actionsSinceMessage,
      hint: 'Report what was done and what is left before taking another action.',
    };
  }

  return { isStuck: false };
}
