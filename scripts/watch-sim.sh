#!/usr/bin/env bash
# The iPhone and the Apple Watch together, without either: the Watch's rules and the iPhone's queue compiled
# for this machine (frontend/ios/App/WatchSim), the real page beside them (frontend/src/watchSim), and a link
# between the two that delays, repeats and reorders what they say.
# Needs a Swift compiler, as scripts/test-watch-rules.sh does.
#
#   bash scripts/watch-sim.sh                    the short tests and 40 random sessions of each kind
#   WATCH_SIM_SEEDS=200 bash scripts/watch-sim.sh
#   WATCH_SIM_FIRST=22 WATCH_SIM_SEEDS=1 WATCH_SIM_TRACE=1 bash scripts/watch-sim.sh -t "started on the Watch"
set -euo pipefail
root="$(cd "$(dirname "$0")/.." && pwd)"
out="$(mktemp -d)"
trap 'rm -rf "$out"' EXIT
(cd "$root/frontend/ios/App" && swiftc -O -o "$out/watch-sim" Shared/WatchItem.swift App/WatchQueue.swift App/WatchCard.swift \
  HuddleWatch/{WatchWorkout,TimedRun}.swift WatchSim/main.swift)
cd "$root/frontend"
WATCH_SIM="$out/watch-sim" npx vitest run src/watchSim "$@"
