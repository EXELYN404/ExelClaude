/**
 * Parsing rules for agent-issued shell commands in the browser runtime.
 *
 * WebContainer spawns a binary directly, so `npm run build && echo ok` would
 * hand "&&" to npm as an argument. Anything that needs shell semantics is
 * routed through `jsh -c` instead.
 */
const SHELL_OPERATORS = /[|&;<>()$`*?~]/;
const ARGUMENT = /(?:[^\s"']+|"[^"]*"|'[^']*')+/g;

export function needsShell(command: string): boolean {
  return SHELL_OPERATORS.test(command);
}

/** Splits a simple command into a binary and its arguments. */
export function splitCommand(command: string): string[] {
  return (command.match(ARGUMENT) ?? []).map((part) => part.replace(/^["']|["']$/g, ''));
}
