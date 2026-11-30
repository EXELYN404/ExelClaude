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
