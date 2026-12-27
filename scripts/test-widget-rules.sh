#!/usr/bin/env bash
# The "This week" widget's rules, compiled and run without a simulator.
# Needs only a Swift compiler (any Mac runner; on Linux, `swiftc` on the PATH).
set -euo pipefail
cd "$(dirname "$0")/../frontend/ios/App"
out="$(mktemp -d)"
trap 'rm -rf "$out"' EXIT
swiftc -o "$out/widget-rules" Shared/WeekRules.swift WidgetTests/main.swift
"$out/widget-rules"
