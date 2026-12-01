# EXELYN Auto-Free: multi-gateway LLM chain

`exelyn-auto-free` is one branded model in the UI. Behind it sits a chain of
independent upstreams; the user never learns which one answered, and a single
429/503 never ends the turn.

```
UI ── "EXELYN Auto-Free"
        │
        ├── lib/llm/task-intent.ts   profile order (fast-chat / code / agent)
        ├── lib/llm/providers/*      one data file per upstream
        ├── lib/llm/gateways.ts      layers + health (cooldown, billing block, quota)
        ├── lib/llm/gateway-health.ts failure classes, Retry-After, quota headers
        ├── lib/llm/gateway-state-store.ts  health shared across instances
        └── lib/agent/run.ts         the attempt loop (rotation, timeouts)
```

## Priority

`opencode-zen` leads every profile (fast-chat, code-specialist, agent-architect).
Its eleven free models rotate inside the gateway: the least recently used model
of the leading gateway goes first, and at most `GATEWAY_LEAD_MODELS` (default 2)
of them enter one turn so the attempt budget always reaches the fallbacks. A
429, a timeout or a dead id rotates to the next model, then to the next
gateway in the order below — streaming and tool calls are unaffected because the
attempt loop never splices two answers together.

### OpenCode Zen free allowlist

Only these ids are ever sent to `https://opencode.ai/zen/v1` (single source:
`lib/constants/exelyn.ts`):

`beam-free`, `big-pickle`, `deepseek-v4.1-flash-free`, `flint-40b-free`,
`hy4-flash-free`, `iceman-free`, `mimo-v2.6-flash-free`,
`nemotron-3.5-lightning-free`, `nemotron-3.5-super-vl-free`,
`seaglass-alpha-free`, `tidepool-alpha-free`.

Pinning one in the model selector sends `exelyn-free:<id>`; the server keeps the
branded id for usage and errors.

> Live check (2026-11-29): `GET /zen/v1/models` returns 10 of the 11 ids
> (`tidepool-alpha-free` is not published yet) and `POST /chat/completions` on
> `beam-free` / `big-pickle` answers `429 FreeUsageLimitError` — free models are
> currently gated to the OpenCode client, so the chain rotates through them and
> falls back within the same turn.

## Providers

| Key | Base URL | Default model | Tools | Vision | Live quota signal |
| --- | --- | --- | --- | --- | --- |
| `opencode-zen` | `https://opencode.ai/zen/v1` | 11 free ids, see below | yes | `nemotron-3.5-super-vl-free` | none observed |
| `groq` | `https://api.groq.com/openai/v1` | `openai/gpt-oss-120b`, `openai/gpt-oss-20b` | yes | no | none observed |
| `kilo` | `https://api.kilo.ai/api/openrouter` | `kilo-auto/free` | yes | no | none observed |
| `gemini` | `https://generativelanguage.googleapis.com/v1beta/openai` | `gemini-2.0-flash` | yes | **yes** | none observed |
| `github-models` | `https://models.github.ai/inference` | `openai/gpt-4o-mini` | yes | yes | none observed |
| `zai` | `https://api.z.ai/api/paas/v4` | `glm-4.5-flash` | yes | no | **none** — 429 only |
| `llm-gateway` | `https://api.llmgateway.io/v1` | `auto` | yes | yes | `x-ratelimit-limit/remaining/reset` |
| `openrouter` | `https://openrouter.ai/api/v1` | `openrouter/free` | yes | no | none observed |

Base URLs and model ids above were checked against the providers' own
`GET /models` endpoints and documentation, not guessed:

- Z.AI: OpenAI-compatible `chat/completions` at `https://api.z.ai/api/paas/v4`;
  `glm-4.5-flash` is the model this account can call for free, the paid GLM
  models answer `HTTP 429` with code `1113` ("Insufficient balance or no
  resource package") until a resource package is bought.
- LLM Gateway: OpenAI-compatible at `https://api.llmgateway.io/v1`; `auto` is
  its own router. Billing is prepaid credits or bring-your-own-provider-key, so
  a fresh key answers `HTTP 402 billing_error` until credits or provider keys
  exist.

## Environment variables

Set these server-side only (Vercel → Project → Settings → Environment
Variables, or `.env.local` for development). Never prefix them with
`NEXT_PUBLIC_`, never paste them into the client, a commit or a log.

| Variable | Required | Purpose |
| --- | --- | --- |
| `ZAI_API_KEY` | for Z.AI | Z.AI API key |
| `LLM_GATEWAY_API_KEY` | for LLM Gateway | LLM Gateway API key |
| `ZAI_MODEL` | optional | overrides `glm-4.5-flash` |
| `LLM_GATEWAY_MODEL` | optional | overrides `auto` |
| `GATEWAY_ORDER` | optional | comma list of provider keys, e.g. `groq,zai,llm-gateway`; unknown keys are ignored |
| `GATEWAY_DISABLED` | optional | provider keys to leave out of the chain |
| `GATEWAY_FIRST_TOKEN_MS` | optional | base first-token budget, default `6000` |
| `GATEWAY_SLOW_MS` | optional | measured first-token time above which a layer steps aside, default `2500` |

A layer joins the chain only when its key is non-empty and does not look like a
placeholder (`[SENSITIVE]`, `changeme`, `your_…`, shorter than 8 chars). Adding
`ZAI_API_KEY` and `LLM_GATEWAY_API_KEY` and redeploying is the whole
configuration; no other change is needed.

## Adding another gateway

1. Create `lib/llm/providers/<name>.ts` exporting a `GatewayProvider`
   (`key`, `apiKeyEnv`, `baseURL`, `models`, optional `headers` / `extraBody` /
   `quotaHeaders`).
2. Add the key to `BrainLayerKey` in `lib/llm/task-intent.ts` and to the three
   orders in `BRAIN_PRIORITY`.
3. Register it in `lib/llm/providers/index.ts`.

No change to `lib/agent/run.ts`, the routes or the UI is needed.

## Failover rules

Order: `GATEWAY_ORDER` if it names at least one known provider, otherwise the
task profile. Kilo leads every profile: its free router has no daily cap, so it
is the one upstream that cannot run out mid-turn. Within that order the chain is
sorted by health, then by measured slowness, then by profile rank:

| Penalty | Meaning | How long |
| --- | --- | --- |
| 0 | healthy | — |
| 1 | live quota says `remaining = 0` | until the reported reset |
| 2 | rate limited / timed out / 5xx | `Retry-After`, else 20s (timeout 30s, 5xx 15s) |
| 3 | needs operator action (billing, auth) | 10 minutes |

- **Kilo leads, speed decides.** A layer whose measured first token exceeds
  `GATEWAY_SLOW_MS` (or that just failed, which records a 60s penalty) drops
  behind every healthy layer. Rank only decides among healthy layers, so Kilo
  keeps leading until it proves slow — then Groq or Z.AI take over.
- **Health is shared, not per instance.** `blocked_until`, `cooldown_until`,
  live quota and the last first-token time are mirrored to the
  `gateway_health` table (service role, RLS on, no policies). Each turn reads
  it once (cached 20s, 400ms budget, best effort) so a cold instance inherits
  a cooldown instead of re-probing a gateway that just ran dry. Without the
  table the chain still works, in memory only.
- **Attempts are capped** at `min(candidates, 8)`.
- **Timeouts**: a layer that has not produced its first part within its budget
  is aborted and the next one is tried; a stream that goes silent mid-answer is
  aborted too. `Retry-After` is honoured (capped at 5 minutes). The budget is
  `GATEWAY_FIRST_TOKEN_MS` plus a per-provider allowance: Groq 0, Gemini 2s,
  LLM Gateway 2s, Kilo 2s, Z.AI 9s.
- **Provider-scoped errors rotate.** Each gateway has its own key, so a 401,
  402, 404 or 429 from one is not "the app is broken" — the next provider is
  tried. This is the `providerScoped` flag in `decideRotation`.
- **No replay after a side effect.** If a mutating tool (`write_file`,
  `edit_file`, `delete_file`, `run_command`, `github_push`, `send_file`,
  `create_repository`) already ran in the attempt, a failure ends the turn with
  a message saying the changes were saved, instead of replaying the request on
  another provider.
- **No fake answers.** A reply with no visible text (for example a reasoning
  model that spends the whole budget in `reasoning` and returns
  `content: null`) is treated as a failure: the layer is penalised and the
  chain rotates. If every provider fails, the turn ends with one neutral line.
- **No limit talk.** Every upstream error collapses into
  `EXELYN_BUSY_MESSAGE`. The user never sees a provider name, a status code, a
  quota notice or advice to top up an account.
- **Live quota vs. 429.** Only LLM Gateway returns real quota headers today, and
  only that layer is skipped pre-emptively when `remaining` hits 0. Z.AI,
  Groq, Kilo, Gemini and OpenRouter return no such headers here, so they are
  paced by the 429/limit responses they actually send — the app does not claim
  real-time limit detection for them.

## Privacy and data flow

A turn's prompt (and its conversation history, and any attachment text) is sent
to whichever provider answers. On failover the *same* prompt goes to the next
provider. There is no per-user provider opt-out in this app today; if a
deployment must keep prompts inside one vendor, list only that provider in
`GATEWAY_ORDER` or exclude the others with `GATEWAY_DISABLED`. Images are only
sent to a vision-capable layer (`gemini`, `github-models`, `llm-gateway`).

## Behaviour differences to keep in mind

- **Z.AI** `glm-4.5-flash` is a reasoning model. Left alone it streams
  `reasoning_content` for 15-20s before the first visible token, so the adapter
  sends `thinking: {"type": "disabled"}` on every request — 1.5s answers when
  the free tier is healthy. The free tier is shared and queues: the same prompt
  measured 2.8s, 14s and 60s, and `HTTP 1305 "service may be temporarily
  overloaded"` happens. Its first-token budget is therefore 15s
  (`GATEWAY_FIRST_TOKEN_MS` + 9s) and it sits late in the chain. Tool calls are
  native. No image input.
- **LLM Gateway** `auto` picks the concrete provider per request, so latency and
  model behaviour vary; the layer is marked vision-capable because the gateway
  advertises it, but the routed model decides.
- **Kilo** rejects image parts (`404 no endpoints found that support image
  input`), which is why image turns start at a vision layer.
- **Groq** `gpt-oss-*` rejects array content (`messages[1].content must be a
  string`), so images never reach it.

## Limits

Free tiers have quotas and can change without notice. Nothing here promises
"unlimited" or "forever": OpenRouter's free models are capped per day, Groq and
Gemini have per-minute and per-day limits, Z.AI's free model is a single model
on the free plan, and LLM Gateway is credit-based. The chain spreads load
across providers; it does not and must not create extra accounts or keys to
escape a provider's limits.

## Operational logging

The agent loop logs one line per attempt, e.g.

```
[Agent] fail provider=zai model=glm-4.5-flash mode=chat 1400ms name=AI_APICallError status=429 error=…
[Agent] ttft provider=groq model=openai/gpt-oss-120b mode=chat 152ms
```

Provider key, model and status appear; the API key never does. `classifyGatewayFailure`
decides the cooldown, so a billing error parks the layer for 10 minutes instead
of retrying every turn.

## Tests

```
npx vitest run tests/gateway-health.test.ts tests/gateway-providers.test.ts \
               tests/gateways.test.ts tests/routing.test.ts tests/task-intent.test.ts
```

A live smoke test (spends free-tier quota) checks the real adapters:

```
LIVE_GATEWAY_PROBE=1 npx vitest run tests/live-gateways.test.ts
```

They cover: quota-header parsing, `Retry-After`, classification of 429 /
billing / auth / model-missing / timeout / 5xx, cooldown caps, pre-emptive quota
switch, billing block, configurable order, `GATEWAY_DISABLED`, placeholder keys,
the all-providers-missing case, that no key leaks into a candidate, and that a
turn with a completed side effect is never replayed elsewhere.
