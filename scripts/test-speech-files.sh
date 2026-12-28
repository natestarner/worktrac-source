#!/usr/bin/env bash
# Makes the spoken files "Say what's next" uses, in the simulator, and checks they can be an alert's sound.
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
xcrun simctl spawn "$udid" "$work/speech" "$out"
