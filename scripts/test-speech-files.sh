#!/usr/bin/env bash
# Makes the spoken files "Voice cues" uses, in the simulator, and checks they can be an alert's sound.
#
#   bash scripts/test-speech-files.sh <out dir>
set -euo pipefail
out="$(mkdir -p "$1" && cd "$1" && pwd)"
source "$(dirname "$0")/../frontend/scripts/ios-simulator-lib.sh"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
cd "$(dirname "$0")/../frontend/ios/App"
sdk="$(xcrun --sdk iphonesimulator --show-sdk-path)"
xcrun --sdk iphonesimulator swiftc -sdk "$sdk" -target "$(uname -m)-apple-ios15.0-simulator" -o "$work/speech" \
  App/SpokenSounds.swift SpeechTests/main.swift
udid="$(pick iPad)"
xcrun simctl bootstatus "$udid" -b
# The app gives a voice ten seconds and goes on without it (SpokenSounds.swift), which is right on a phone. A simulator
# that took five minutes to start hasn't loaded its voice by then (2026-12-31, 2027-01-01), so it is asked again. A name
# that can't be made into a file fails every time.
for try in 1 2 3; do
  if xcrun simctl spawn "$udid" "$work/speech" "$out"; then exit 0; fi
  [ "$try" = 3 ] || { echo "No file yet. Asking again in 20 seconds."; sleep 20; }
done
exit 1
