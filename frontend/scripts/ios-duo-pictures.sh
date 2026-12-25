#!/usr/bin/env bash
# Photographs the app on the iPhone Duo simulator, folded: the page must stay clear of the clock down its
# right side. A picture to look at, not a check. Its runtimes are apart from the general ones that
# ios-simulator-lib.sh picks from, and its two screens each need naming.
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
# On a runner its first launch drew nothing for over two minutes.
sleep 180
# 1 is the outer screen, 3 the inner one. The simulator starts folded, so the inner picture is black.
xcrun simctl io "$UDID" screenshot --display=1 "$OUT/folded.png"
