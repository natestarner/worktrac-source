# Loop 4: near-term design updates, empty sets, the family-start flake

Branch: `feat-near-term-design` · PR: (draft, see the PR list) ·
Worktree: `.claude/worktrees/feat-near-term-design`
Brief allows /deploy-to-lower after a clean round: yes
Migration approved by Nate: none needed

## Plan (as received, Dec 21, 2026)

Duet's brief (this session's first message) and the plan doc
https://claude.ai/artifact/44ioHZHfxfQpvsuWm4vQEE ("Huddle build loop 4: near-term design updates and
empty sets", checked against main 5980347). Hand-offs, the look to match:

- Near-term design updates: https://claude.ai/artifact/WqT7U2u6JovNEDSVGLsJuQ (D1-D8)
- Empty sets column, option A: https://claude.ai/artifact/Vb7D8yfxASKLQV9dPxEpTC (D10)

Build order: D9 spelling, D1 pills, D2 timed bar, D3 player, D4 routine cards + Routines toolbar,
D5 History, D6 Log landing, D7 exercise screen, D10 empty sets, D8 shared link page, D11 flaky test.

Nate's decisions (Dec 21): Q1 a 512 px drawing set for all 460 keys, bundled beside
`public/exercise-images` (App Store app has every file; web caches as seen), lists keep 168 px.
Q2 no handle and no pull-up tray: a tap or swipe up opens the player; in a family run "2 of 3"
still opens the checks. Q3 one loop, one PR.

## What main has (checked at 5980347)

- Drawings: `../huddle-exercise-thumbnails/final/512/` already holds all 460 keys (exported Dec 4,
  the same key list as `public/exercise-images`), 15 MB as exported (master quality). Re-encoded at
  the app's list quality (WebP q80, alpha 80, as `finalize.py`'s APP_THUMB does for 168 px):
  9.2 MB. `finalize.py` does not need to run again.
- Web cache: `vite.config.js`'s `exercise-images` CacheFirst entry has `maxEntries: 400`, below the
  460-picture library since #680 (pre-existing: the oldest-used pictures can be evicted).
- App Store listing URL: not in the app; marketing uses
  `https://apps.apple.com/us/app/huddle-workout-tracker/id6826555272`.
- Log landing: "Previously Logged" sits under Favorites (not in the mockup). The favorite's last
  line can come from `deriveExerciseSummaryFromHistory` over `useHistory(personId, { fetch: false })`:
  the History already on the device, no request.
- History blocks: `blockHeightEstimate.js` is fitted to the block's layout in WebKit; a new card
  layout means re-measuring and re-fitting it (frontend-core.md).
- D11: see "D11 findings" below.

## D11 findings (Dec 21, before building)

Lower deploy run 50846714402 (worktrac-deploy, `e2e-changed`, 423 tests): lie-fi, hard-offline
and pinned-offline all failed their first try at the same moment, each still showing
"3 changes waiting to sync" after 15 s; online passed. Retries: lie-fi and hard-offline passed,
pinned-offline failed again and passed on retry 2.

- The report keeps traces only for the first retry, so the failed first attempts have no network
  log, only snapshots. All three snapshots say "3 changes waiting to sync": not one of the three
  queued writes (Nate's set, Sam's set, the run's end) landed in 15 s.
- The retry traces show the drain is serial and slow on a loaded lower: each POST live-sets took
  3.5-6.5 s, and each landed write starts two History syncs (one per person) that run beside the
  next write. Drain after reconnect: 11-14 s.
- The lie-fi retry also shows Duet's lead: the first set failed at 08.4 s, the network came back by
  09.4 s, and the set waited in its backoff until 12.4 s. That wait can reach 30 s
  (`retryDelay` cap); `flushOutbox` resumes paused writes and restarts errored ones, never one
  mid-backoff.

## Decisions and pushback

- Dec 21: critique and questions sent to Duet and Nate.

## Out of scope (flagged, not built)

- Person colors (needs a migration), iPad-sideways two-column player, bottom tabs, marketing site.

## Seeded for testing

(after round 1 build)

## Rounds

(none yet)

## Status

Critique sent; waiting on answers before building.
