# AGENTS.md

EXELYN AI (ExelClaude) — Next.js 15 + Supabase + Prisma multi-tenant AI app builder, OpenRouter-only LLM.

## Commands

- `npm run env:restore` — rebuild `.env.local` (and the `exelyn_dev` DB role) after a sandbox recycle; needs `SUPABASE_ACCESS_TOKEN` + `VERCEL_TOKEN`. Sensitive Vercel vars stay write-only, so `OPENROUTER_API_KEY`, `OPENCODE_API_KEY`, `ENCRYPTION_KEY` and `GITHUB_OAUTH_*` must be pasted back by hand.
- `npm run dev:bg` / `dev:status` / `dev:stop` — dev server on port 12000, detached with `setsid` + pidfile (the work-host proxy only forwards 12000/12001; port 3000 answers locally but 502s through the proxy).
- `npm run doctor` — node, deps, `.env.local` keys, `prisma migrate status`, git, dev server, production probe.
- `npm run skills:build` — regenerate `lib/agent/skills/registry.generated.ts` from `.agents/skills/**/SKILL.md`; `build` runs it automatically.
- `npm run type-check`, `npm run build`; local prod build without clobbering dev: `NEXT_DIST_DIR=.next-prod npm run build`.
- `npm run test:unit` — no database needed (this is what CI runs); `npm test` — full suite, needs `DATABASE_URL`.
- `npm run verify` — type-check + test:unit + build.
- `npm run save` — commit everything and push to `origin/main`; use it before the sandbox can die.
- `npm run deploy:prod` — Vercel production (needs `VERCEL_TOKEN`, scope `exelynbooks-2481`) → https://exelyn-ai.vercel.app.
- After a sandbox restart, follow `RECOVERY.md`.

## Workspace runtime (Sandbox + Terminal + Preview)

Code execution is server-side: each project gets a **Vercel Sandbox** microVM
(`@vercel/sandbox`). StackBlitz WebContainers, `@webcontainer/api`, E2B and
`SANDBOX_PROVIDER` are all gone — the browser only talks to our API routes.

- `lib/sandbox/vercel.ts` — owns the VM: `getOrCreateProjectSandbox()`,
  `syncWorkspaceToSandbox()`, `runCommand()`, `startPreview()` (detached
  `npm run dev`), `stopPreview()`, `previewStatus()`, `readPreviewLogs()`.
- `lib/sandbox/client.ts` — typed client (`sandboxClient.*`, `previewUrlFor`).
- `lib/workspace/manager.ts` — `workspaceManager`, used by `hooks/useWorkspace.ts`,
  `components/workspace/WorkspaceTerminal.tsx` and the chat page.
- Routes: `POST /api/sandbox` (status/start/stop/files/sync), `POST /api/sandbox/exec`,
  `GET|POST /api/sandbox/preview/:projectId/*` (port proxy that rewrites
  `Location` + `Set-Cookie`).
- `lib/workspace/sandbox-mirror.ts` — decorates the DB `Workspace` so every write
  is mirrored into the live VM.

Getting the runtime right:

- Start the dev server with `detached: true`. A foreground exec dies with exit
  143 when its session ends and takes the child process group with it.
- `runCommand` and relative file paths both resolve against `/vercel`
  (there is no `/vercel/sandbox` directory).
- Sandboxes are named `exelyn-<projectId>`; `projects.sandbox_id` stores that
  name, and `sandbox_provider = 'vercel'`.
- Credentials: `VERCEL_TOKEN` + `VERCEL_TEAM_ID` + `VERCEL_PROJECT_ID` locally;
  on Vercel the OIDC token is used automatically.

## Agent verification loop

`lib/agent/verification.ts` tracks edits and build results per turn. A `finish`
call after an edit is refused until a build/type check has passed since the last
write (max 3 refusals), and the refusal text carries the compiler output back to
the model. Each verification run is published as a `kind: 'verification'`
message and rendered by `components/chat/VerificationCard.tsx`.

## Agent skills

`npx skills add <github-url> -y` installs into `.agents/skills/` and records the source in `skills-lock.json`.
A server bundle cannot read repo files at runtime, so `scripts/build-skills.mjs` inlines every `SKILL.md`
into `lib/agent/skills/registry.generated.ts` (committed; regenerate after installing). Agent-mode turns
call `selectSkills()` in `lib/agent/run.ts`, inject the matched definitions into the system prompt, and
publish a `kind: 'skills'` message that renders as the i18n skill chip (`chat.skills.*`, no emoji).
`GET /api/skills?q=` lists what is installed and what a query would match.

## Known constraints

- The Vercel project runs **Node 24.x** on purpose: `@vercel/sandbox` is externalised and its `@vercel/drives` dependency is CJS that requires the ESM-only `@workflow/serde`. On Node 22 that throws `ERR_REQUIRE_ESM`; `lib/sandbox/vercel.ts` also imports the SDK lazily so a broken runtime can never take the chat route down with it. Do not drop back to 22.x without bundling the package.
- The team is on the **Hobby** plan, so every invocation is capped at 60s regardless of `maxDuration = 300`. A long agent turn is killed mid-flight; `STALE_REQUEST_MS` (90s in production) is what unblocks the chat afterwards.
- `vercel --prod` uploads the working tree, so `.vercelignore` keeps `.next*` webpack packs (>100 MB) out, and `.env` out too — it is a symlink to the gitignored `.env.local` and arrives dangling, failing the build with `ENOENT ... stat '/vercel/path0/.env'`.

- The embedded preview iframe cannot be verified in headless Chromium: third-party Service Worker registration is denied there ("The user denied permission to use Service Worker") and the preview shows StackBlitz's `no-server` page. Container boot, dev server (`STATUS 200` from inside the shell) and the terminal do verify; the iframe needs a real Chrome.
- The pooler for this project lives on `aws-1-ap-southeast-1.pooler.supabase.com`; `aws-0` answers TCP but closes the connection (`P1001`). Transaction pooling takes `search_path` from the URL, so `DATABASE_URL` needs `&schema=public` or Prisma returns `42P01` for tables that exist.
- Supabase `DATABASE_URL` uses the pooler with `connection_limit=5`. A value of `1` causes Prisma P2024 pool timeouts under parallel API calls.
- Sandbox previews cost money while the microVM runs: `SANDBOX_IDLE_MS` stops
  an idle VM, so do not boot one on page load.
- Do not `git add -A` while `.next-prod/` exists: its 138 MB webpack packs are rejected by GitHub and by the Vercel CLI upload.

## Status (2026-12-01)

`main` is green and https://exelyn-ai.vercel.app serves the build from b7b6e25 (OpenCode Zen leading EXELYN Auto-Free, i18n en/id + context greeting, collapsible canvas rail, chat/agent split with GitHub repo tools). A recycled sandbox rebuilds with `npm ci`, `npm run env:restore`, `npm run dev:bg`; `npm run doctor` then reports `all good`.

Open items: a real-Chrome check of the preview iframe, one full agent turn that writes files and then previews them, and a production chat round-trip through OpenCode Zen — its key is Vercel-`sensitive`, so the sandbox cannot call that upstream itself.
