#!/usr/bin/env bash
# Checkpoint every change to GitHub main. Run before the sandbox can die.
set -u
cd "$(dirname "$0")/.." || exit 1

MESSAGE="${1:-wip: checkpoint $(date -u +%Y-%m-%dT%H:%M:%SZ)}"

git add -A
if git diff --cached --quiet; then
  echo "save: nothing to commit"
else
  git -c user.name="${GIT_AUTHOR_NAME:-openhands}" \
      -c user.email="${GIT_AUTHOR_EMAIL:-openhands@all-hands.dev}" \
      commit -q -m "$MESSAGE"
  echo "save: committed $(git log --oneline -1)"
fi

if git push origin HEAD:main; then
  echo "save: pushed to origin/main"
else
  echo "save: push failed (check the remote credentials), commit is local only"
  exit 1
fi
