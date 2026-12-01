# AGENTS.md

EXELYN AI (ExelClaude) — Next.js 15 + Supabase + Prisma multi-tenant AI app builder, OpenRouter-only LLM.

## Commands

- `npm run env:restore` — rebuild `.env.local` (and the `exelyn_dev` DB role) after a sandbox recycle; needs `SUPABASE_ACCESS_TOKEN` + `VERCEL_TOKEN`. Sensitive Vercel vars stay write-only, so `OPENROUTER_API_KEY`, `OPENCODE_API_KEY`, `ENCRYPTION_KEY` and `GITHUB_OAUTH_*` must be pasted back by hand.
- `npm run dev:bg` / `dev:status` / `dev:stop` — dev server on port 12000, detached with `setsid` + pidfile (the work-host proxy only forwards 12000/12001; port 3000 answers locally but 502s through the proxy).
- `npm run doctor` — node, deps, `.env.local` keys, `prisma migrate status`, git, dev server, production probe.
- `npm run type-check`, `npm run build`; local prod build without clobbering dev: `NEXT_DIST_DIR=.next-prod npm run build`.
- `npm run test:unit` — no database needed (this is what CI runs); `npm test` — full suite, needs `DATABASE_URL`.
- `npm run verify` — type-check + test:unit + build.
- `npm run save` — commit everything and push to `origin/main`; use it before the sandbox can die.
- `npm run deploy:prod` — Vercel production (needs `VERCEL_TOKEN`, scope `exelynbooks-2481`) → https://exelyn-ai.vercel.app.
- After a sandbox restart, follow `RECOVERY.md`.

## Workspace runtime (Live Preview + Terminal)

Both run in the user's browser through StackBlitz WebContainers (`@webcontainer/api`). E2B and `SANDBOX_PROVIDER` were removed; there is no server-side sandbox.

- `lib/webcontainer/manager.ts` — page singleton: boot → mount → `npm install` → `npm run dev`, exposes the server-ready URL and a `jsh` shell. `start()` is idempotent: a second call returns the running URL instead of spawning a duplicate dev server (`EADDRINUSE :::3000`).
- `lib/webcontainer/tree.ts` — flat `project_files` rows → nested `FileSystemTree`.
- `hooks/useWebContainer.ts` — boot status machine + streamed process logs.
- `components/workspace/WorkspaceTerminal.tsx` — xterm shell bound to the container.
- `GET /api/projects/[id]/workspace-files` — flat file snapshot the browser mounts.
- COOP `same-origin` + COEP `credentialless` are set only for `/app` and `/:projectId/chat`; `WebContainer.boot({ coep: 'credentialless' })` must stay in sync with those headers.

## Known constraints

- The embedded preview iframe cannot be verified in headless Chromium: third-party Service Worker registration is denied there ("The user denied permission to use Service Worker") and the preview shows StackBlitz's `no-server` page. Container boot, dev server (`STATUS 200` from inside the shell) and the terminal do verify; the iframe needs a real Chrome.
- The pooler for this project lives on `aws-1-ap-southeast-1.pooler.supabase.com`; `aws-0` answers TCP but closes the connection (`P1001`). Transaction pooling takes `search_path` from the URL, so `DATABASE_URL` needs `&schema=public` or Prisma returns `42P01` for tables that exist.
- Supabase `DATABASE_URL` uses the pooler with `connection_limit=5`. A value of `1` causes Prisma P2024 pool timeouts under parallel API calls.
- Do not `git add -A` while `.next-prod/` exists: its 138 MB webpack packs are rejected by GitHub and by the Vercel CLI upload.

## Status (2026-12-01)

`main` is green and https://exelyn-ai.vercel.app serves the build from b7b6e25 (OpenCode Zen leading EXELYN Auto-Free, i18n en/id + context greeting, collapsible canvas rail, chat/agent split with GitHub repo tools). A recycled sandbox rebuilds with `npm ci`, `npm run env:restore`, `npm run dev:bg`; `npm run doctor` then reports `all good`.

Open items: a real-Chrome check of the preview iframe, one full agent turn that writes files and then previews them, and a production chat round-trip through OpenCode Zen — its key is Vercel-`sensitive`, so the sandbox cannot call that upstream itself.
