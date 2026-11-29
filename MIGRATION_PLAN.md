# EXELYN AI → Vercel SaaS Migration Plan

Target architecture: **Next.js 15 on Vercel (serverless) + Supabase (Auth + Postgres + Storage) + HTTP-streamed LLM agent + cloud sandbox (E2B) / WebContainers + GitHub (Octokit)**.

Status legend: `[ ]` planned, `[~]` in progress, `[x]` done.

## Status (implemented)

- [x] Step 1 — Supabase Auth (GitHub OAuth), encrypted `provider_token`, per-user guards, RLS.
- [x] Step 2 — Prisma on Supabase Postgres, initial migration, no SQLite/`data/cc.db`.
- [x] Step 3 — Cloud LLM agent (AI SDK tools), quota + BYOK, CLI services deleted.
- [x] Step 4 — No `index.js` / `pages/api/ws`; DB-backed SSE; E2B workspace; Octokit sync; Supabase Storage assets.
- [x] Step 5 — `next build` clean; `.env.example`; `README.md` updated.

`npm run type-check` and `npm run build` both pass. Live preview requires
`SANDBOX_PROVIDER=e2b` + `E2B_API_KEY`; otherwise projects use the database
workspace and the preview endpoint reports `unavailable`.

---

## 0. Architecture summary

| Concern | Before (local-first) | After (cloud SaaS) |
|---|---|---|
| Auth | none / single user, service tokens in DB | Supabase Auth, GitHub OAuth (`repo`, `read:user`), per-user `provider_token` stored encrypted |
| Database | SQLite `data/cc.db` via Prisma | Supabase Postgres via Prisma (`DATABASE_URL` pooled + `DIRECT_URL` direct), RLS on all tables |
| Agent | `child_process` spawning `claude` / `codex` / `cursor-agent` / `qwen` | HTTP LLM calls via Vercel AI SDK (OpenAI-compatible / Anthropic / OpenRouter), tool-calling loop |
| API keys | local CLI login | server `LLM_API_KEY` with per-user quota, or BYOK (encrypted per user) |
| Files | local `data/projects/<id>` on disk | E2B cloud sandbox FS (optional WebContainers on the client) + GitHub repo via Octokit |
| Realtime | custom Node server (`index.js`) + `ws` + `pages/api/ws` | SSE (`/api/chat/[id]/stream`) + DB-backed event log; AI SDK streaming |
| Preview | local `next dev` child process + port | E2B sandbox public URL (WebContainers for in-browser preview) |
| Assets | `public/uploads` on disk | Supabase Storage bucket `project-assets` |
| Deployment | `node index.js` / Electron | `next build` on Vercel, `maxDuration` per route |

---

## 1. File-by-file plan

### 1.1 Configuration / tooling

| File | Action |
|---|---|
| `package.json` | Remove `ws`, `@types/ws`, `@anthropic-ai/claude-agent-sdk`, Electron build scripts/targets. Add `@supabase/supabase-js`, `@supabase/ssr`, `ai`, `@ai-sdk/openai-compatible`, `@ai-sdk/anthropic`, `@ai-sdk/openai`, `octokit`, `e2b`. Scripts: `dev` → `next dev`, `postinstall` → `prisma generate`, add `db:push`, `db:migrate`. |
| `next.config.js` | Drop `output: 'standalone'` (not needed on Vercel), drop `NEXT_PUBLIC_PROJECT_ROOT`, keep webpack fs fallbacks. Add `serverExternalPackages` for `e2b`/`octokit` if needed. |
| `tsconfig.json` | Remove local-path-specific excludes; keep aliases. |
| `index.js` | **Delete** (custom Electron entry point; Vercel incompatible). |
| `electron/` | **Delete** (desktop-only). |
| `scripts/run-web.js`, `scripts/run-desktop.js` | **Delete**. |
| `scripts/check-claude-cli.js` | **Delete**. |
| `scripts/setup-env.js` | Rewrite or delete: no SQLite `cc.db`, no port scanning. |
| `.env.example` | **Create**: Supabase, GitHub OAuth, LLM, E2B, encryption, app URL. |
| `.gitignore` | Remove SQLite/`data/` entries; keep `.env*`, `.next`, `node_modules`. |
| `vercel.json` | **Create** (optional): function `maxDuration` for agent routes. |
| `README.md` | Rewrite quick start for Supabase + Vercel. |

### 1.2 Auth & multi-tenancy (Step 1)

| File | Action |
|---|---|
| `lib/supabase/client.ts` | **New** browser client (`createBrowserClient`). |
| `lib/supabase/server.ts` | **New** server client bound to Next cookies (`createServerClient`, `getAll`/`setAll`). |
| `lib/supabase/admin.ts` | **New** service-role client (server-only, for storage + admin ops). |
| `middleware.ts` | **New** session refresh + route protection (`/`, `/[project_id]/*` require auth; `/login`, `/auth/*` public). |
| `lib/auth/guards.ts` | **New** `requireUser()`, `requireProjectAccess(projectId)` returning `{ user, project }`, `UnauthorizedError`/`ForbiddenError`. |
| `lib/auth/provider-token.ts` | **New** encrypt/store/read/refresh the GitHub OAuth `provider_token` per user. |
| `contexts/AuthContext.tsx` | **Rewrite** Supabase session provider (`user`, `session`, `signOut`, `signInWithGitHub`). |
| `app/login/page.tsx` | **New** GitHub OAuth sign-in page. |
| `app/auth/callback/route.ts` | **New** `exchangeCodeForSession`, persist user + encrypted `provider_token`, upsert profile. |
| `app/auth/signout/route.ts` | **New** server sign-out. |
| `components/auth/UserMenu.tsx` | **New** avatar / login / sign-out in header. |
| `components/layout/Header.tsx` | Add `UserMenu`. |
| `app/layout.tsx` | Wrap with new `AuthProvider`. |
| `app/page.tsx` | Handle unauthenticated state (redirect to `/login`), stop using global service tokens. |
| `app/[project_id]/chat/page.tsx` | Same + settings for BYOK/quota; remove CLI status assumptions. |
| `prisma/rls.sql` | **New** RLS policies keyed on `auth.uid()` for every table. |
| `lib/services/tokens.ts` | Scope service tokens by `userId`; keep only for Vercel/Supabase (GitHub uses OAuth token). |
| `lib/services/settings.ts` | Replace JSON file on disk with `UserSettings` row. |
| `app/api/settings/global/route.ts` | Use per-user settings. |
| `app/api/tokens/*` | Require user, scope by `userId`. |

### 1.3 Database (Step 2)

| File | Action |
|---|---|
| `prisma/schema.prisma` | `provider = "postgresql"`, `url = env("DATABASE_URL")`, `directUrl = env("DIRECT_URL")`. Add `User`, `UserSettings`, `UserUsage`, `UserCredential`, `RealtimeEvent`. Add `userId` to `Project` and `ServiceToken`. Add `updatedAt` to `Message`. Convert `Float`→`DoublePrecision` where needed. |
| `lib/db/client.ts` | Prisma singleton; `DATABASE_URL` must be the Supabase pooler URL (`?pgbouncer=true&connection_limit=1`). |
| `lib/services/project.ts` | Remove `fs`/`path` directory creation; take `userId`; `getAllProjects(userId)`, `getProjectById(userId, id)`, `createProject(userId, …)`, `deleteProject(userId, id)`. |
| `lib/services/message.ts` | Add `updatedAt` mapping; no change otherwise. |
| `app/api/projects/**` | All handlers call `requireUser()` / `requireProjectAccess()`. |
| `prisma/migrations/*` | Generated migration SQL for Postgres (replaces `prisma db push` on SQLite). |

### 1.4 Cloud LLM agent (Step 3)

| File | Action |
|---|---|
| `lib/services/cli/claude.ts` | **Delete**. |
| `lib/services/cli/codex.ts` | **Delete**. |
| `lib/services/cli/cursor.ts` | **Delete**. |
| `lib/services/cli/qwen.ts` | **Delete**. |
| `lib/services/cli/glm.ts` | **Delete**. |
| `app/api/settings/cli-status/route.ts` | Replace with model catalog endpoint (no `exec`). |
| `lib/constants/cliModels.ts` + `lib/constants/*Models.ts` | Keep model catalogs, relabel providers as cloud providers (`anthropic`, `openai`, `openrouter`). |
| `lib/ai/provider.ts` | **New** resolve provider: BYOK (decrypted) → server `LLM_API_KEY`; build AI SDK model instance. |
| `lib/ai/tools.ts` | **New** tool definitions: `list_files`, `read_file`, `write_file`, `edit_file`, `delete_file`, `search_files`, `run_command`. |
| `lib/ai/agent.ts` | **New** `runAgent()` using `streamText` + `stopWhen(stepCountIs(n))`; persists messages/tool usage; publishes SSE events. |
| `lib/ai/prompt.ts` | **New** system prompt (Next.js 15 / Tailwind / sandbox rules). |
| `lib/services/quota.ts` | **New** per-user token quota accounting (`UserUsage`). |
| `app/api/chat/[project_id]/act/route.ts` | **Rewrite**: no `child_process`, no local FS; auth + quota + `runAgent`. |
| `app/api/chat/[project_id]/active-session/route.ts` | Adapt to agent sessions. |
| `app/api/chat/[project_id]/requests/active/route.ts` | Unchanged except auth. |
| `hooks/useCLI.ts` | Rename semantics to model catalog; remove CLI availability probing. |
| `components/settings/AIAssistantSettings.tsx` | Provider/model picker + BYOK key field + quota display. |
| `components/settings/GlobalSettings.tsx` | Same. |
| `components/modals/CreateProjectModal.tsx` | Provider/model picker without CLI checks. |
| `app/api/projects/[project_id]/install-dependencies/route.ts` | Run in sandbox, not local. |

### 1.5 Cloud execution / realtime / preview (Step 4)

| File | Action |
|---|---|
| `index.js` | **Delete**. |
| `pages/api/ws/[projectId].ts` | **Delete**. |
| `lib/server/websocket-manager.ts` | **Delete**. |
| `hooks/useWebSocket.ts` | **Delete** (replace with SSE-only transport). |
| `components/chat/ChatLog.tsx` | Remove `useWebSocket`, keep `EventSource`; simplify transport state. |
| `lib/services/stream.ts` | Replace in-memory `StreamManager` with DB-backed `publishEvent()` + `RealtimeEvent` log. |
| `app/api/chat/[project_id]/stream/route.ts` | Poll `RealtimeEvent` table (cursor) and emit SSE; heartbeat; `maxDuration`. |
| `lib/services/preview.ts` | **Rewrite**: no `next dev` child process. Delegate to sandbox provider (`getPreviewUrl`). |
| `app/api/projects/[project_id]/preview/{start,status,stop}/route.ts` | Use sandbox preview. |
| `lib/services/file-browser.ts` | **Rewrite** to use sandbox FS instead of local disk. |
| `app/api/repo/[project_id]/{tree,file}/route.ts` | Use sandbox FS. |
| `lib/services/git.ts` | **Delete** (local git). Replaced by Octokit. |
| `lib/services/github.ts` | Rewrite on Octokit + user OAuth token: create repo, commit tree, push, read files. |
| `lib/sandbox/types.ts` | **New** `Sandbox` interface. |
| `lib/sandbox/e2b.ts` | **New** E2B implementation (files + commands + preview URL). |
| `lib/sandbox/github.ts` | **New** Octokit-backed virtual FS + commit on flush. |
| `lib/sandbox/memory.ts` | **New** in-memory fallback for dev/tests. |
| `lib/sandbox/index.ts` | **New** factory (`SANDBOX_PROVIDER=e2b|github|memory`). |
| `lib/services/env.ts` | Store project env vars in DB only; push into sandbox at run time. |
| `app/api/env/**` | Remove file-based sync endpoints; DB-only. |
| `app/api/assets/**` | Supabase Storage upload/read; no local `public/uploads`. |
| `lib/utils/scaffold.ts` | Generate Next.js template files as an in-memory file map / sandbox writes. |
| `lib/utils/paths.ts` (new) | Sandbox-relative path helpers (replaces `lib/utils/path.ts` local path logic in UI). |
| `types/realtime.ts` | Keep event envelope; add `tool`/`usage` event variants. |
| `components/chat/ToolResultItem.tsx` | Render new tool names. |

---

## 2. Implementation order

1. **Step 1** — Supabase clients, middleware, login/callback, provider-token storage, per-user services + guards, RLS SQL.
2. **Step 2** — Prisma schema Postgres, `.env.example`, remove SQLite scripts, `prisma generate` + `next build`.
3. **Step 3** — AI SDK provider + tools + agent, quota/BYOK, rewrite `act`, delete CLI services.
4. **Step 4** — Remove custom server/WS, DB-backed SSE, sandbox (E2B/GitHub), Octokit sync, Supabase Storage assets, preview.
5. **Verification** — `npm run type-check`, `npm run build`, smoke test with local Supabase (optional).

---

## 3. Environment variables

See `.env.example`. Required in production:

- `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`
- `SUPABASE_SERVICE_ROLE_KEY`
- `DATABASE_URL` (pooler), `DIRECT_URL` (direct 5432)
- `ENCRYPTION_KEY` (32-byte hex, used for provider tokens + BYOK keys)
- `LLM_API_KEY`, `LLM_PROVIDER`, `LLM_MODEL`, `LLM_BASE_URL` (optional)
- `DEFAULT_USER_QUOTA_TOKENS`
- `E2B_API_KEY` (optional, recommended)
- `NEXT_PUBLIC_APP_URL`
- `GITHUB_OAUTH_CLIENT_ID` / `GITHUB_OAUTH_CLIENT_SECRET` (configured in Supabase dashboard, documented here)

---

## 4. Security notes

- `provider_token` and BYOK keys are encrypted at rest with AES-256-GCM (`ENCRYPTION_KEY`), never returned to the browser.
- Every API route resolves the user from the Supabase cookie session and filters by `user_id`.
- Prisma connects as the Postgres owner and bypasses RLS; RLS is the second layer for direct `supabase-js` access from the browser.
- `SUPABASE_SERVICE_ROLE_KEY` is only used in server-only modules (`lib/supabase/admin.ts`), never imported into client components.
- Sandbox commands run inside E2B with no access to Vercel environment variables; GitHub tokens are only passed to Octokit on the server.
