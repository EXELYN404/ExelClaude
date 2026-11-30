# EXELYN AI

Multi-tenant AI app builder for Vercel + Supabase. Describe an app, and a
cloud LLM agent writes the code inside an isolated sandbox, streams progress to
the browser over SSE, and pushes the result to the user's GitHub repository.

This is a fork of an MIT-licensed open-source project by Opactor AI. The
desktop/CLI-first architecture has been replaced with a serverless, multi-user
one.

## Architecture

| Concern | Implementation |
|---|---|
| Auth | Supabase Auth with email/password, Google OAuth, and GitHub OAuth (`repo`, `read:user`); encrypted per-user `provider_token` |
| Database | Supabase Postgres via Prisma (`DATABASE_URL` pooler + `DIRECT_URL` direct) |
| Agent | Vercel AI SDK tool-calling loop over OpenRouter / Anthropic / OpenAI-compatible HTTP APIs |
| API keys | Server `LLM_API_KEY` with a per-request usage ledger (no cap), or per-user BYOK (encrypted) |
| Files | `project_files` in Postgres, mounted into the browser workspace at preview time |
| Realtime | SSE (`GET /api/chat/:id/stream`) tailing a Postgres event log |
| Preview | StackBlitz WebContainers in the user's browser (`@webcontainer/api`), served into an iframe |
| GitHub | Octokit with the user's OAuth token; list/link/create repositories, read files, and commit/push after each run |
| Assets | Supabase Storage bucket `project-assets` |

No `child_process`, no local SQLite, no WebSocket server, no writes to the
Vercel filesystem.

## Quick start

1. **Create a Supabase project.**
   - Authentication → Providers → GitHub: enable it with your GitHub OAuth app.
     GitHub OAuth app callback URL: `https://YOUR_PROJECT_REF.supabase.co/auth/v1/callback`.
     Supabase Auth redirect URL: `https://YOUR_DOMAIN/auth/callback`.
   - Authentication → Providers → Google: enable it with your Google OAuth app.
     Authorized redirect URI: `https://YOUR_PROJECT_REF.supabase.co/auth/v1/callback`.
   - Copy the project URL, anon key, service-role key, pooler URL and direct URL.
   - Public routes are `/` (landing), `/login`, and `/register`; `/app` and all
     project/chat routes require a session. Authenticated users are redirected
     from `/`, `/login`, and `/register` straight to `/app`.
   - Email registration uses `POST /api/auth/register`. It creates a confirmed
     user with the Supabase service role, so signup is immediate (no OTP or
     email verification). Add rate limiting or a CAPTCHA before a large public
     launch.
2. **Configure environment.** Copy `.env.example` to `.env.local` and fill in the
   values. Generate `ENCRYPTION_KEY` with `openssl rand -hex 32`.
3. **Apply the schema.**
   ```bash
   npm install
   npm run db:deploy        # or: npm run db:push
   ```
   Then run `prisma/rls.sql` in the Supabase SQL editor. It enables Row Level
   Security and installs the `auth.users` → `public.app_users` sync trigger.
   The profile table is named `app_users`, not `users`, because GoTrue resolves
   unqualified `users` inside the auth schema; the trigger also sets `updated_at`
   explicitly so `admin.createUser()` cannot fail on the NOT NULL column.
4. **Create the storage bucket** (optional; the app creates it on first upload):
   a public bucket named `project-assets`.
5. **Run locally.**
   ```bash
   npm run dev
   ```
6. **Deploy to Vercel.** Import the repo, add the same environment variables,
   and deploy. `next build` is the only build step.

## Environment variables

See [`.env.example`](./.env.example) for the full list. The important groups:

- `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`
- `SUPABASE_INTERNAL_URL` (optional, server-only): direct Supabase URL when the
  browser-facing `NEXT_PUBLIC_SUPABASE_URL` is a tunnel/proxy. The auth cookie
  name is fixed (`sb-exelyn-auth-token`), so browser and server clients stay in
  sync even when they use different URLs.
- `DATABASE_URL`, `DIRECT_URL`
- `ENCRYPTION_KEY`
- `LLM_PROVIDER`, `LLM_BASE_URL`, `LLM_MODEL`, `LLM_API_KEY`
- `ZAI_API_KEY`, `LLM_GATEWAY_API_KEY` (optional): extra upstreams for the
  `exelyn-auto-free` chain. See [docs/llm-gateways.md](./docs/llm-gateways.md)
  for the full provider table, failover rules and quota behaviour.
- `ADMIN_USER_IDS`, `ADMIN_EMAILS` (optional): who may read cross-account usage
- `GITHUB_OAUTH_CLIENT_ID`, `GITHUB_OAUTH_CLIENT_SECRET`
- `GOOGLE_OAUTH_CLIENT_ID`, `GOOGLE_OAUTH_CLIENT_SECRET` (Supabase provider configuration)
- `NEXT_PUBLIC_APP_URL`

## How a run works

1. `POST /api/chat/:id/act` authenticates the user, stores the user message and
   starts the agent in the background (`waitUntil` on Vercel).
2. The agent resolves the LLM config: user BYOK key first, then the server key.
   Nothing is blocked on quota; each request is appended to the usage ledger.
3. Tools (`list_files`, `read_file`, `write_file`, `delete_file`, `finish`, and
   `run_command` when a sandbox is available) operate on the project workspace.
4. Assistant text is persisted and published to `realtime_events`; the browser
   receives it over SSE.
5. If the project is linked to GitHub, the workspace can be committed and pushed
   from the GitHub service card (or automatically after a run). A project can
   link an existing repository or create a new one from the GitHub connection modal.

## BYOK and usage reporting

Users can paste a provider API key in **Settings → AI Assistant Profiles**. Keys are
encrypted with AES-256-GCM before they touch Postgres and are only decrypted on
the server. The CLI selector chooses the default provider mapping:

| Profile | Provider |
|---|---|
| Claude | Anthropic |
| Codex | OpenAI |
| Cursor | OpenRouter |
| Qwen | DashScope compatible |
| GLM | Z.AI compatible |
| Gemini | Google AI Studio compatible |

Without a user key, the server key is used. Every model call is written to
`llm_usage_events` with the model that actually served it, provider-reported
tokens, and the estimated cost. There is no daily or monthly cap.

**Settings → Usage** (and the chat right panel) shows the signed-in account's
own requests, tokens, per-model breakdown, and recent activity. The endpoint is
scoped server-side by the session: `/api/usage/summary` ignores any `userId`
parameter, so one account can never read another's rows.

Cross-account totals live at `/api/usage/admin/summary` and require the caller to
be listed in `ADMIN_USER_IDS` or `ADMIN_EMAILS`. With neither set, that route
stays closed.

## Verification

```bash
npm run type-check
npm test
npm run build
```

## License

MIT. Original work © Opactor AI; cloud refactor in this fork.
