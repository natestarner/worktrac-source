#!/usr/bin/env bash
# Photographs the Watch app's screens in the simulator, from a made-up workout (HuddleWatch/Demo.swift).
# Nobody here has a Mac, so this is how the Watch app is looked at before it reaches a wrist. CI takes the main
# screens. `all` is for a change to how the app looks, and takes about 35 minutes: every screen on a middle-sized
# Watch, then the ones with the least room on the smallest, the largest, and with the largest text.
#
#   bash scripts/watch-screens.sh <HuddleWatch.app> <out dir> [all]
set -euo pipefail
app="$1" out="$2"
every="connect start noroutine find search nomatch ready first long goal logged resting restup full last hold together chosen pad padstart padlong padreps padtime padnone detail saving edit delete swap
  healthoff workout waiting next now ask switch timed timedwait timedrest timedlist timeddone timeddrop follow followwait everyone summary dimrest dimset dimtimed"
tight="start noroutine find ready long goal resting full hold pad padlong padtime detail saving edit workout healthoff ask timed timeddone follow summary everyone"
id="$(/usr/libexec/PlistBuddy -c 'Print :CFBundleIdentifier' "$app/Info.plist")"
runtime="$(xcrun simctl list runtimes -j | jq -r '[.runtimes[] | select(.isAvailable and (.identifier | contains("watchOS")))] | last | .identifier // empty')"
[ -n "$runtime" ] || { echo "No watchOS simulator on this runner."; exit 1; }
watch=""
trap '[ -z "$watch" ] || xcrun simctl delete "$watch" >/dev/null 2>&1 || true' EXIT

boot() { # <part of the Watch's name>
  local type
  type="$(xcrun simctl list runtimes -j | jq -r --arg r "$runtime" --arg n "$1" '[.runtimes[] | select(.identifier == $r).supportedDeviceTypes[] | select(.name | contains($n))] | last | .identifier // empty')"
  [ -n "$type" ] || { echo "No $1 Watch here."; return 1; }
  [ -z "$watch" ] || xcrun simctl delete "$watch" || true
  watch="$(xcrun simctl create huddle-watch "$type" "$runtime")"
  echo "$type on $runtime"
  xcrun simctl bootstatus "$watch" -b
  xcrun simctl install "$watch" "$app"
  # The first launch is slow, and would be photographed while still opening.
  SIMCTL_CHILD_HUDDLE_DEMO=start xcrun simctl launch "$watch" "$id"
  sleep 20
}

shoot() { # <folder> <screens...>
  local folder="$out/$1" screen
  shift
  mkdir -p "$folder"
  for screen in "$@"; do
    SIMCTL_CHILD_HUDDLE_DEMO="$screen" xcrun simctl launch --terminate-running-process "$watch" "$id"
    sleep 4
    xcrun simctl io "$watch" screenshot "$folder/$screen.png"
  done
}

boot 46mm
# A drawing watchOS can't open shows the dumbbell instead, and no screenshot would tell.
SIMCTL_CHILD_HUDDLE_DEMO=drawings xcrun simctl launch --console-pty --terminate-running-process "$watch" "$id" || true
if [ "${3:-}" != all ]; then
  shoot 46mm start find ready goal resting chosen pad padstart padtime detail saving edit workout timed summary
  # The App Store's Watch pictures: 416 by 496, with the household its iPhone pictures show.
  SIMCTL_CHILD_HUDDLE_DEMO_STORE=1 shoot store start set resting workout timed everyone summary
  if boot 40mm; then shoot 40mm resting pad padlong padtime detail workout; fi
  exit 0
fi
shoot 46mm $every
SIMCTL_CHILD_HUDDLE_DEMO_TEXT=1 shoot large-text $tight
if boot 40mm; then shoot 40mm $tight; fi
if boot 49mm; then shoot 49mm $tight; fi
