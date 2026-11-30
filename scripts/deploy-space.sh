#!/usr/bin/env bash
# Push hf-sandbox-server/ to the EXELYN sandbox Space and wait for the rebuild.
#
#   HF_TOKEN=hf_... bash scripts/deploy-space.sh
#
# The Space repo is the deployment target; this repo only keeps a copy. Nothing
# pushes automatically, which is how the Space ended up running old code.
set -euo pipefail

SPACE="${SPACE_REPO:-EXELYN404/exelyn-space}"
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
SRC="$ROOT/hf-sandbox-server"
FILES=(app.py README.md requirements.txt packages.txt)

: "${HF_TOKEN:?HF_TOKEN is required (Hugging Face token with write access to $SPACE)}"

WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT

echo "→ cloning $SPACE"
git clone --depth 1 "https://huggingface.co/spaces/$SPACE" "$WORK/space" >/dev/null 2>&1

for file in "${FILES[@]}"; do
  cp "$SRC/$file" "$WORK/space/$file"
done

cd "$WORK/space"
if git diff --quiet && git diff --cached --quiet; then
  echo "→ Space already up to date"
else
  git -c user.name=openhands -c user.email=openhands@all-hands.dev \
    commit -qam "fix(sandbox): reap dev servers, cap heap, expose rss_mb"
  # The token only ever appears in this one command line, never in the remote.
  git push -q "https://user:${HF_TOKEN}@huggingface.co/spaces/$SPACE" HEAD:main
  echo "→ pushed $(git rev-parse --short HEAD)"
fi

echo "→ waiting for the Space to report RUNNING"
for _ in $(seq 1 60); do
  stage="$(curl -s "https://huggingface.co/api/spaces/$SPACE" \
    | python3 -c 'import json,sys; print((json.load(sys.stdin).get("runtime") or {}).get("stage"))' 2>/dev/null || true)"
  case "$stage" in
    RUNNING) echo "→ stage: RUNNING"; break ;;
    RUNTIME_ERROR|BUILD_ERROR) echo "→ stage: $stage (check the Space logs)"; exit 1 ;;
  esac
  sleep 10
done

if [[ -n "${HF_SANDBOX_SECRET:-}" ]]; then
  echo "→ /api/health"
  curl -s -H "Authorization: Bearer $HF_SANDBOX_SECRET" \
    "${HF_SANDBOX_URL:-https://${SPACE%%/*}-${SPACE##*/}.hf.space}/api/health" || true
  echo
else
  echo "→ set HF_SANDBOX_SECRET to print /api/health after the rebuild"
fi
