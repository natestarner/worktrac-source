#!/usr/bin/env bash
# Looks inside a signed .ipa before it goes to App Store Connect, and fails if Apple would refuse it or
# some Apple Watches couldn't open it. Needs a Mac (PlistBuddy, lipo). Run by the Fastfile's beta lane.
#
#   bash scripts/check-ios-upload.sh <App.ipa>
#
# - Every bundle was built with the iOS or watchOS 27 SDK or later: Apple's rule from April 2027
#   (ITMS-90725), for the Watch app as well as the iPhone's.
# - The Watch app and its face carry both chips: arm64 (Series 9 on) and arm64_32 (every Watch before).
set -euo pipefail

IPA="${1:?usage: check-ios-upload.sh <App.ipa>}"
MIN_SDK=27

dir="$(mktemp -d)"
trap 'rm -rf "$dir"' EXIT
unzip -q "$IPA" 'Payload/*' -d "$dir"
app="$(ls -d "$dir"/Payload/*.app)"
failed=0

check() { # <bundle> <chip>...
  local bundle="$1" sdk major binary archs chip
  shift
  if [ ! -d "$bundle" ]; then
    echo "::error::$(basename "$bundle") is not in the app."
    failed=1
    return
  fi
  sdk="$(/usr/libexec/PlistBuddy -c 'Print :DTSDKName' "$bundle/Info.plist")"
  binary="$bundle/$(/usr/libexec/PlistBuddy -c 'Print :CFBundleExecutable' "$bundle/Info.plist")"
  archs="$(lipo -archs "$binary")"
  echo "$(basename "$bundle"): $sdk, $archs"
  major="$(sed -E 's/^[a-z]+([0-9]+).*/\1/' <<<"$sdk")"
  if [ "$major" -lt "$MIN_SDK" ]; then
    echo "::error::$(basename "$bundle") was built with $sdk; Apple needs $MIN_SDK or later."
    failed=1
  fi
  for chip in "$@"; do
    if [[ " $archs " != *" $chip "* ]]; then
      echo "::error::$(basename "$bundle") lacks $chip."
      failed=1
    fi
  done
}

check "$app" arm64
check "$app/PlugIns/HuddleWidgets.appex" arm64
check "$app/Watch/HuddleWatch.app" arm64 arm64_32
check "$app/Watch/HuddleWatch.app/PlugIns/HuddleWatchFace.appex" arm64 arm64_32

exit "$failed"
