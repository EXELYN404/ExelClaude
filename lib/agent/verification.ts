/**
 * Deterministic verification gate for agent turns.
 *
 * A turn that edited code is not allowed to report success until a build/type
 * check has run *after* the last edit. The model can still finish on its own —
 * the gate only refuses the `finish` call and hands back the failing output, so
 * the loop continues and the agent fixes what it broke.
 */

export const VERIFICATION_GATE_MARKER = 'VERIFICATION_REQUIRED';

const VERIFICATION_COMMAND =
  /(^|[\s;&|])(npx?\s+tsc|tsc\b|next\s+build|npm\s+run\s+(build|typecheck|type-check|lint|test)|npm\s+test|vitest\b|jest\b|eslint\b)/i;

export function isVerificationCommand(command: string): boolean {
  return VERIFICATION_COMMAND.test(command.trim());
}

export interface VerificationRun {
  command: string;
  exitCode: number;
  output: string;
  /** Number of edits at the time of the run; a later edit invalidates it. */
  editSeq: number;
}

const MAX_GATE_REFUSALS = 3;
const SUMMARY_LIMIT = 2_500;

export class TurnVerification {
  private editSeq = 0;
  private runs: VerificationRun[] = [];
  private refusals = 0;

  /** Called for every tool that changed the workspace. */
  noteWrite(): void {
    this.editSeq += 1;
  }

  hasEdits(): boolean {
    return this.editSeq > 0;
  }

  /** Records the outcome when the command actually was a build/type check. */
  noteCommand(command: string, exitCode: number, output: string): VerificationRun | null {
    if (!isVerificationCommand(command)) return null;
    const run: VerificationRun = {
      command,
      exitCode,
      output: output.slice(0, SUMMARY_LIMIT),
      editSeq: this.editSeq,
    };
    this.runs.push(run);
    return run;
  }

  get latest(): VerificationRun | null {
    return this.runs.length > 0 ? this.runs[this.runs.length - 1] : null;
  }

  /** `null` lets the turn finish; a string is fed back to the model instead. */
  gate(): string | null {
    if (!this.hasEdits()) return null;
    if (this.refusals >= MAX_GATE_REFUSALS) return null;

    const latest = this.latest;
    // A passing run only counts while it is the newest one: any later edit
    // bumps `editSeq` and makes the old result stale again.
    if (latest && latest.exitCode === 0 && latest.editSeq === this.editSeq) return null;

    this.refusals += 1;
    const detail = latest
      ? `The last check (\`${latest.command}\`) failed:\n${latest.output}`
      : 'No build or type check has run since the files changed.';

    return [
      `${VERIFICATION_GATE_MARKER}: do not finish yet.`,
      detail,
      'Run the project check with run_command (`npm run build`, or `npx tsc --noEmit` when there is no build script), read the errors, fix the code, and run it again until it passes.',
      'Then call finish with a summary that states the verification result.',
    ].join('\n');
  }
}
