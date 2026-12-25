#!/usr/bin/env bash
# Photographs the app on the iPhone Duo simulator, one picture per screen that is showing something. Its
# runtimes are apart from the general ones ios-simulator-lib.sh picks from, and its two screens each need
# naming. Pictures to look at, not a check.
#
# Usage: bash scripts/ios-duo-pictures.sh <path/to/App.app> <out-dir>
set -euo pipefail

APP="$1"
OUT="$2"
mkdir -p "$OUT"
BUNDLE_ID=$(/usr/libexec/PlistBuddy -c 'Print :CFBundleIdentifier' "$APP/Info.plist")

UDID=$(xcrun simctl list devices available -j | jq -r '[.devices[][] | select(.name | startswith("iPhone Duo"))] | last | .udid // empty')
[ -n "$UDID" ] || { echo "No iPhone Duo simulator on this runner."; exit 1; }

xcrun simctl boot "$UDID"
trap 'xcrun simctl shutdown "$UDID" || true' EXIT
xcrun simctl bootstatus "$UDID" -b
xcrun simctl install "$UDID" "$APP"
xcrun simctl launch "$UDID" "$BUNDLE_ID"
sleep 20
xcrun simctl io "$UDID" enumerate | tee "$OUT/displays.txt"

taken=0
for display in internal external 1 2 3; do
  if xcrun simctl io "$UDID" screenshot --display="$display" "$OUT/$display.png"; then taken=$((taken + 1)); fi
done
[ "$taken" -gt 0 ]
