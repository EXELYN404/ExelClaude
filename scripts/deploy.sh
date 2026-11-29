#!/usr/bin/env bash
# Deploy the current working tree to Vercel production.
# Requires VERCEL_TOKEN (store it as an OpenHands secret so it survives a
# sandbox restart) and optionally VERCEL_SCOPE.
set -u
cd "$(dirname "$0")/.." || exit 1

if [ -z "${VERCEL_TOKEN:-}" ]; then
  cat <<'MSG'
deploy: VERCEL_TOKEN is not set.

Get it once from https://vercel.com/account/tokens, then either:
  export VERCEL_TOKEN=...            # this shell only
  # or add it as an OpenHands secret named VERCEL_TOKEN (survives sandbox death)

Re-run with:
  VERCEL_TOKEN=... npm run deploy:prod
MSG
  exit 1
fi

npx vercel --prod --yes --token "$VERCEL_TOKEN" --scope "${VERCEL_SCOPE:-exelynbooks-2481}"
