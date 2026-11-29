#!/usr/bin/env bash
# Rebuild a fresh workspace (new sandbox / new conversation) in one command.
# Usage: bash scripts/sandbox-bootstrap.sh
set -u

cd "$(dirname "$0")/.." || exit 1

if [ ! -f .env.local ]; then
  cp .env.example .env.local
  echo "Created .env.local from .env.example — fill in the values below."
fi

missing=()
while IFS='=' read -r key _; do
  case "$key" in ''|'#'*) continue ;; esac
  grep -qE "^${key}=.+" .env.local || missing+=("$key")
done < .env.example

if [ ${#missing[@]} -gt 0 ]; then
  echo "Empty in .env.local: ${missing[*]}"
fi

npm install || exit 1
echo "Ready. Start the preview with: npm run dev:preview"
