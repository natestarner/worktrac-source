#!/usr/bin/env bash
# Draws the Home Screen and Lock Screen widgets to PNG files, in the simulator. Nobody here has a Mac, so this
# is how they are looked at before they reach a phone. It draws the views themselves: iOS's own part (the
# tinted recolouring, the round glass) shows only on a phone.
#
#   bash scripts/widget-pictures.sh <App.app> <out dir>
set -euo pipefail
app="$1" out="$(mkdir -p "$2" && cd "$2" && pwd)"
source "$(dirname "$0")/../frontend/scripts/ios-simulator-lib.sh"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
# Run from inside a copy of the extension, so its drawings and symbol are found the way iOS finds them.
cp -R "$app/PlugIns/HuddleWidgets.appex/." "$work"
cd "$(dirname "$0")/../frontend/ios/App"
sdk="$(xcrun --sdk iphonesimulator --show-sdk-path)"
xcrun --sdk iphonesimulator swiftc -sdk "$sdk" -target "$(uname -m)-apple-ios18.0-simulator" -o "$work/pictures" \
  Shared/{HuddleActivity,HuddleMark,OpenHuddle,WeekRules,WeekStore}.swift \
  HuddleWidgets/{HuddleLiveActivity,OpenWidgets,ThisWeekWidget}.swift WidgetPictures/main.swift
# Any device draws the same pictures. The iPad, because mobile-ci.yml has just used it, so it starts quickly.
udid="$(pick iPad)"
xcrun simctl bootstatus "$udid" -b
xcrun simctl spawn "$udid" "$work/pictures" "$out"
ls -l "$out"
xcrun simctl shutdown "$udid" || true
