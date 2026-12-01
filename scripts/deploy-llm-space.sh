#!/usr/bin/env bash
# Deploy hf-llm-space/ to a Hugging Face Docker Space.
#   HF_TOKEN=hf_... bash scripts/deploy-llm-space.sh [owner/space]
# The Space must already exist with the Docker SDK and CPU hardware
# (cpu-basic needs a PRO account; a free account cannot host Docker Spaces).
set -euo pipefail

SPACE="${1:-EXELYN404/exelyn-llm}"
: "${HF_TOKEN:?HF_TOKEN is required (Hugging Face token with write access to $SPACE)}"

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
STAGE="$(mktemp -d)"
trap 'rm -rf "$STAGE"' EXIT

cp "$ROOT"/hf-llm-space/* "$STAGE"/
cd "$STAGE"
git init -q
git add -A
git -c user.name=openhands -c user.email=openhands@all-hands.dev commit -qm "deploy: llama.cpp router with two GGUF models"
git push -q "https://user:${HF_TOKEN}@huggingface.co/spaces/$SPACE" HEAD:main
echo "pushed to https://huggingface.co/spaces/$SPACE"
echo "endpoint: https://${SPACE%%/*}-${SPACE##*/}.hf.space/v1"
