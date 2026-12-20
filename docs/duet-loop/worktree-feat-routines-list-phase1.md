# Loop 1: routines list phase 1, build code, one PR rule, dev sign-in polish, roles

Branch: `worktree-feat-routines-list-phase1` · PR: (opened after the critique is settled) ·
Worktree: `.claude/worktrees/feat-routines-list-phase1`
Brief allows /deploy-to-lower after a clean round: yes
Migration approved by Nate: none needed, and none allowed in this loop

## Plan (as received, Dec 20, 2026)

Part 1 (from Nate): roles split (Duet owns UX, look and feel, industry practice and user
requirements; Claude Code owns implementation, conventions, security, performance and
scalability; Nate decides what we don't settle). Decided, not reopened: a standard card never shows
rounds; the Join row and the "in the player" row stay on the card above the last line; targets are
never pre-filled. Out: Share, Explore, creator updates, link previews, the Siri tip, a picture
picker for own exercises, sets per exercise, any migration.

Part 2 (from Duet, relayed by Nate's "Send loop 1"):
1. Routines list phase 1 from the hand-off (artifact 7sBCxeMzo4s3TU5ToXALLd, spec at the bottom):
   clean cards, sort menu, ⋯ menu, own routine page at /app/routines/:id, the same card in the Log
   picker's "Start a routine" (ExercisePicker.jsx).
2. Build code in Help: "Version 2.0.0 (<sha>)" in the app, "Build <sha>" on the web, one formatter
   in lib/appBuild.js; sha passed by ci.yml and mobile-release.yml.
3. One PR rule: a new PR when est. 1RM is higher than the best, or equal at a heavier weight.
4. /dev-login link on the local sign-in page only; emails in normal case on /dev-login.
5. Roles split written into docs/duet-loop/README.md and CLAUDE.md.
Seed and a 25-item acceptance checklist: in Duet's message (kept in the session transcript).

## What main already has (checked at a2d65e4)

- `RoutineDto` already carries everything the card needs: timesDone, lastDoneAt, managedByName,
  assignedByName, editable, lastTogether (empty under Private), routineType, rounds. No new read.
- The routine page can read the routine from the routines list cache (`useRoutines`), which is
  warmed for offline: the page works offline and after a reload by construction, no new endpoint.
- Epley is integer arithmetic to tenths on both sides (`formulas.js#epley`, `EpleyCalculator`):
  95 × 10 and 100 × 8 are both exactly 126.7, so the tie is a real tie, not float noise.
- Server: `StatsService#bestSet` breaks a 1RM tie by heavier weight (`isBetter`). Client
  celebration: `prDetection.js#setPrTypes` uses strict `>`, so a heavier tie never celebrates.
- `lib/appBuild.js` already has one formatter (`formatAppBuild`) fed by vite `define`s, used by App
  Settings ("Huddle · build <instant>") and Contact Us diagnostics. No sha reaches the build today.

## Decisions and pushback

All settled with Duet on Dec 20, 2026:
- Targets show only on timed routines (Nate, Dec 6) -> kept. A follower's ⋯ on a standard routine
  has no Set targets; the page shows only Start.
- The page's bottom bar can't be a second fixed bar (SessionBar is the one) -> Start + Edit sit in
  the page and stick just above the session bar; full width, today's Start routine button height.
- "Managed by" needs to know who manages it -> `RoutineDto.managedByYou` (no migration).
- One PR rule in BOTH the celebration and History's record badge, pinned by a shared tie case,
  Help's "What gets celebrated" updated.
- Build code: on main's full-rebuild path it shows main's commit; CI passes the PR's real head sha
  (a pull_request checkout's HEAD is GitHub's merge commit).
- Log picker: tapping a card opens the routine page ("‹ Log" back); the round Start starts it.
- Sort choice remembered per person, on the device (no backend).
- Chips: Family, Timed, From a trainer, each only when something matches, count on the chip
  ("Timed 3").
- Last done: "Done today"; "last Mon" for 1-6 days; "last Dec 3" within a year; "last Dec 3, 2025"
  after.
- Initials replace a missing picture on cards AND the routine page's strip (Duet, round 1 #12,
  replacing "cards only"); the dumbbell stays elsewhere (search, Log chips, the page's step rows).
- One build formatter for Help, App Settings and bug-report diagnostics; locally the checkout's
  commit, or "dev".
- Top-weight tie (equal weight, more reps): left alone.
- Seed: past runs through the real endpoint; a local-only route (gated like /dev-login) if needed.

## Out of scope (flagged, not built)

- **Trend dots and top weight stay strict on a tie.** The tie rule is est. 1RM only, in the
  celebration and the record badges. Trends' exercise line still marks a new best only when it is
  higher (`StatsService#getExerciseTrend`, `statsFromHistory#exerciseTrend`), so 100 × 8 after
  95 × 10 is celebrated and badged but its Trends dot is not ringed. Separate follow-up if wanted.
- Share, Explore, creator updates, link previews, the Siri tip, a picture picker, sets per exercise,
  any migration: not built (the brief's OUT list).

## Built (round 1)

- Cards: `RoutineCard.jsx`, `RoutineDrawings.jsx`, `RoutineMenuSheet.jsx`; the words and order in
  `utils/routineCard.js`. The name is a stretched button, so a tap anywhere opens the page and
  Start, ⋯, the drawings row and Join sit above it.
- Routines tab: search, sort sheet (Your order / Recently done / Name A to Z / Reorder routines),
  chips with counts, a count line. Sort is `PERSON_DEFAULTS.routineSort` (additive, HYDRATE merges).
  Reorder is the old mode, entered from the sort sheet (it switches the sort back to Your order).
- Routine page: `/app/routines/:routineId` (`RoutinePage.jsx`), read from the routines list cache
  (offline and after a reload as last read); Start + Edit / Start + Your targets / View only in a
  sticky bar above the session bar. Back restores the list's scroll (`routinePageNav.js`), on the
  Routines tab and the Log page.
- Log picker: the same card without ⋯; the card opens the page with "← Log".
- `useOpenBuilder.js`: the unsaved-draft question, shared by the list and the page.
- Help: Routines ("A routine's own page", "Putting them in order", "Building one"), PRs
  ("What gets celebrated": the heavier tie), Getting help ("Which version you have").

## Seeded for testing

`node scripts/seed-local-account.mjs` (runs once per new routine; rerun is a no-op):
- nate@starner.co: 12 routines -- Upper Push (12 times, last Monday), Morning Circuit (timed,
  warm-up, 3 rounds, cool-down, one Until done step, done today), Family Legs (family, Nate and Sam
  together), a 60-character name never done, Just Planks (1 exercise), Everything Day (14),
  Strongman Odds (5 own exercises), Was Timed (timed with 3 rounds, switched back to standard),
  Old Program (over a year ago), Pull Day, Core Finisher (timed, Dec 3), Arms (a month ago).
  Back Squat and Overhead Press are Nate's own exercises from the imported history, so they show
  initials.
- nate+seed-member (Ben) sees Family Legs; switching to Nate is view-only.
- nate+seed-pro (Riley) assigned "Client Starter" to Casey (Private practice).
- nate+seed-plus (Pat): "Tie Check Press", never logged, for the PR tie check.
- nate+seed-free (Fran): no routines.

## Rounds

### Round 1 (sent Dec 20, 2026)

Built and running at http://nate-alienware:3013. Unit tests: 27 existing tests assert the old
card (24 in `RoutinesTab.test.jsx`: row links, "Reorder routines" on the page; 3 in
`ExercisePicker.test.jsx`: tapping the name started the routine). They are rewritten with the
post-round tests, not before (loop rule: no new tests until a round passes).

Result (79704cb): not clean, 18 of 25. Fails 1, 3, 11. All 12 findings checked as real, none by
design, none rejected:
1. Card ~207px at 390 -> 163px: padding 14/14/10, the hand-off's rhythm (2px under the name, 8px
   to the drawings, 6px to the last line), Start a 36px pill with a 44px target (::before), room
   under the drawings only when a part repeats. ~150 isn't reachable with these sizes: name 22 +
   meta 20 + drawings 44 + Start 36 + padding 24 + borders 2 is 148 before any gap.
2. ×3 lost in the fade / scrolled away -> sticky to the row's right edge, above the fade (now an
   overlay, not a mask), on the line.
3. "6 / exercises" -> `keepNumbersWithWords` (main's) on the meta line, card and page.
4. New routine shrank offline -> `ReadOnlyWrap` replaced the control's style with the offline
   greying (dropped `flex: 1`); it now merges. Shared fix, every ReadOnlyWrap inside an
   OfflineDisabledWrap.
5. Page from Log lit Routines -> TabsNav lights Log for `/app/routines/:id` with `state.from === 'log'`.
6. Help showed a2d65e4 -> the build code is read when Vite starts; restarted after the commit.
7. Empty state -> the hand-off's fan (push-up, air squat, plank), heading, line, New routine; the
   top row steps aside so there's one New routine (tour anchor and e2e names unchanged).
8. iPad one column -> two-column grid from 720px (the Log page's list too); cards in a row share a
   height, last lines aligned. The page stays one centred column.
9. Initials #6f6b62 (4.5:1 on the cream).
10. Sort sheet: check on the right, `aria-pressed` kept.
11. Back link "← Routines".
12. Page strip uses the card's drawings (initials included), first four.

### Round 2 (sent Dec 20, 2026)

Running at http://nate-alienware:3013; Help shows the build. Checked in the browser before sending:
heights at 320/390, ×3 at 320 before and after a swipe, two columns at 768, Log lit from Log,
"← Routines" and initials on Strongman Odds' page, the sort check, New routine full width in
Offline mode, Fran's empty state light and dark, Help's build code.

Result (1adbdf4): **passes.** All 12 round 1 findings fixed; fails 1, 3 and 11 now pass; 163px
cards accepted. One new low item, fixed with the tests (no third round): at 320 the last line split
"last" from its day ("Done once · last" / "Thu"). "last" now keeps its day with no-break spaces,
like the numbers (`routineCard.js#lastDoneLine`).

## Tests (after the clean round)

- The 27 old unit tests rewritten for the card, its ⋯ and sort sheets. Rewriting them caught one
  regression, fixed: main hid Start on the routine already in this phone's player (Duet, Dec 16),
  and the new card showed it. The card now takes no Start for it, and the routine page offers
  "Open in the player" instead of Start for the same routine.
- New unit tests: `routineCard.test.js` (every helper), `RoutineCard.test.jsx`,
  `RoutinePage.test.jsx`, the tab bar on a routine page, ReadOnlyWrap keeping the control's own
  style offline, the per-person sort, and the tie rule (`isBetterRecord`, `beatsPrior`, History's
  badge). Each new guard was checked red against the old code.
- Backend: `FamilyRoutineTest` pins `managedByYou` (made by this login, not "may change it").
- e2e: `routines-list.spec.ts` (card to page from Routines and from Log, sort kept through a
  reload, search, chips, the empty state, the tie celebrated, the build code in Help) and
  `parity-routine-page.spec.ts` (the page opens and starts in every mode). Existing specs moved to
  the card: Start is "Start <name>", and Edit, Copy to…, See report, Delete and Reorder routines
  live in the ⋯ and sort sheets (`support/routineCards.ts`).

## Status

Round 2 passed. Tests added; next: CI green, squash-merge, deploy to lower, then Duet checks items
20 and 23 on lower plus a final pass.
