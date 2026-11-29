#!/usr/bin/env bash
# One-shot health report after a sandbox restart.
set -u
cd "$(dirname "$0")/.." || exit 1

PORT="${PORT:-12000}"
ENV_FILE=".env.local"
fail=0

step() { printf '\n== %s ==\n' "$1"; }

step "node"
echo "expected $(cat .nvmrc 2>/dev/null || echo 'n/a') / running $(node -v)"
node -e 'const want=Number(require("fs").readFileSync(".nvmrc","utf8").trim());const have=Number(process.versions.node.split(".")[0]);process.exit(want===have?0:1)' \
  && echo "ok" || { echo "warn: node major differs from .nvmrc"; }

step "dependencies"
[ -d node_modules ] && echo "node_modules present" || { echo "missing: run npm ci"; fail=1; }
[ -f node_modules/.prisma/client/index.js ] && echo "prisma client generated" || { echo "missing: run npx prisma generate"; fail=1; }

step "env (${ENV_FILE})"
if [ -f "$ENV_FILE" ]; then
  for key in DATABASE_URL DIRECT_URL ENCRYPTION_KEY NEXT_PUBLIC_SUPABASE_URL NEXT_PUBLIC_SUPABASE_ANON_KEY SUPABASE_SERVICE_ROLE_KEY; do
    grep -q "^${key}=." "$ENV_FILE" && echo "ok   ${key}" || { echo "MISS ${key}"; fail=1; }
  done
else
  echo "missing ${ENV_FILE}: copy from Vercel (vercel env pull ${ENV_FILE} --environment=production) or from your backup"
  fail=1
fi

step "database"
if [ -f "$ENV_FILE" ]; then
  set -a; . "./${ENV_FILE}"; set +a
  npx prisma migrate status 2>&1 | tail -6 || true
else
  echo "skipped (no ${ENV_FILE})"
fi

step "git"
git status --short | head -20
echo "branch: $(git rev-parse --abbrev-ref HEAD)  head: $(git log --oneline -1)"

step "dev server"
"$(dirname "$0")/dev.sh" status

step "production"
curl -s -o /dev/null -w "exelyn-ai.vercel.app/login -> %{http_code}\n" --max-time 10 https://exelyn-ai.vercel.app/login || true

printf '\n'
if [ "$fail" -eq 0 ]; then echo "doctor: all good"; else echo "doctor: fix the items above"; fi
exit "$fail"
