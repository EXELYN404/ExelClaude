/**
 * Small talk must never start a build. On a greeting the agent used to run
 * `npm run build` on a project with nothing to build, collect exit 254, and
 * retry the same command — six steps and a "build failed" card for a "halo".
 */

const GREETING =
  /^(halo|hallo|hai|hi|hello|hey|yo|selamat (pagi|siang|sore|malam)|assalamualaikum|salam|pagi|siang|sore|malam|tes|test|ping|p|makasih|terima kasih|thanks|thank you|thx|ok|oke|okay|siap|mantap|good (morning|afternoon|evening))\b/i;
const SOCIAL_QUESTION =
  /^(apa kabar|gimana kabar|how are you|who are you|siapa kamu|kamu siapa|nama kamu|what can you do|bisa apa)\b/i;
const WORK_SIGNAL =
  /(buat|bikin|tambah|tambahkan|ubah|perbaiki|fix|hapus|deploy|commit|push|pull|jalankan|run|build|test|install|refactor|migrate|gambar|image|logo|poster|error|bug|halaman|page|component|komponen|api|database|schema|css|tailwind|kode|code|file|project|proyek)/i;

/**
 * True when the message is only a greeting or a "who are you" question.
 *
 * The server appends operating directives after a blank gap
 * (`"halo  Do not modify code, only answer…"`), so only the user's ask is
 * classified — otherwise every greeting looks like an 80-character task.
 */
export function isConversationalTurn(message: string | null | undefined): boolean {
  const text = (message ?? '').trim();
  if (!text) return false;
  const ask = text.split(/\s{2,}/)[0].trim();
  if (!ask) return false;
  // A long ask carries context that may include a real request.
  if (ask.length > 80) return false;
  if (WORK_SIGNAL.test(ask)) return false;
  return GREETING.test(ask) || SOCIAL_QUESTION.test(ask);
}

/**
 * Guard against a model that repeats one failing command: the third identical
 * attempt is refused with an instruction to change approach.
 */
export const MAX_IDENTICAL_COMMANDS = 2;

export function isRepeatedCommand(command: string, history: string[]): boolean {
  const normalized = command.trim().replace(/\s+/g, ' ');
  return history.filter((entry) => entry.trim().replace(/\s+/g, ' ') === normalized).length >= MAX_IDENTICAL_COMMANDS;
}

/** A build ask: the turn must leave files behind or it did nothing. */
const BUILD_ASK =
  /(buat|bikin|bangun|generate|create|build|tulis|write|implement|kerjakan|susun)\b/i;

export function looksLikeBuildRequest(message: string | null | undefined): boolean {
  const text = (message ?? '').trim();
  if (!text) return false;
  const ask = text.split(/\s{2,}/)[0].trim();
  return BUILD_ASK.test(ask) || BUILD_ASK.test(text.slice(0, 200));
}
