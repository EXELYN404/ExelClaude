/**
 * Free upstream models leak tool calls as text often enough to break the ReAct
 * loop: fenced JSON, XML wrappers, `{"tool": …}` instead of `{"name": …}`. This
 * normaliser turns every shape it recognises into one `{ tool, args }` record so
 * the loop can execute it exactly like a native call.
 */

export interface NormalizedToolCall {
  tool: string;
  args: Record<string, unknown>;
}

const FENCED_JSON = /```(?:json|tool_call|javascript|js)?\s*([\s\S]*?)```/gi;
const XML_WRAPPER = /<(tool_call|function_call)>([\s\S]*?)<\/\1>/gi;
const FUNCTION_ATTR = /<function(?:_call)?\s+name=["']([\w.-]+)["']\s*>([\s\S]*?)<\/function(?:_call)?>/gi;

function coerceArgs(value: unknown): Record<string, unknown> {
  if (value && typeof value === 'object' && !Array.isArray(value)) return value as Record<string, unknown>;
  if (typeof value === 'string') {
    try {
      const parsed = JSON.parse(value);
      return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : {};
    } catch {
      return {};
    }
  }
  return {};
}

function fromRecord(record: Record<string, unknown>, known: Set<string>): NormalizedToolCall | null {
  const name =
    (typeof record.name === 'string' && record.name) ||
    (typeof record.tool === 'string' && record.tool) ||
    (typeof record.tool_name === 'string' && record.tool_name) ||
    (typeof record.function === 'string' && record.function) ||
    null;
  if (!name || !known.has(name)) return null;

  const rawArgs = record.arguments ?? record.args ?? record.input ?? record.parameters ?? {};
  const args = coerceArgs(rawArgs);
  // `{"function": {"name": …, "arguments": …}}` (OpenAI's own envelope).
  const nested = record.function;
  if (nested && typeof nested === 'object') {
    const inner = nested as Record<string, unknown>;
    if (typeof inner.name === 'string' && known.has(inner.name)) {
      return { tool: inner.name, args: coerceArgs(inner.arguments ?? inner.parameters ?? inner.input) };
    }
  }
  return { tool: name, args };
}

/** Every tool call embedded in `text`, in the order they appear. */
export function extractToolCalls(text: string, knownTools: Iterable<string>): NormalizedToolCall[] {
  const known = new Set(knownTools);
  const found: NormalizedToolCall[] = [];
  const push = (call: NormalizedToolCall | null) => {
    if (call && !found.some((existing) => existing.tool === call.tool && JSON.stringify(existing.args) === JSON.stringify(call.args))) {
      found.push(call);
    }
  };

  for (const match of text.matchAll(XML_WRAPPER)) {
    push(parseJsonBlock(match[2], known));
  }
  for (const match of text.matchAll(FUNCTION_ATTR)) {
    push({ tool: match[1], args: coerceArgs(match[2]) });
  }
  for (const match of text.matchAll(FENCED_JSON)) {
    const body = match[1].trim();
    push(parseJsonBlock(body, known));
    for (const call of parseJsonLines(body, known)) push(call);
  }
  for (const call of parseJsonLines(text, known)) push(call);

  return found;
}

function parseJsonBlock(raw: string, known: Set<string>): NormalizedToolCall | null {
  const body = raw.trim();
  if (!body.startsWith('{') && !body.startsWith('[')) return null;
  try {
    const parsed = JSON.parse(body) as unknown;
    if (Array.isArray(parsed)) {
      for (const item of parsed) {
        const call = item && typeof item === 'object' ? fromRecord(item as Record<string, unknown>, known) : null;
        if (call) return call;
      }
      return null;
    }
    return parsed && typeof parsed === 'object' ? fromRecord(parsed as Record<string, unknown>, known) : null;
  } catch {
    return null;
  }
}

/** Every balanced `{…}` object in the text, nested ones included. */
function jsonObjects(text: string): string[] {
  const objects: string[] = [];
  for (let start = text.indexOf('{'); start !== -1; start = text.indexOf('{', start + 1)) {
    let depth = 0;
    let inString = false;
    let escaped = false;
    for (let index = start; index < text.length; index += 1) {
      const char = text[index];
      if (inString) {
        if (escaped) escaped = false;
        else if (char === '\\') escaped = true;
        else if (char === '"') inString = false;
        continue;
      }
      if (char === '"') inString = true;
      else if (char === '{') depth += 1;
      else if (char === '}') {
        depth -= 1;
        if (depth === 0) {
          objects.push(text.slice(start, index + 1));
          break;
        }
      }
    }
  }
  return objects;
}

function parseJsonLines(text: string, known: Set<string>): NormalizedToolCall[] {
  const calls: NormalizedToolCall[] = [];
  for (const object of jsonObjects(text)) {
    const call = parseJsonBlock(object, known);
    if (call) calls.push(call);
  }
  return calls;
}

/**
 * Native calls already ran through the SDK; this only cleans what the model
 * *said*. Returning the text without the leaked envelope keeps JSON walls out of
 * the chat while the structured calls are executed separately.
 */
export function stripToolCallText(text: string, knownTools: Iterable<string>): string {
  let cleaned = text;
  for (const match of text.matchAll(FENCED_JSON)) {
    if (parseJsonBlock(match[1], new Set(knownTools))) cleaned = cleaned.replace(match[0], '');
  }
  for (const match of text.matchAll(XML_WRAPPER)) {
    if (parseJsonBlock(match[2], new Set(knownTools))) cleaned = cleaned.replace(match[0], '');
  }
  return cleaned.replace(/\n{3,}/g, '\n\n').trim();
}
