# RECOVERY — kalau sandbox OpenHands mati

Sandbox bisa mati kapan saja (runtime di-recycle, terminal hilang, halaman jadi
"Sandbox tidak lagi tersedia"). Yang hilang saat itu hanya **isi sandbox**:
`node_modules`, dev server, dan file yang belum di-commit. Semua yang sudah
di-push ke GitHub tetap ada.

## Di mana semua hal penting berada

| Hal | Lokasi | Catatan |
|---|---|---|
| Kode | `github.com/EXELYN404/ExelClaude` branch `main` | sumber kebenaran |
| Production | https://exelyn-ai.vercel.app | project Vercel `exelyn-ai` (scope `exelynbooks-2481`) |
| Database + Auth | Supabase project (lihat `DATABASE_URL` di `.env.local`) | migrasi ada di `prisma/migrations` |
| Env server | Vercel → Project → Settings → Environment Variables | salinan kerja: `.env.local` (tidak pernah di-commit) |
| Token Vercel | https://vercel.com/account/tokens | simpan sebagai secret OpenHands `VERCEL_TOKEN` |

`.env.local` **tidak** ikut ter-upload ke Vercel dan tidak ada di git. Kalau
sandbox hilang, ambil ulang dari dashboard Vercel (atau `vercel env pull`).

## Perintah cepat (sudah ada di repo)

```bash
npm ci                 # install + prisma generate (postinstall)
npm run doctor         # laporan: node, deps, env, migrasi DB, git, dev server, prod
npm run dev:bg         # dev server di port 12000 (nohup, log /tmp/dev-12000.log)
npm run dev:status     # cek server + /login
npm run dev:stop       # matikan (ikut proses anaknya)
npm run test:unit      # tes tanpa database (dipakai CI)
npm test               # semua tes, butuh DATABASE_URL
npm run verify         # type-check + test:unit + build
npm run save           # commit semua perubahan lalu push ke origin/main
npm run deploy:prod    # deploy production (butuh VERCEL_TOKEN)
```

## Skenario 1 — sandbox mati total

1. Buka percakapan OpenHands baru (canvas lama tidak bisa dilanjutkan).
2. Clone dan install:

   ```bash
   git clone https://github.com/EXELYN404/ExelClaude.git
   cd ExelClaude
   npm ci
   ```

3. Kembalikan env. Pilih salah satu:

   ```bash
   # a) dari dashboard Vercel: Settings → Environment Variables → salin ke .env.local
   # b) lewat CLI (butuh token)
   npx vercel env pull .env.local --environment=production --token "$VERCEL_TOKEN" --scope exelynbooks-2481
   ```

   Minimal yang harus ada: `DATABASE_URL`, `DIRECT_URL`, `ENCRYPTION_KEY`,
   `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`,
   `SUPABASE_SERVICE_ROLE_KEY`, `LLM_*`, `GITHUB_OAUTH_*`, `NEXT_PUBLIC_APP_URL`.
   Opsional: `ADMIN_USER_IDS` / `ADMIN_EMAILS` untuk akses Usage lintas akun.

4. Cek semuanya:

   ```bash
   npm run doctor
   ```

   Harus berakhir `doctor: all good`, termasuk "Database schema is up to date!".
   Kalau ada migrasi baru: `npm run db:deploy`.

5. Nyalakan dev server dan buka lewat work host:

   ```bash
   npm run dev:bg      # http://127.0.0.1:12000
   ```

6. Verifikasi cepat: `npm run test:unit`, lalu `npm test` kalau perlu tes DB.

## Skenario 2 — hanya dev server yang mati

```bash
npm run dev:status     # kalau "not running"
npm run dev:bg
```

Script memakai `setsid` + pidfile di `/tmp/next-dev-12000.pid`, jadi server lama
yang masih jalan akan di-"adopt" dulu, bukan dijalankan dua kali
(`EADDRINUSE :::12000`).

## Skenario 3 — mau deploy ulang

```bash
npm run verify                 # pastikan hijau dulu
npm run deploy:prod            # VERCEL_TOKEN dari secret
```

Hasil akhirnya harus muncul `▲ Aliased https://exelyn-ai.vercel.app`.
Cek cepat:

```bash
curl -s -o /dev/null -w "%{http_code}\n" https://exelyn-ai.vercel.app/login
curl -s -o /dev/null -w "%{http_code}\n" https://exelyn-ai.vercel.app/api/usage   # harus 401 tanpa login
```

## Supaya tidak ada pekerjaan yang hilang

- Jalankan `npm run save` setiap kali satu potong pekerjaan selesai — commit +
  push ke `main` sekaligus.
- CI (`.github/workflows/ci.yml`) menjalankan type-check dan `test:unit` pada
  setiap push ke `main`, jadi kerusakan terlihat walau sandbox mati.
- Jangan menaruh rahasia di repo. Simpan token sebagai secret OpenHands
  (`VERCEL_TOKEN`, `GH_PAT`) supaya tetap ada setelah sandbox di-recycle.

## Yang sudah diverifikasi

- `npm run doctor` → semua item ok, 4 migrasi terpasang.
- `npm run dev:bg` / `dev:stop` → start & stop bersih (0 proses tersisa).
- `npm run test:unit` → 5 file tes tanpa DB lulus.
- Production: `/login` 200, `/api/usage` 401 tanpa sesi.
