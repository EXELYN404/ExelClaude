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
npm run env:restore    # bangun ulang .env.local + role DB dev (butuh SUPABASE_ACCESS_TOKEN + VERCEL_TOKEN)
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

3. Kembalikan env dengan satu perintah:

   ```bash
   npm run env:restore    # butuh SUPABASE_ACCESS_TOKEN + VERCEL_TOKEN
   ```

   Script `scripts/restore-env.py` mengambil yang bisa diambil dan mencetak
   sisanya sebagai daftar "masih perlu dari dashboard":

   - yang **bisa** dipulihkan otomatis: `NEXT_PUBLIC_SUPABASE_URL/ANON_KEY`,
     `SUPABASE_SERVICE_ROLE_KEY` (Management API, `api-keys?reveal=true`),
     semua env Vercel bertipe *encrypted* (`GITHUB_TOKEN`, `GEMINI_API_KEY`,
     `SAMBANOVA_API_KEY`, `LLM_GATEWAY_API_KEY`, `DEFAULT_USER_QUOTA_TOKENS`),
     plus `DATABASE_URL`/`DIRECT_URL` lewat role `exelyn_dev` yang password-nya
     di-reset script (kredensial `postgres` produksi tidak disentuh).
   - yang **tidak bisa**: env Vercel bertipe *sensitive* — API menolak
     mengembalikan nilainya (`ENCRYPTION_KEY`, `OPENROUTER_API_KEY`,
     `OPENCODE_API_KEY`, `GROQ_API_KEY`, `KILO_API_KEY`, `MISTRAL_API_KEY`,
     `ZAI_API_KEY`, `CLOUDFLARE_*`, `GITHUB_OAUTH_*`). Simpan salinan nilai ini
     di password manager supaya bisa ditempel lagi.
   - `ENCRYPTION_KEY` selalu dibuat baru, jadi data terenkripsi lama (kunci API
     user di `user_credentials`) tidak bisa dibaca dari sandbox. Isi nilai asli
     kalau memang perlu membaca baris lama.

   Catatan host DB: pooler proyek ini ada di `aws-1-ap-southeast-1.pooler
   .supabase.com` (bukan `aws-0`; `aws-0` menjawab TCP lalu menutup koneksi).
   Pooler transaksi memakai `search_path` dari URL, jadi `DATABASE_URL` wajib
   berakhir `&schema=public`, kalau tidak Prisma mencari tabel di schema default
   role dan dapat `42P01`.

4. Cek semuanya:

   ```bash
   npm run doctor
   ```

   Harus berakhir `doctor: all good`, termasuk "Database schema is up to date!".
   Kalau `migrate status` bilang `FATAL: (ECIRCUITBREAKER) too many
   authentication failures`, itu Supavisor yang memblokir sementara karena
   percobaan login salah beruntun — tunggu beberapa menit, jangan ganti
   password lagi.
   Kalau ada migrasi baru: `npm run db:deploy`.

5. Nyalakan dev server dan buka lewat work host:

   ```bash
   npm run dev:bg      # http://127.0.0.1:12000
   ```

6. Verifikasi cepat: `npm run test:unit`, lalu `npm test` kalau perlu tes DB.
   Dua file (`usage-isolation`, `usage-route`) menyiapkan akun lewat
   `insert into auth.users`, dan role `exelyn_dev` sengaja tidak punya hak tulis
   di schema `auth`; keduanya hanya lulus dengan kredensial `postgres`.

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
