/**
 * Token-saving compaction for long agent turns. Free tiers bill the *whole*
 * prompt against a per-minute token cap, so a 400-line build log repeated three
 * times is what actually runs a turn dry. Pure module: unit tested.
 */

/** Tool output cap. Longer output keeps its head and its tail, drops the middle. */
export const MAX_TOOL_OUTPUT_CHARS = 4_000;

export function compactToolOutput(output: string, limit = MAX_TOOL_OUTPUT_CHARS): string {
  if (output.length <= limit) return output;
  const headSize = Math.floor(limit * 0.4);
  const tailSize = limit - headSize;
  const head = output.slice(0, headSize);
  const tail = output.slice(-tailSize);
  const dropped = output.length - head.length - tail.length;
  return `${head}\n\n…[${dropped} karakter dipotong]…\n\n${tail}`;
}

export interface CompactableMessage {
  role: string;
  content: string;
  toolName?: string | null;
}

const READ_TOOLS = new Set(['read_file', 'list_files', 'search_files', 'repo_tree']);

/**
 * Drop duplicate reads of the same target, keeping the newest result. An agent
 * that re-reads a file after every edit otherwise carries every older copy.
 */
export function dedupeRepeatedReads<T extends CompactableMessage>(messages: T[]): T[] {
  const lastIndex = new Map<string, number>();
  messages.forEach((message, index) => {
    if (message.role !== 'tool' || !message.toolName || !READ_TOOLS.has(message.toolName)) return;
    const key = `${message.toolName}:${firstLine(message.content)}`;
    lastIndex.set(key, index);
  });

  return messages.filter((message, index) => {
    if (message.role !== 'tool' || !message.toolName || !READ_TOOLS.has(message.toolName)) return true;
    const key = `${message.toolName}:${firstLine(message.content)}`;
    return lastIndex.get(key) === index;
  });
}

function firstLine(content: string): string {
  return content.trim().slice(0, 120);
}

/** Compact a whole tool history in one pass: dedupe first, then truncate. */
export function compactToolHistory<T extends CompactableMessage>(messages: T[]): T[] {
  return dedupeRepeatedReads(messages).map((message) =>
    message.role === 'tool'
      ? { ...message, content: compactToolOutput(message.content) }
      : message,
  );
}
