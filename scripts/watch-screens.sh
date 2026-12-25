#!/usr/bin/env bash
# Photographs the Watch app's screens in the simulator, from a made-up workout (HuddleWatch/Demo.swift).
# Nobody here has a Mac, so this is how the Watch app is looked at before it reaches a wrist.
#
#   bash scripts/watch-screens.sh <HuddleWatch.app> <out dir>
set -euo pipefail
app="$1" out="$2"
mkdir -p "$out"
runtime="$(xcrun simctl list runtimes -j | jq -r '[.runtimes[] | select(.isAvailable and (.identifier | contains("watchOS")))] | last | .identifier // empty')"
[ -n "$runtime" ] || { echo "No watchOS simulator on this runner."; exit 1; }
type="$(xcrun simctl list runtimes -j | jq -r --arg r "$runtime" '[.runtimes[] | select(.identifier == $r).supportedDeviceTypes[] | select(.name | test("Series .*4[0-9]mm"))] | last | .identifier')"
watch="$(xcrun simctl create huddle-watch "$type" "$runtime")"
trap 'xcrun simctl delete "$watch" >/dev/null 2>&1 || true' EXIT
echo "$type on $runtime"
xcrun simctl bootstatus "$watch" -b
xcrun simctl install "$watch" "$app"
id="$(/usr/libexec/PlistBuddy -c 'Print :CFBundleIdentifier' "$app/Info.plist")"
for screen in connect routines noroutine search set hold rest moveon ready next timed timedrest untildone timeddone everyone controls summary; do
  SIMCTL_CHILD_HUDDLE_DEMO="$screen" xcrun simctl launch --terminate-running-process "$watch" "$id"
  sleep 6
  xcrun simctl io "$watch" screenshot "$out/$screen.png"
done
