---
title: EXELYN Sandbox
emoji: 🧪
colorFrom: indigo
colorTo: purple
sdk: gradio
sdk_version: 6.32.0
app_file: app.py
pinned: false
---

# EXELYN Sandbox Engine

FastAPI workspace sandbox (files, shell, dev-server preview) served on port 7860
through Gradio, with bearer auth via `SANDBOX_SECRET_KEY`.

Set `SANDBOX_SECRET_KEY` as a Space secret; the Next.js app authenticates with it
and never exposes it to the browser.

## Routing

The Gradio front proxy only forwards `/gradio_api/*` to the Python app, so the
same REST routes are mounted twice:

- `/api/*`, `/preview/*` — direct access (uvicorn, Docker, CPU Spaces)
- `/gradio_api/sandbox/api/*`, `/gradio_api/sandbox/preview/*` — behind Gradio

The Next.js proxy sets `HF_SANDBOX_PREFIX=/gradio_api/sandbox` for the second form.

## Notes for ZeroGPU Spaces

Free accounts can only run Gradio Spaces on ZeroGPU hardware, which reports
roughly 2 GB of RAM and refuses to start without a module-level `@spaces.GPU`
function (`gpu_marker`). After pushing code the Space occasionally lands in
`RUNTIME_ERROR` with "No @spaces.GPU function detected"; a plain restart clears it.

## Memory budget (measured, not estimated)

Measured on the repo's own Python 3.11 environment with `ru_maxrss`:

| State | RSS |
| --- | --- |
| bare interpreter | 7.9 MB |
| `fastapi` + `uvicorn` + `httpx` | 50.0 MB |
| `import gradio` | 127.7 MB |
| this `app.py` imported, no preview running | **134.5 MB** |

Gradio alone is ~128 MB because it pulls pandas (65.7 MB), numpy (24.7 MB) and
Pillow (12.5 MB) at import time. That is the floor of this process: no code in
`app.py` can go below it while the Space keeps `sdk: gradio`.

What this means for the RAM target:

- Idle with no preview: ~135-150 MB. The dev servers, not Python, were the
  reason the Space sat at 356 MB.
- With one Next dev server running: add that process's RSS (not measured in this
  repo; roughly 150-250 MB for `next dev`). The janitor and `kill_preview`
  changes below are what keep this from accumulating per project.
- To go below ~134 MB this process would have to stop importing Gradio. It
  cannot: the Space runs on `zero-a10g`, and ZeroGPU only accepts the Gradio
  SDK (and refuses to start without a module-level `@spaces.GPU`). Getting lower
  means a different Space on CPU hardware with `sdk: docker` + plain uvicorn,
  which is a deployment decision, not a code change here.

### What keeps the process small

- `kill_preview` signals the whole process group (SIGTERM, then SIGKILL after
  `SANDBOX_PREVIEW_STOP_GRACE_S`) and reaps it. `npm run dev` spawns node as a
  child, and killing only npm used to leave node running.
- `preview_janitor` stops any preview idle for `SANDBOX_PREVIEW_IDLE_S`
  (default 600 s, swept every 60 s). Every status poll and proxied request
  refreshes that timer.
- Dev servers run with `--max-old-space-size=512` so one project cannot grow a
  multi-gigabyte heap.
- `GET /api/health` now returns `rss_mb`, `child_processes` and per-preview
  `idle_s`, so the numbers above can be reproduced on the Space itself:

```bash
curl -s -H "Authorization: Bearer $SANDBOX_SECRET_KEY" \
  https://<space>.hf.space/api/health | jq '{rss_mb, child_processes, previews}'
```

`MALLOC_ARENA_MAX=2` is worth setting in a Docker Space (glibc keeps one arena
per thread); it cannot be set from code for the Gradio SDK.
