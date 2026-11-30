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
