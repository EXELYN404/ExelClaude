/**
 * GitHub state as the agent sees it. Without this block the model happily says
 * "your repository is ready" while nothing was ever created.
 */
export interface GithubState {
  connected: boolean;
  login: string | null;
  owner: string | null;
  repo: string | null;
  branch: string | null;
}

const NO_INVENTION =
  'Fakta repository HANYA boleh diambil dari blok ini. Jangan pernah menyebut nama repo, owner, atau branch ' +
  'yang tidak tertulis di sini, dan jangan mengaku sudah membaca isi repo atau menjalankan git/ls.';

export function buildGithubContext(state: GithubState): string {
  if (!state.connected) {
    return [
      '## GitHub',
      'GitHub belum terhubung untuk akun ini, jadi project ini tidak tertaut ke repository mana pun.',
      'Kalau pengguna bertanya repo mana yang dipakai, jawab bahwa belum ada repo yang tertaut dan tawarkan untuk menghubungkan GitHub.',
      'Jangan mengaku sudah membuat atau mengirim ke repository.',
      NO_INVENTION,
    ].join('\n');
  }

  if (!state.repo || !state.owner) {
    return [
      '## GitHub',
      `GitHub terhubung sebagai @${state.login ?? 'pengguna'}, tetapi project ini BELUM punya repository.`,
      'Aturan:',
      '1. Jangan pernah bilang repository sudah dibuat sebelum tool `create_repo` benar-benar berhasil.',
      '2. Sebelum melanjutkan pekerjaan besar, tawarkan pilihan ke pengguna: (a) buat repository baru sekarang, atau (b) tetap di workspace lokal.',
      '3. Kalau pengguna setuju atau meminta repo baru, langsung panggil `create_repo` dengan nama repo yang masuk akal (slug huruf kecil dan tanda hubung). Tool itu yang membuat repo, mengisi commit awal, dan menautkannya ke project.',
      '4. Setelah `create_repo` sukses, sebutkan URL repo yang dikembalikan tool.',
      NO_INVENTION,
    ].join('\n');
  }

  return [
    '## GitHub',
    `Repository: ${state.owner}/${state.repo}${state.branch ? ` (branch ${state.branch})` : ''}.`,
    'Gunakan `github_push` untuk commit/push perubahan. Jangan memanggil `create_repo` lagi kecuali pengguna meminta repository baru yang berbeda.',
    NO_INVENTION,
  ].join('\n');
}

/** Suggests a repo slug from the project name, e.g. "Landing Page" -> "landing-page". */
export function suggestRepoName(projectName: string): string {
  const slug = projectName
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 90);
  return slug || 'exelyn-project';
}
