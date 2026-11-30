#!/usr/bin/env bash
# Push every runtime variable from .env.local to the linked Vercel project.
# Requires VERCEL_TOKEN (https://vercel.com/account/tokens), which is also the
# credential used by scripts/deploy.sh.
#
#   VERCEL_TOKEN=... bash scripts/sync-vercel-env.sh          # write
#   VERCEL_TOKEN=... bash scripts/sync-vercel-env.sh --check  # only report
set -u
cd "$(dirname "$0")/.." || exit 1

SCOPE=${VERCEL_SCOPE:-exelynbooks-2481}
MODE=${1:-write}

if [ -z "${VERCEL_TOKEN:-}" ]; then
  echo "VERCEL_TOKEN is not set. Create one at https://vercel.com/account/tokens." >&2
  exit 1
fi
if [ ! -f .env.local ]; then
  echo ".env.local not found; it is the source of truth for these values." >&2
  exit 1
fi

vc() {
  npx --yes vercel@latest "$@" --token "$VERCEL_TOKEN" --scope "$SCOPE"
}

# Values that must differ from the local file in a hosted runtime.
declare -A OVERRIDES=(
  [NEXT_PUBLIC_APP_URL]="https://exelyn-ai.vercel.app"
  [OPENROUTER_MODEL]="exelyn-auto-free"
)

# Never copied automatically: GITHUB_TOKEN is a repo-scoped credential the GitHub
# Models gateway would use as a raw API key (set a models-only PAT by hand if that
# gateway should stay enabled), and the E2B/SANDBOX_PROVIDER keys are no longer
# read by any code path.
SKIP_PATTERN="GITHUB_TOKEN|E2B_API_KEY|E2B_TEMPLATE|SANDBOX_PROVIDER"

targets="production,preview,development"

existing=$(vc env ls production 2>/dev/null | awk 'NF>=2 {print $1}' | sort -u)

synced=0
skipped=0
while IFS= read -r line || [ -n "$line" ]; do
  case "$line" in ''|\#*) continue ;; esac
  key=${line%%=*}
  value=${line#*=}
  case "$key" in *[!A-Z0-9_]*) continue ;; esac
  if printf '%s' "$key" | grep -Eq "^($SKIP_PATTERN)$"; then
    echo "skip   $key (not pushed automatically)"
    skipped=$((skipped + 1))
    continue
  fi
  if [ -z "$value" ]; then
    echo "skip   $key (empty locally)"
    skipped=$((skipped + 1))
    continue
  fi
  # .env files may quote values; Vercel stores the raw string.
  case "$value" in
    \"*\") value=${value#\"}; value=${value%\"} ;;
    \'*\') value=${value#\'}; value=${value%\'} ;;
  esac
  value=${OVERRIDES[$key]:-$value}

  if [ "$MODE" = "--check" ]; then
    if printf '%s\n' "$existing" | grep -qx "$key"; then
      echo "ok     $key"
    else
      echo "MISSING $key"
    fi
    continue
  fi

  # NEXT_PUBLIC_* values are inlined into the client bundle by design.
  case "$key" in NEXT_PUBLIC_*) vtype=config ;; *) vtype=secret ;; esac
  if printf '%s' "$value" | vc env add "$key" --environment "$targets" --type "$vtype" --force --yes >/dev/null 2>&1; then
    :
  else
    echo "failed $key" >&2
    exit 1
  fi
  echo "synced $key"
  synced=$((synced + 1))
done < .env.local

echo "---"
echo "synced=$synced skipped=$skipped mode=$MODE"
