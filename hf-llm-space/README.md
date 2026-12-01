---
title: EXELYN LLM Router
emoji: 🧠
colorFrom: indigo
colorTo: gray
sdk: docker
app_port: 7860
pinned: false
license: mit
short_description: llama.cpp router serving two GGUF models on one port
---

# EXELYN LLM Router

OpenAI-compatible endpoint on port 7860 that serves two GGUF models at once:

| model id | role | file |
| --- | --- | --- |
| `Qwen/Qwen2.5-Coder-3B-Instruct-GGUF:Q4_K_M` | code generation / editing | `qwen2.5-coder-3b-instruct-q4_k_m.gguf` |
| `nvidia/NVIDIA-Nemotron-3-Nano-4B-GGUF:Q4_K_M` | planning / tool calls | `NVIDIA-Nemotron3-Nano-4B-Q4_K_M.gguf` |

Two `llama-server` children run on loopback ports and a small FastAPI router
exposes `/v1/models` and `/v1/chat/completions` on 7860, dispatching on the
`model` field. Any bearer token is accepted (`sk-no-key`).

Requires Docker hardware on the Space (cpu-basic is a PRO feature).
