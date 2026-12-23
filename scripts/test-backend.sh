#!/usr/bin/env bash
# Backend test tiers. Every integration test class (Spring context + database) extends
# AbstractIntegrationTest and is tagged "integration" -- this is what lets the fast unit tier
# below skip all 24 of them (no container, no database, no Spring context) via Surefire's
# built-in -DexcludedGroups support, with zero extra pom.xml config needed.
#
# Usage:
#   bash scripts/test-backend.sh unit     # ~10s -- no container, no DB, no Spring context
#   bash scripts/test-backend.sh related  # the test classes this branch's backend changes touch; the
#                                         # check before a PR, which then runs everything, faster
#   bash scripts/test-backend.sh        # full mvn verify (default) -- singleton container,
#                                       # per-class database, class-level parallelism
set -euo pipefail
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"

cd "$REPO_ROOT/backend"

if [ "${1:-}" = "unit" ]; then
  mvn test -DexcludedGroups=integration
elif [ "${1:-}" = "related" ]; then
  # Changed test classes, plus every test in a changed class's own package or that names one. A quick
  # first look, not proof: the PR's backend-ci runs the whole suite.
  base=$(git merge-base HEAD origin/main)
  changed=$({ git diff --name-only --diff-filter=d "$base" -- .; git ls-files --others --exclude-standard -- . | sed 's#^#backend/#'; } | sed 's#^backend/##' | sort -u)
  related=$(
    while IFS= read -r file; do
      case "$file" in
        src/test/java/*.java) echo "$file" ;;
        src/main/java/*.java)
          package="src/test/java/${file#src/main/java/}"
          find "$(dirname "$package")" -maxdepth 1 -name '*Test.java' 2>/dev/null || true
          grep -rlw --include='*Test.java' "$(basename "$file" .java)" src/test/java || true
          ;;
      esac
    done <<<"$changed" | xargs -r -n1 basename | sed -n 's/\.java$//p' | grep -E '(^Test|Tests?$|TestCase$)' |
      grep -v '^Abstract' | sort -u | paste -sd, -
  ) || true
  if [ -z "$related" ]; then
    echo "No backend test is related to this branch's changes."
    exit 0
  fi
  echo "Running: $related"
  mvn test -Dtest="$related"
else
  mvn verify
fi
