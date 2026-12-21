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

## D11 report (for Duet and Nate, before anything is built)

**Recommendation: do not change the retry timing.** The 30 s cap is not what makes this spec flaky,
and a 5 s cap would not change this test at all. What does fail is the drain itself on a loaded
lower, against a 15 s budget. Proposed fix: give this spec a longer drain budget (below). That is a
test change, so per the round rules it waits for a passing round.

### Why the cap is not the cause

- TanStack waits `retryDelay(failureCount)` before each retry, counting from 0: **1 s, 2 s, 4 s, 8 s,
  16 s, then 30 s**. A 5 s cap changes only the 4th retry onward. The ~3 s lie-fi wait in the trace
  is the first two retries (1 s + 2 s), the same under any cap of 4 s or more.
- **Hard-offline and pinned-offline have no backoff at all.** Offline, a write is paused rather than
  failed, and reconnecting resumes it at once (`flushOutbox`). Both modes failed the same way as
  lie-fi: three writes still queued after 15 s. Only the drain explains all three modes.
- The drain: three serial writes (Nate's set, Sam's set, the run's end). Each POST took
  3.5–6.5 s on lower during the 423-test run (1 vCPU, one replica, many workers), so 10.5–19.5 s in
  all, against `parity.ts`'s `waitForOutboxDrain(page)` default of 15 s. Online passed because its
  writes go out one at a time while the spec runs, not all at once at the end.

### Every reader of `retryDelay` and the 30 s cap

| Where | What | Touched by a cap change? |
|---|---|---|
| `queryClient.js` LOG_SET | `Math.min(1000 * 2 ** attempt, 30000)` | yes |
| `queryClient.js` CREATE_EXERCISE | same | yes |
| `queryClient.js` `durable()` | same, for EDIT_SET, DELETE_SET, SAVE_NOTE, END_WORKOUT, FAVORITE, END_ROUTINE_RUN, START_WORKOUT | yes |
| `AuthContext.jsx` `RECONNECT_RETRY_MAX_MS` | boot `/me` retry with no snapshot (its own constant, "same shape") | no |
| Query defaults | reads: `retry: 2`, TanStack's default delay | no |
| `reachabilityProbe.js` | the pinned-offline heartbeat's own backoff | no |

No unit or e2e test pins the delay (searched for `retryDelay` and `2 ** attempt`).

### History

`git log -S "30000"` and `-S retryDelay` on the frontend: the formula arrived with the outbox in
#89 (Jul 2026) and has not changed since. #95 and #85 only moved or referenced it. The timing
changes Nate remembers seesawing are elsewhere: History sync (#343 and its follow-ups), the live
session's `staleTime`, and the warm.

### If we did cap it anyway (not recommended for this flake)

There is a real but separate effect: after a lie-fi spell longer than ~30 s, a write can sit up to
30 s in its backoff after the signal comes back, because nothing can cut a TanStack retry's sleep
short. A 5 s cap would bound that at 5 s. What it costs:
- **Backend down:** each device retries every 5 s instead of every 30 s, six times the requests
  against a server that is already struggling. A cold start (~35 s) or a DB outage is met by a
  steady stream of 503s and aborts.
- **Many devices:** after a prod outage every queued device retries in lockstep every 5 s, with no
  jitter. Small today, and a thundering herd as Huddle grows.
- **Ordering and duplicates:** unchanged. The scope is still serial and every create is
  idempotency-keyed.
- **Battery and data:** a small request every 5 s for as long as lie-fi lasts, against every 30 s.
- **Lie-fi detection:** more frequent failures reach the 3-failure lie-fi banner sooner, which is
  arguably right, but it changes when "Go offline" is suggested.
- **Hard offline and pinned:** no change (paused, never retried).

If we want that effect, the narrower answer is jitter plus a lower cap only for the first minute
after reachability recovers, and it deserves its own change with the latency suite run over it.

### The History-sync hold

Each landed set refreshes History for its person, a scoped one-month sync, which runs beside the
next queued write. Holding those until the queue drains might take a second or two off a drain on a
loaded server. It changes sync timing, the area Nate asked us to be careful with, for a test that is
slow because lower is busy. Not recommended.

### Proof plan (after a passing round)

- `parity.ts`: an optional `drainTimeout` per spec (default stays 15 s); `parity-family-start`
  sets 45 s, the budget `offline-reads` already uses for a drain.
- Run `parity-family-start.spec.ts` 10 times green in all four modes locally, then under the
  750 ms latency proxy (`project_latency_suite_finds_timing_bugs`), which reproduces lower's slow
  POSTs.
- The full offline and parity suites, then lower's `e2e-changed` after the deploy.

## Decisions and pushback

- Dec 21: critique and questions sent to Duet and Nate.
- Dec 21, answers (Nate via Duet): the 512 px set for the player, re-encoded at q80/a80 by a script
  in this repo that only reads `final/512/` (`scripts/encode-exercise-images-512.py`); D2 a
  checks-only sheet, a follower's bar has no button, Leave stays in the player; D3 512 -> 168 ->
  dumbbell, its own cache entry, both caps raised; D4 the copy as proposed; D6 the first four
  routines, Help reworded, Previously Logged kept, "Show all N" kept for favorites, last sets from
  History on the device; D7 no How-to without a video; D8 the badge hidden by platform, listing
  id6826555272. D11: report first (above), and be careful with sync timing.
- Builder calls the hand-offs left open (Duet, push back if any is wrong):
  - D8: the cover is on the signed-in page too (the routine's look shouldn't change on sign-in);
    only the bar under it is unchanged. The badge hides in every app build (`isNativeApp`): there
    is no Play listing to point an Android app at either. "Shared by" carries a plain initial
    circle; Explore's Huddle routines show "H" rather than the mark.
  - D5: Export in the ··· sheet is disabled with "Nothing to export yet." when there is nothing to
    export, rather than hidden, so the sheet always has the same two rows.
  - D6: "All N" goes to the Routines tab (no expand in place any more); the add tile sits last in
    the favorites grid and carries the tour's anchor.
  - D10: the placeholder waits for the session's sets to load, so a slow read never says "Nothing
    logged yet" over sets that are coming.

## Out of scope (flagged, not built)

- Person colors (needs a migration), iPad-sideways two-column player, bottom tabs, marketing site.
- D11's retry change: not built, per the report above.
- Round 2 item 10 (not from this PR): a timed routine started inside an open manual workout names
  that workout ("Core Finisher · In progress" on History) even after the run is discarded. The
  server names it at the start (`RoutineRunService.openAtStart` -> `session.nameRoutineIfUnnamed`)
  and Discard never clears it. The fix is a backend decision (should a joined workout take the
  routine's name at all, or only once a set is saved in the run?), so it is a follow-up, not round 2.

## Seeded for testing

`node scripts/seed-local-account.mjs` (rerunnable). Nate's household (Nate, Ben with a member
login, Sam with none), all at /dev-login:
- 15 routines on Nate's list: one-part timed (Core Finisher), five-part timed (Morning Circuit:
  warm-up, 3 rounds, cool-down), a family timed routine with an Until done step, the long-named
  exercise "Single-Arm Landmine Rotational Press to Overhead Reach with Pause" and a long step note
  (Family Timed Night), a 60-character name, one of 14 exercises, done today, done 12 times, done
  together, done over a year ago.
- 6 favorites with tags and recent sets (Bench, Back Squat, Pull-Up, Plank, Overhead Press,
  Push-Up), 8 weeks of History with records and session notes.
- Morning Circuit shared by link (the seed prints its /r/ code); Pat's Push Day too.
- One-person accounts: nate+seed-free (Fran, Free) and nate+seed-plus (Pat, Plus; two more people
  without the login).

## Rounds

### Round 1 (built Dec 21)

D1-D10 built; D11 reported, not built. Checks: `npm test` 4559/4559, `npm run lint` (warnings
only, none new), `npm run build` (precache 37 entries: the App Store badge is the new one),
`bash scripts/test-backend.sh unit` 589/589, all five guard scripts. History's block estimate
re-fitted in WebKit (every measured block within 0.5 px).

e2e specs that will need updating in the test phase (no new tests until a round passes): History's
two actions now behind "History actions" (17 files), routine-reorder's "Show all 5 routines",
routines-list's "1 of 3", parity-player-leave-reopen's Show more/less, exercise-video's "No how-to
video", picker-bounds (favorites are a grid now; the chip bounds apply to Previously Logged).

### Round 1 report (Duet, Dec 21): not a pass, nothing critical

One checklist failure (the family player at 320x568 scrolled), two mockup differences (the sort
button, the white +), seven polish items and one older bug. Duet agreed with all four of round 1's
calls.

### Round 2 (built Dec 21)

1. Family of three at 320x568: everything around the tiles packs closer on a short screen (half
   gaps, a smaller clock and ticks, the starter's note in small type, a one-line step name, 28px
   avatars, a 56px Pause), under `.player--crowd` in the `max-height: 600px` block only. Measured in
   WebKit on every step kind: the page is 568px, Pause's bottom at 560 (was 652-692).
2. Routines toolbar: sort is a 44px icon button (arrows, named "Sort: Your order"); the sort in use
   is a small label at the right end of the chip row. The hint fits at 390 ("Search 15 routines",
   134 of 176px); under 375px it is "Search" (106px of room).
3. The + is the primary (accent) button.
4. History's record key wraps, each entry whole, instead of scrolling sideways.
5. History's ··· sheet says "Needs a connection." under each row offline (not for a login that may
   not write, whose read-only reason wins). The button keeps its exact name; the line is its
   description.
6. The player's stage is centered: the spare room is split above the picture and below the clock
   (`useHeroRoom` now counts the picture's own size, so it measures the same with or without it).
   390x844: 88px above and below a 205px picture.
7. Log landing routine cards are one width (`min-width: 0`): 274px each at 390, the next peeks.
8. Playing bar: once a drag has moved 8px the bar takes the pointer, so releasing above it still
   counts; a pointercancel resets. Not at pointerdown, which would steal the button's click.
   Verified: a mouse drag up opens the player in WebKit and Chromium, and the bar's button still
   works. (The bar already had `touch-action: pan-x` in `.playing-bar`.)
9. (a) The cover's three drawings prefer exercises with a picture; initials only fill in.
   (b) How-to / Note / Customize fit one row at 320 (8px padding under 375px).
   (c) Pushback, partly: the unit stays UNDER the number, and the label drops it ("Weight", the
   field's name is still "Weight (lb)"), so it shows once. Beside the number it would widen the
   88px value box, which holds "225.5" at 34px and sits beside the label; at 390 that would push
   the label onto its own line.
   (d) iPad clock: `min(20vw, 13dvh)`, 150px at 820x1180.
10. Not built; see Out of scope.

Checks: `npm test` 4559/4559, lint (no new warnings), build, design and resilience guards.

### Round 2 report (Duet, Dec 21): PASS

Step 7: tests, then squash-merge once CI is green. Folded in one item: at 320 on an Until done
step, the whole person tile checks them in (`.player-lane--tap`, a pointer shortcut; the circle
stays the one control per person). Item 10 stays a follow-up. Duet accepted the unit pushback and
"Search" alone under 375px.

## Test phase (Dec 21)

D11: Nate approved a 45 s drain for `parity-family-start` only (`ParitySpec.drainTimeout`, passed
to both of the spec's drains; every other spec keeps 15 s). It changes only how long the test
waits; no app sync or retry timing changed.

New tests:
- e2e: `parity-person-pills` (selected pill, the others' workout and rest, two colours),
  `parity-empty-sets-column` (placeholder gives way to the first set; nothing on a phone),
  `picker-bounds`'s favorites grid (seven and the add tile, Show all / Collapse),
  `parity-routine-sharing`'s cover drawings and offline Add line, `parity-player-leave-reopen`'s
  swipe up, `support/history.ts` for the History ··· menu.
- unit: the whole-tile check, the cover's drawing choice, the unit shown once, the sort icon's
  label, History's offline reasons.

Moved controls, updated specs: 17 History specs (the ··· menu), the stepper helper ("Weight"),
the no-video exercise (no How-to button), Previously Logged for the chip bounds, "All N routines",
the routines count in the search hint, the new-exercise sampler (the "Set N" span).

Two small app fixes the specs found: the "+ Add your own exercise" tile keeps that name
(`aria-label`; the tour and specs find it by it), and the shared cover's "Shared by Pat" is its own
element (it read "PShared by Pat").

Runs: the full local suite (701), every failure re-run green; `parity-family-start` 40/40 (10 per
mode, no retries) and 20/20 behind a 750 ms API delay; `npm test` 4567/4567; build; lint (no new
warnings); design and resilience guards.

## Status

Round 2 passed. Test phase done; next is CI, then the squash-merge to main (lower).
