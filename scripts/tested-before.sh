#!/usr/bin/env bash
# Has a CI check already passed on exactly these files? If so, running it again proves nothing new.
#
# The key is a hash of the git object ids of the given paths, so it matches only when every byte under
# them is the same. A check that passes uploads an artifact named <prefix>-<key> (ci.yml's backend-ci,
# mobile-ci.yml); this looks for one. Artifacts expire after 7 days, so nothing is trusted for longer
# than that, while base images and the like move on underneath.
#
# Only an artifact from a run of THIS repository's own branches counts. The repo is public, and a
# fork's PR could upload one under any name.
#
# Anything it can't establish means "not tested": a wrong answer can only cost time.
#
#   bash scripts/tested-before.sh <prefix> <path>...
#
# Writes to $GITHUB_OUTPUT: name=<prefix>-<key> and tested=true|false. Needs GH_TOKEN (actions:read).
# Runs locally too, read-only, with GITHUB_REPOSITORY set.
set -euo pipefail

prefix="${1:?artifact prefix}"
shift
[ "$#" -gt 0 ] || { echo "No paths given" >&2; exit 2; }
repo="${GITHUB_REPOSITORY:?GITHUB_REPOSITORY is required}"
output="${GITHUB_OUTPUT:-/dev/stdout}"

ids=""
for path in "$@"; do
  # Fails here, loudly, if a path is renamed away: a missing path would make every version look alike.
  ids+="$path $(git rev-parse "HEAD:$path")"$'\n'
done
name="$prefix-$(printf '%s' "$ids" | sha256sum | cut -c1-40)"

run=$(gh api "repos/$repo/actions/artifacts?name=$name&per_page=100" --jq '
  [.artifacts[]
    | select(.expired == false)
    | select(.workflow_run.repository_id != null)
    | select(.workflow_run.head_repository_id == .workflow_run.repository_id)
  ][0].workflow_run.id // empty' 2>/dev/null) || run=""

echo "name=$name" >> "$output"
if [ -n "$run" ]; then
  echo "::notice title=Already tested::These exact files passed in run $run ($name)."
  echo "tested=true" >> "$output"
else
  echo "No earlier pass for $name."
  echo "tested=false" >> "$output"
fi
