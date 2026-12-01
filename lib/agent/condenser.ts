/**
 * Summarising condenser, the OpenHands `llm_summarizing_condenser` idea in one
 * file: when the transcript outgrows the budget, the older half is replaced by
 * a short model-written recap and the newest turns are kept verbatim.
 */

export interface CondensableMessage {
  role: string;
  content: unknown;
}

export const SUMMARY_TRIGGER_CHARS = 24_000;
export const SUMMARY_KEEP_TURNS = 8;

function textOf(message: CondensableMessage): string {
  return typeof message.content === 'string' ? message.content : JSON.stringify(message.content ?? '');
}

export function transcriptChars(messages: readonly CondensableMessage[]): number {
  return messages.reduce((total, message) => total + textOf(message).length, 0);
}

export function shouldSummarize(
  messages: readonly CondensableMessage[],
  trigger = SUMMARY_TRIGGER_CHARS,
): boolean {
  return messages.length > SUMMARY_KEEP_TURNS && transcriptChars(messages) > trigger;
}

export function splitForSummary(
  messages: readonly CondensableMessage[],
  keep = SUMMARY_KEEP_TURNS,
): { older: CondensableMessage[]; recent: CondensableMessage[] } {
  const body = messages.filter((message) => message.role !== 'system');
  const cut = Math.max(0, body.length - keep);
  return { older: body.slice(0, cut), recent: body.slice(cut) };
}

export function buildSummarizationPrompt(older: readonly CondensableMessage[]): string {
  const transcript = older
    .map((message) => `${message.role.toUpperCase()}: ${textOf(message).slice(0, 1_500)}`)
    .join('\n\n');
  return [
    'Ringkas percakapan berikut menjadi catatan kerja maksimal 12 baris.',
    'Pertahankan: keputusan yang sudah diambil, file yang sudah dibuat/diubah,',
    'perintah yang gagal beserta sebabnya, dan langkah berikutnya yang tertunda.',
    'Jangan menambah opini. Jangan mengulang isi file mentah.',
    '',
    transcript,
  ].join('\n');
}

export function applySummary(
  messages: readonly CondensableMessage[],
  summary: string,
  keep = SUMMARY_KEEP_TURNS,
): CondensableMessage[] {
  const trimmed = summary.trim();
  if (!trimmed) return [...messages];
  const systems = messages.filter((message) => message.role === 'system');
  const { recent } = splitForSummary(messages, keep);
  return [...systems, { role: 'system', content: `Catatan kerja sejauh ini:\n${trimmed}` }, ...recent];
}
