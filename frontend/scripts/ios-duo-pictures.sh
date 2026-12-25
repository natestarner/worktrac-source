#!/usr/bin/env bash
# Photographs the app on the iPhone Duo simulator, folded. Its
# runtimes are apart from the general ones ios-simulator-lib.sh picks from, and its two screens each need
# naming. Pictures to look at, not a check.
#
# Usage: bash scripts/ios-duo-pictures.sh <path/to/App.app> <out-dir>
set -euo pipefail

APP="$1"
OUT="$2"
mkdir -p "$OUT"
# The app may be built with an Xcode older than the iPhone Duo; its simulator needs the newest one here.
DEVELOPER_DIR="$(ls -d /Applications/Xcode_27.*.app | grep -vi -e beta -e candidate | sort -V | tail -1)/Contents/Developer"
export DEVELOPER_DIR
BUNDLE_ID=$(/usr/libexec/PlistBuddy -c 'Print :CFBundleIdentifier' "$APP/Info.plist")

UDID=$(xcrun simctl list devices available -j | jq -r '[.devices[][] | select(.name | startswith("iPhone Duo"))] | last | .udid // empty')
[ -n "$UDID" ] || { echo "No iPhone Duo simulator on this runner."; exit 1; }

xcrun simctl boot "$UDID"
trap 'xcrun simctl shutdown "$UDID" || true' EXIT
xcrun simctl bootstatus "$UDID" -b
xcrun simctl install "$UDID" "$APP"
xcrun simctl launch "$UDID" "$BUNDLE_ID"
sleep 20
# 1 is the outer screen, 3 the inner one. The simulator starts folded, so the inner picture is black.
xcrun simctl io "$UDID" screenshot --display=1 "$OUT/folded.png"
