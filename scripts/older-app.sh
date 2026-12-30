#!/usr/bin/env bash
# Runs an App Store version people may still have against THIS worktree's server: that version's own app and
# its own @critical tests, then e2e/older-app/ (a household where one person has today's app and another has
# the older one). A server change that breaks an app already on people's phones fails here.
#
#   bash scripts/up.sh                      # first: today's server (restart it after a backend change)
#   bash scripts/older-app.sh 2.4.0         # one version from e2e/older-app/versions.txt
#   bash scripts/older-app.sh 2.4.0 --all   # that version's whole suite, about half an hour
#   bash scripts/older-app.sh 2.4.0 --grep "standing note"   # anything else goes to Playwright
#
# What it can't show: the iPhone's own parts (Siri, the Watch, notifications) and Safari's engine. It is the
# version's web app in Chromium, which is what the iPhone app holds and what talks to the server.
set -euo pipefail
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"
# shellcheck disable=SC1091
source "$SCRIPT_DIR/worktree-env.sh"

VERSIONS="$REPO_ROOT/e2e/older-app/versions.txt"
version="${1:-}"
commit=$(awk -v v="$version" '$1 == v { print $3 }' "$VERSIONS")
if [ -z "$commit" ]; then
  echo "Usage: bash scripts/older-app.sh <version> [--all | Playwright options]. Versions:" >&2
  grep -v '^#' "$VERSIONS" >&2
  exit 2
fi
shift
if [ "${1:-}" = "--all" ]; then
  shift
elif [ "$#" -eq 0 ]; then
  set -- --grep '@critical|@older-app'
fi

if ! curl -sf -o /dev/null --max-time 5 "http://localhost:$BACKEND_PORT/actuator/health"; then
  echo "Today's server isn't running on :$BACKEND_PORT. Start it first: bash scripts/up.sh" >&2
  exit 1
fi

# The version's code, once. A shallow clone (CI) doesn't have the commit yet.
APP="${TMPDIR:-/tmp}/huddle-older-app/$version-$commit"
if [ ! -f "$APP/.ready" ]; then
  cd "$REPO_ROOT"
  git cat-file -e "$commit^{commit}" 2>/dev/null || git fetch --quiet --depth=1 origin "$commit"
  rm -rf "$APP"
  mkdir -p "$APP"
  git archive "$commit" frontend e2e | tar -x -C "$APP"
  (cd "$APP/frontend" && npm ci --no-audit --no-fund)
  (cd "$APP/e2e" && npm ci --no-audit --no-fund)
  touch "$APP/.ready"
fi
rm -rf "$APP/e2e/older-app"
cp -R "$REPO_ROOT/e2e/older-app" "$APP/e2e/older-app"
[ -n "${E2E_CHROMIUM:-}" ] || (cd "$APP/e2e" && npx playwright install chromium)

cd "$APP/frontend"
APP_COMMIT="$commit" FRONTEND_PORT="$OLDER_APP_PORT" node node_modules/vite/bin/vite.js > "$APP/frontend.log" 2>&1 &
app_pid=$!
trap 'kill "$app_pid" 2>/dev/null || true' EXIT
for _ in $(seq 1 30); do
  curl -sf -o /dev/null --max-time 5 "http://localhost:$OLDER_APP_PORT" && break
  sleep 1
done
kill -0 "$app_pid" 2>/dev/null || { echo "The $version app didn't start:" >&2; tail -20 "$APP/frontend.log" >&2; exit 1; }

echo "=== The $version app (:$OLDER_APP_PORT) against today's server (:$BACKEND_PORT) ==="
cd "$APP/e2e"
E2E_BASE_URL="http://localhost:$OLDER_APP_PORT" E2E_BACKEND_URL="http://localhost:$BACKEND_PORT" \
  E2E_TEST_SUPPORT_KEY="${E2E_TEST_SUPPORT_KEY:-local-dev-only-e2e-test-key-do-not-use-elsewhere}" \
  npx playwright test -c older-app/playwright.config.ts "$@"
