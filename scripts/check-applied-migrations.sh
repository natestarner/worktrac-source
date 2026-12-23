#!/usr/bin/env bash
# Refuses a change to a Flyway migration that has already been applied: edited, renamed or deleted.
#
# Flyway records each migration's checksum when it runs, and refuses to start on a mismatch. So an
# edit to an old file is a backend that will not boot, on every database that already ran it. "Applied"
# here means "on main": a merge to main deploys to lower. A migration still only on your branch is free
# to change.
#
#   bash scripts/check-applied-migrations.sh          CI: the whole branch against main
#   bash scripts/check-applied-migrations.sh --hook   Claude Code PreToolUse: one tool call, before it
#                                                     runs (payload on stdin; exit 2 blocks it)
#
# The hook is an early warning and reads shell commands by pattern, so it can miss a roundabout edit;
# CI compares the files themselves. The hook lets everything through on its own breakage (no git, no
# main to compare with): a tooling problem must not wedge a session.
set -uo pipefail

ROOT="${CLAUDE_PROJECT_DIR:-$(cd "$(dirname "$0")/.." && pwd)}"
DIR="backend/src/main/resources/db/migration"

main_ref() {
  local ref
  for ref in origin/main main; do
    git -C "$ROOT" rev-parse -q --verify "$ref^{commit}" >/dev/null 2>&1 && { echo "$ref"; return 0; }
  done
  return 1
}

explain() {
  echo "Already-applied migration changed: $1"
  echo ""
  echo "Flyway stores each migration's checksum when it runs, so the backend refuses to start on every"
  echo "database that has already run this one. Leave the file as it is on main and put the change in a"
  echo "NEW migration, numbered after the last one (.claude/rules/flyway-tsql.md)."
}

if [ "${1:-}" = "--hook" ]; then
  # No jq: stock Git-for-Windows bash has none (see resilience-stop-hook.sh). JSON writes a Windows
  # path's separators as \\, so they are folded to / before matching.
  PAYLOAD=$(cat 2>/dev/null || true)
  case "$PAYLOAD" in *V[0-9]*__*.sql* | *db/migration* | *migration\\\\*) ;; *) exit 0 ;; esac
  REF=$(main_ref) || exit 0

  # The value of a top-level-looking string key: up to the first unescaped quote. A key inside another
  # string has its quotes escaped, so it does not match.
  value_of() { printf '%s' "$PAYLOAD" | tr '\n' ' ' | sed -nE 's/.*[{,][[:space:]]*"'"$1"'"[[:space:]]*:[[:space:]]*"(([^"\\]|\\.)*)".*/\1/p' | sed 's#\\\\#/#g'; }

  case "$(value_of tool_name)" in
    Bash)
      COMMAND=$(value_of command)
      NAME='[^[:space:]"'"'"';|&]*'
      WRITES='(^|[^[:alnum:]_-])(rm|mv|truncate|tee|unlink)[[:space:]]|(sed|perl)[[:space:]][^;|&]*-[a-zA-Z]*i|>[[:space:]]*\\?"?'"$NAME"'V[0-9]+__'
      printf '%s' "$COMMAND" | grep -Eq "$WRITES" || exit 0
      NAMES=$(printf '%s' "$COMMAND" | grep -oE 'V[0-9]+__[A-Za-z0-9_]+\.sql' | sort -u)
      # A wildcard over the folder reaches every applied one.
      printf '%s' "$COMMAND" | grep -Eq 'db/migration/?[^[:space:]]*\*' && NAMES="$NAMES every file in $DIR"
      case "$NAMES" in *"every file"*) explain "$DIR/*" >&2; exit 2 ;; esac
      ;;
    *)
      NAMES=$(value_of file_path | grep -oE 'db/migration/V[0-9]+__[^/]+\.sql$' | sed 's#.*/##')
      ;;
  esac
  for NAME in $NAMES; do
    if git -C "$ROOT" cat-file -e "$REF:$DIR/$NAME" 2>/dev/null; then
      explain "$NAME" >&2
      exit 2
    fi
  done
  exit 0
fi

# CI. On main itself the comparison is with the commit before; anywhere else, with where the branch
# left main. Never passes because it could not look.
REF=$(main_ref) || { echo "No main branch here to compare with (a shallow checkout?)." >&2; exit 1; }
BASE=$(git -C "$ROOT" merge-base HEAD "$REF") || { echo "HEAD and $REF share no history (a shallow checkout?)." >&2; exit 1; }
[ "$BASE" = "$(git -C "$ROOT" rev-parse HEAD)" ] && BASE=$(git -C "$ROOT" rev-parse HEAD^)

# --no-renames: a rename reads as a delete and an add. Everything but A (added) is a change to a file
# that main already had.
CHANGED=$(git -C "$ROOT" diff --no-renames --name-only --diff-filter=a "$BASE" HEAD -- "$DIR") || exit 1
if [ -n "$CHANGED" ]; then
  explain "$(echo "$CHANGED" | sed 's#.*/##' | tr '\n' ' ')" >&2
  exit 1
fi
echo "No applied migration was changed."
