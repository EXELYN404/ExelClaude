/**
 * Editorial greeting copy.
 *
 * Copy lives here instead of `dictionaries.ts` because the greeting is a
 * rotating pool, not a UI label: each state × day-part has its own set, plus a
 * shared set so the same line never shows twice in a row. `{name}` and `{repo}`
 * are the only placeholders.
 */

import type { Locale } from './dictionaries';

export type DayPart = 'morning' | 'midday' | 'afternoon' | 'evening' | 'lateNight' | 'weekend';
export type GreetingState = 'guest' | 'new' | 'returning' | 'repo';

export function dayPartFor(date: Date): DayPart {
  const day = date.getDay();
  if (day === 0 || day === 6) return 'weekend';
  const hour = date.getHours();
  if (hour >= 5 && hour < 11) return 'morning';
  if (hour >= 11 && hour < 14) return 'midday';
  if (hour >= 14 && hour < 18) return 'afternoon';
  if (hour >= 18 && hour < 22) return 'evening';
  return 'lateNight';
}

type Pool = Record<DayPart, string[]>;

const SHARED: Record<Locale, Record<GreetingState, string[]>> = {
  en: {
    guest: [
      'Describe an app and watch it take shape, {name}.',
      'A blank canvas, no sign-in needed. What are we building?',
      'Start with a sentence — the workspace takes it from there.',
      'Every project here began as one line of plain English.',
      'Bring an idea. Leave with something running.',
      'No setup, no boilerplate. Just the thing you want to exist.',
    ],
    new: [
      'Your workspace is empty in the best way, {name}.',
      'First build of the workspace — what should it be?',
      'One prompt is enough to have something running.',
      'Nothing here yet. That is the easy part to fix.',
      'Let’s put the first project in the sidebar.',
      'Say what you need and we will start piecing it together.',
    ],
    returning: [
      'Picking up where we left off, {name}?',
      'The workspace is warm. What is next?',
      'Tell me what should change and I will work through it.',
      'Ready when you are, {name}.',
      'What are we refining first?',
      'One clear instruction and we move.',
    ],
    repo: [
      'What are we changing in {repo}, {name}?',
      '{repo} is connected — the next commit starts here.',
      'Ready to push something new to {repo}?',
      'Your repository is in view. Where do we cut in?',
      'Any part of {repo} you want reworked, {name}?',
      'Describe the change and I will open it against {repo}.',
    ],
  },
  id: {
    guest: [
      'Jelaskan aplikasinya, {name}. Sisanya kami kerjakan.',
      'Kanvas kosong, tanpa perlu masuk. Kita bangun apa?',
      'Mulai dari satu kalimat — workspace melanjutkannya.',
      'Setiap proyek di sini dimulai dari satu baris bahasa sehari-hari.',
      'Bawa idenya. Pulang dengan sesuatu yang berjalan.',
      'Tanpa setup, tanpa boilerplate. Langsung ke yang ingin kamu buat.',
    ],
    new: [
      'Workspace-nya masih kosong, dan itu bagian yang paling mudah, {name}.',
      'Build pertama di workspace ini — mau bikin apa?',
      'Satu prompt cukup untuk punya sesuatu yang berjalan.',
      'Belum ada apa-apa di sini. Tinggal satu kalimat untuk mengubahnya.',
      'Mari taruh proyek pertama di sidebar.',
      'Sebutkan kebutuhannya, kita susun pelan-pelan.',
    ],
    returning: [
      'Lanjut dari yang tadi, {name}?',
      'Workspace sudah hangat. Apa selanjutnya?',
      'Sebutkan yang perlu diubah, aku kerjakan.',
      'Siap kapan pun kamu siap, {name}.',
      'Kita rapikan bagian mana dulu?',
      'Satu instruksi jelas, kita jalan.',
    ],
    repo: [
      'Apa yang kita ubah di {repo}, {name}?',
      '{repo} tersambung — commit berikutnya mulai dari sini.',
      'Siap dorong perubahan baru ke {repo}?',
      'Repositorinya sudah terlihat. Mulai dari bagian mana?',
      'Ada bagian {repo} yang ingin dirombak, {name}?',
      'Jelaskan perubahannya, aku buka langsung ke {repo}.',
    ],
  },
};

const BY_PART: Record<Locale, Record<GreetingState, Pool>> = {
  en: {
    guest: {
      morning: ['Morning light, blank canvas. What are we building?'],
      midday: ['Midday is a good time to start something small and real.'],
      afternoon: ['Afternoon momentum. What should exist by the end of it?'],
      evening: ['Evening builds have a certain clarity. What is it tonight?'],
      lateNight: ['The quiet hours are good for starting. What are we making?'],
      weekend: ['A weekend canvas. No deadline, no excuses.'],
    },
    new: {
      morning: ['Good morning, {name}. What is the first thing we build?', 'Morning, {name}. Give me a first brief.'],
      midday: ['Midday, {name}. Ready to start the first project?', 'Half the day left, {name} — enough for a first build.'],
      afternoon: ['Afternoon, {name}. What is project one?', 'Let’s get the first app in motion, {name}.'],
      evening: ['Evening, {name}. What should exist by tonight?', 'Tonight’s a good slot for a first build, {name}.'],
      lateNight: ['Late night, {name}? Let’s make the first build count.', 'Still up, {name}. One idea, then we start.'],
      weekend: ['Weekend session, {name}. What are we making?', 'A calm Saturday is a fine time to start, {name}.'],
    },
    returning: {
      morning: ['Good morning, {name}. What problem do we solve first?', 'Morning, {name}. Where do we start today?'],
      midday: ['Midday, {name}. What is the next change?', 'Half the day in, {name}. What do we push forward?'],
      afternoon: ['Afternoon, {name}. Which part gets your attention?', 'Back at it, {name}. What are we improving?'],
      evening: ['Evening, {name}. What do we refine tonight?', 'Good to see you, {name}. Next move?'],
      lateNight: ['Late session, {name}. What are we shipping?', 'The quiet hours are yours, {name}. What should we build?'],
      weekend: ['Weekend focus, {name}. What are we improving?', 'A weekend at the keyboard, {name}? Let’s make progress.'],
    },
    repo: {
      morning: ['Morning, {name}. What changes in {repo} today?'],
      midday: ['Midday, {name}. Which part of {repo} do we touch?'],
      afternoon: ['Afternoon, {name}. Something to fix in {repo}?'],
      evening: ['Evening, {name}. What goes into {repo} tonight?'],
      lateNight: ['Late night, {name}. A small commit to {repo}?'],
      weekend: ['Weekend pass over {repo}, {name}? What changes?'],
    },
  },
  id: {
    guest: {
      morning: ['Pagi yang terang, kanvas kosong. Kita bangun apa?'],
      midday: ['Siang masih cukup untuk mulai sesuatu yang kecil tapi nyata.'],
      afternoon: ['Sore yang produktif. Mau ada apa sebelum hari berakhir?'],
      evening: ['Build malam biasanya lebih jernih. Malam ini apa?'],
      lateNight: ['Jam tenang cocok untuk memulai. Kita bikin apa?'],
      weekend: ['Akhir pekan, kanvas kosong, tanpa tenggat.'],
    },
    new: {
      morning: ['Pagi, {name}. Apa yang pertama kita bangun?', 'Selamat pagi, {name}. Kasih brief pertama.'],
      midday: ['Siang, {name}. Siap mulai proyek pertama?', 'Sisa setengah hari, {name} — cukup untuk build pertama.'],
      afternoon: ['Sore, {name}. Proyek pertamanya apa?', 'Mari gerakkan aplikasi pertama, {name}.'],
      evening: ['Malam, {name}. Mau ada apa sebelum tidur?', 'Malam ini waktu yang pas untuk build pertama, {name}.'],
      lateNight: ['Masih bangun, {name}? Mari buat build pertama ini berarti.', 'Malam sudah larut, {name}. Satu ide, lalu kita mulai.'],
      weekend: ['Sesi akhir pekan, {name}. Kita bikin apa?', 'Sabtu yang tenang waktu yang bagus untuk mulai, {name}.'],
    },
    returning: {
      morning: ['Pagi, {name}. Masalah apa yang kita selesaikan dulu?', 'Selamat pagi, {name}. Mulai dari mana hari ini?'],
      midday: ['Siang, {name}. Perubahan berikutnya apa?', 'Setengah hari terlewati, {name}. Kita dorong apa?'],
      afternoon: ['Sore, {name}. Bagian mana yang kamu perhatikan?', 'Kembali lagi, {name}. Kita perbaiki apa?'],
      evening: ['Malam, {name}. Kita rapikan apa malam ini?', 'Senang kamu kembali, {name}. Langkah berikutnya?'],
      lateNight: ['Sesi larut, {name}. Kita rilis apa?', 'Jam tenang ini milikmu, {name}. Mau bangun apa?'],
      weekend: ['Fokus akhir pekan, {name}. Kita tingkatkan apa?', 'Akhir pekan di depan keyboard, {name}? Mari maju.'],
    },
    repo: {
      morning: ['Pagi, {name}. Apa yang berubah di {repo} hari ini?'],
      midday: ['Siang, {name}. Bagian {repo} mana yang kita sentuh?'],
      afternoon: ['Sore, {name}. Ada yang perlu diperbaiki di {repo}?'],
      evening: ['Malam, {name}. Apa yang masuk ke {repo} malam ini?'],
      lateNight: ['Larut malam, {name}. Commit kecil ke {repo}?'],
      weekend: ['Akhir pekan menyisir {repo}, {name}? Apa yang diubah?'],
    },
  },
};

export interface GreetingContext {
  locale: Locale;
  state: GreetingState;
  part: DayPart;
  name: string;
  repo: string | null;
}

function fill(template: string, context: GreetingContext): string {
  return template
    .replace(/\{name\}/g, context.name)
    .replace(/\{repo\}/g, context.repo ?? (context.locale === 'id' ? 'repositori ini' : 'the repository'));
}

/** Every candidate line for the current context, in a stable order. */
export function greetingPool(context: GreetingContext): string[] {
  const partPool = [...BY_PART[context.locale][context.state][context.part]];
  const shared = SHARED[context.locale][context.state];
  // Repo lines without a repository name read oddly, so they are skipped when
  // the workspace is not connected to GitHub.
  const usableShared = context.state === 'repo' && !context.repo ? [] : shared;
  return [...partPool, ...usableShared].map((line) => fill(line, context));
}
