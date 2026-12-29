#!/usr/bin/env bash
# The Watch app's rules and the iPhone's queue of Watch sets, compiled and run without a simulator.
# Needs only a Swift compiler (any Mac runner; on Linux, `swiftc` on the PATH).
set -euo pipefail
cd "$(dirname "$0")/../frontend/ios/App"
out="$(mktemp -d)"
trap 'rm -rf "$out"' EXIT
swiftc -o "$out/watch-rules" Shared/WatchItem.swift App/WatchQueue.swift App/WatchCard.swift HuddleWatch/{WatchWorkout,TimedRun,ExerciseSearch}.swift \
  WatchTests/main.swift
"$out/watch-rules" ../../../shared/exercise-search/cases.json ../../../shared/timed-player/cases.json
