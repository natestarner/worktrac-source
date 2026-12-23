#!/usr/bin/env bash
# Splits the backend test classes across CI runners (ci.yml's backend-tests job). Each runner is its
# own JVM with its own SQL Server container, so this gets the speed of parallelism without two test
# classes ever sharing a JVM -- which is what .claude/rules/backend-tests.md forbids, and why
# junit-platform.properties stays at parallelism 1.
#
# There is no list to keep up to date: classes are found by the names Surefire itself runs by default,
# so a new test class lands on a shard the moment it exists. Weights are rough on purpose (a Spring
# context and a migrated database cost about as much as eight tests).
#
#   bash scripts/backend-test-shard.sh list 1 3    # the classes on shard 1 of 3, as Surefire includes
#   bash scripts/backend-test-shard.sh verify 1 3  # after a run: every one of those classes reported
set -euo pipefail

mode="${1:?list or verify}"
shard="${2:?shard number, from 1}"
total="${3:?number of shards}"
[ "$shard" -ge 1 ] && [ "$shard" -le "$total" ] || { echo "Shard $shard of $total doesn't exist" >&2; exit 2; }

cd "$(dirname "$0")/../backend"
tests=src/test/java

list() {
  # Surefire's default includes: Test*, *Test, *Tests, *TestCase. An abstract base class holds no
  # tests of its own.
  find "$tests" -name '*.java' | LC_ALL=C sort | while IFS= read -r file; do
    case "$(basename "$file" .java)" in Test* | *Test | *Tests | *TestCase) ;; *) continue ;; esac
    grep -qE '^(public )?abstract class' "$file" && continue
    cases=$(grep -cE '@(Test|ParameterizedTest|RepeatedTest|TestFactory)\b' "$file" || true)
    [ "$cases" -gt 0 ] || continue
    weight=$cases
    grep -q 'extends AbstractIntegrationTest' "$file" && weight=$((cases + 8))
    printf '%s %s\n' "$weight" "${file#"$tests"/}"
  done | LC_ALL=C sort -k1,1nr -k2,2 |
    # Heaviest first, each onto the lightest shard so far.
    awk -v want="$shard" -v total="$total" '{
      low = 1
      for (i = 2; i <= total; i++) if (load[i] < load[low]) low = i
      load[low] += $1
      if (low == want) print $2
    }'
}

case "$mode" in
  list) list ;;
  verify)
    # Guards the split itself: a class Surefire was given but silently didn't run would otherwise
    # leave a green check over untested code.
    count=0
    missing=0
    while IFS= read -r class; do
      count=$((count + 1))
      name=$(echo "${class%.java}" | tr / .)
      # A class whose tests are all @Nested reports under Outer$Inner.
      if ! compgen -G "target/surefire-reports/TEST-$name.xml" > /dev/null &&
        ! compgen -G "target/surefire-reports/TEST-$name\$*.xml" > /dev/null; then
        echo "::error::$name is on shard $shard/$total but produced no test report" >&2
        missing=1
      fi
    done < <(list)
    [ "$count" -gt 0 ] || { echo "::error::Shard $shard/$total holds no test classes" >&2; exit 1; }
    [ "$missing" -eq 0 ] || exit 1
    echo "All $count test classes on shard $shard/$total ran."
    ;;
  *) echo "Unknown mode: $mode" >&2; exit 2 ;;
esac
