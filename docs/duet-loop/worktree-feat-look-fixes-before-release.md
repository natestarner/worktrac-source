# Loop 5: look fixes before release

Branch: `worktree-feat-look-fixes-before-release` · PR: https://github.com/natestarner/worktrac-source/pull/732 · Worktree:
`.claude/worktrees/feat-look-fixes-before-release`
Brief allows /deploy-to-lower after a clean round: no (the brief doesn't say so; stop at green CI
and ask Nate)
Migration approved by Nate: none needed (the plan expects none; stop and ask if one turns up)

## Plan (as received)

Claude Doc "Loop 5: look fixes before release":
https://claude.ai/artifact/JohtaVNmTGCz4RacojNKVf (mockups:
https://claude.ai/artifact/UoHMzZgWw3uiYjnGwZDFpf). Base: main at 557464f.

35 fixes: N1-N12, N14, N15, N17-N32 (Dec 21 fix list) plus L1, L2, P1, P2, P4 (Dec 21 regression
report). Out of scope: N13 (bottom tabs, side rail) and N16 (drill-in top bars), both moved to the
bottom-tabs hand-off.

Rules from the brief: no sync or retry timing changes (L1 is a finding first). Keep it simple.
Compile-only during rounds. Stop after three failed rounds.

## Decisions and pushback

Critique sent 2026-12-21 (Duet's pasted plan arrived via Duet's session; this session has no tool
that posts to the "huddle" project, so Nate relays).

- **N15, the saving.** Web: computed from `planCopy.js`'s `PRO_BANDS` prices, the client's one copy
  of the configured prices (marketing specs pin them against for-trainers.html; Stripe holds price
  ids, not amounts). Every band is 16.7% today, so it reads "Save 17%", computed for the band
  selected. iPhone: the store channel only gets StoreKit's `displayPrice` STRING
  (`PurchasesPlugin.swift`), so a real saving can't be computed without a native change (expose
  `product.price`) and a new iOS build; parsing localized strings is fragile, and Apple's tiers give
  other storefronts other ratios. **Proposed: no saving badge in the store channel this loop**
  (fail closed, like the rest of the store UI); the native price field is a follow-up for the next
  iOS build. Store prices stay StoreKit's strings, no web prices, no link out, the auto-renew fine
  print stays. -> QUESTION for Duet/Nate.
- **N15, Plus.** `PRICING.YEAR.savings` ("Save 39%") is hard-coded today. Out of scope; flagged.
- **N17.** Recommend the two selects stay native `<select>` drawn as menu buttons (appearance off,
  chevron, our tokens): keeps the iOS wheel and native accessibility. A hand-built menu is a new
  focus/keyboard component for two filters. -> QUESTION.
- **N14.** `frontend-core.md` says every App Settings choice is `SegmentedToggle`. Switches need a
  new shared `Switch` primitive (`role="switch"`, 44px target); lb/kg and 3-way choices stay
  `SegmentedToggle`. Detail pages as routes (`/app/settings/<id>`) with the existing `BackLink` +
  `useGoBack`, so Back works; N16's top bars stay out of scope. Rule file updated to match. FYI.
- **N32.** A bodyweight exercise's added-weight field is named "Added (lb)" today, not
  "Weight (lb)"; it keeps that name when shown. Hidden, it logs 0 (bodyweight), as today's default.
  Shown when last time or this workout had added weight, or once tapped this visit. -> CONFIRM.
- **N27.** Google's own button has no "Connect" text; today "Connect" falls back to "Sign in with
  Google". `continue_with` is a Google-approved text, and "Continue with Apple" an Apple-approved
  title. "Connected" is drawn as our own row (logo + Connected), never as Google's button.
- **N7.** "No routines of their own" must not include "routines never loaded on this device"
  (register row: that state says "Routines need a connection the first time."). Derived each
  visit, no persisted state.
- **Merge permission.** Duet's text says squash-merge once Duet passes a round; Nate's brief for
  this loop doesn't grant `/deploy-to-lower`, and merging IS a lower deploy. I stop at green CI and
  ask Nate unless he says otherwise.
- **L1.** Read-only investigation of `logLiveSet`'s statements and the retry path; finding goes
  here, no code change.
- Dec 21, Duet's answers (relayed): N15 no saving badge on iPhone this loop (native price field is
  next iOS build's follow-up); the Plus "Save 39%" is now computed from `planCopy.js` too. N17 real
  selects drawn as menu buttons. N32 keeps the accessible name "Added (lb)". Merge waits for Nate's
  separate step-7 go. My calls approved: N14 Switch + rule update, per-setting addresses, N27
  labels, the N7 first-load case, L1 read-only.
- Built-in calls: N12's cover also on the shared-link page and Explore. N20's Cancel keeps the
  draft (the list still offers Continue / Discard); "Save" keeps "Save routine" as its accessible
  name on a new routine. N18 Help sections fold one at a time; all content stays in the DOM
  (`hidden`), so search, the help export and `#anchor` links still work (a hash opens its section).

## Out of scope (flagged, not built)

- N13, N16 (bottom-tabs work).

## L1 finding (read-only, no change)

Lower's logs, 2026-12-21 16:42 UTC (the e2e run against web/2026-12-21T16:11): six
`POST /api/people/{id}/live-sets` answered **503** after 1-12s, each a SQL Server **1205 deadlock
victim on `insert into workout_sets`** (Hibernate `LockAcquisitionException` ->
`CannotAcquireLockException`). Four different e2e accounts; in the account I traced (uid 199171)
nothing else of that household was writing at the time, so the other side of each deadlock was
**another household's set save** at the same second, not a family member's.

- Path: `writeLiveSet` -> `getOrCreateLiveSession` / `sessionForRoutineSet` (both first take
  `lockPersonForLiveSession`: UPDLOCK+HOLDLOCK on the person's own `people` row, so households never
  wait on each other there) -> `insertSetAndDetectPr` (PR read, INSERT, PR read). The INSERT is the
  victim every time. Under RCSI the reads take no locks, so the conflict is between the INSERTs'
  own locks (index keys/pages of `workout_sets`' covering and filtered indexes, plus the FK checks'
  shared locks), held for seconds on a busy lower DB. That is the same shape as the 2026-08-13
  incident (page locks cover rows the query never touched).
- **The retry covers it.** `GlobalExceptionHandler.handleDataAccess` answers any
  `DataAccessException` with 503; `shouldRetryWrite` treats 5xx as transient; the outbox replays
  under the same idempotency key. In the traced case the third attempt landed (200, 10.3s), about
  20s after the tap. Nothing is lost; the set shows as queued meanwhile.
- Not proven yet: which index/resource each deadlock graph names. Next step if Nate wants it: read
  the deadlock graphs (Azure SQL's `sys.fn_xe_telemetry_blob_target_read_file('dl', ...)`, needs
  master-db read on lower) before changing anything. backend-core.md says not to add a backend retry;
  any fix would be to the insert's locking, and needs Nate's yes.

## P4 (does not reproduce on this branch; dropped by Duet after round 1)

Measured at 390x844 with a family timed routine playing (a Playwright script against the local stack): Routines'
last card's Start ends at 741px, the bar starts at 791px; Explore, Log, 844x390 and 1024x768 all
leave the end of the page above the bar. The reservation (`--bottom-bar-height`, set by SessionBar
whenever the player runs) and `.app-shell`'s padding (+40px) are intact. The only change: the
playing bar's row now uses `--column-width` like every other column (N30). Need from Duet: the
screen, width and browser where the Start was covered.

## Seeded for testing

`node scripts/seed-local-account.mjs` (rerunnable), sign in at `/dev-login`:
- `nate@starner.co`: Plus, Nate/Ben/Sam, ~8 weeks of History, 12 routines (Family Timed Night,
  Morning Circuit shared, Cues Circuit with step notes, Pat's Pushes added from a link).
- `nate+seed-free@starner.co` (Fran): no History, so History, PRs and Trends show the new empty
  states; Free billing shows both plan cards with computed savings.
- `nate+seed-member@starner.co` (Ben's member login): read-only person notice (N19), no
  "Log a past workout" for people he can't write (N31).
- `nate+seed-huddle@starner.co`: the Explore login.

## Step-7 test updates expected (not done: compile-only rounds)

ExercisePicker.test (`.favorite-tile-last` gone); BillingTab / billingChannels tests and
`billing-pro-interval` e2e (`How many clients?` is now a radio list, not a select); ~40 e2e UserMenu
refs (Logout -> Sign out, App Settings -> App settings, Contact Us -> Contact us);
social-sign-in.spec ("Connect Test provider"); builder specs (no "← Routines" when there is
something to save, Save at the top, Timed/Family are switches); Help specs (sections fold); History
empty-state and ··· menu specs; PRs row and filter specs; Trends empty specs; App settings specs
(list + per-setting pages); regenerate `huddle-help.json` (helpExport.test) for the new Help text.

Added by round 2: the empty-state bodies that went (PRsTab.test `/board starts filling in/`,
free-window-notice.spec, intermittent-errors.spec's Routines text, RoutinesTab.test's empty body);
builder Cancel no longer asks (routines.spec "Discard changes?" in the builder, RoutineBuilder.test;
the Routines list's own Discard stays); the Explore "From Huddle" line (ExploreSection.test should
still pass); a routine page you can't change shows the lock line (new coverage); the weekly chart's
whole-number axis (roundAxis cases); Help opens a section on router navigation; the bodyweight
caption (`captionVolumeKind`). From the follow-up: `OfflineRecoveryPrompt` and its test are gone
(`support/offline.ts#recoveryPrompt` now finds the banner's "Your connection is back."; nothing else
used it), so OfflineBanner.test wants a case for that line; the shared page's "Exercises" label
(check specs that `getByText('Exercises')` there: the facts line says "6 exercises").

## Rounds

### Round 1 (Dec 21)

All 35 built; compile-only: `npm run lint` (warnings only, none new of note), `npx vite build`,
all five guard scripts green. A Playwright smoke over History, PRs, Trends, Routines, the builder,
Help (+ search), App settings and Billing, light and dark, 390px and 1440px, had no page errors;
at 1440 the logo, person pills, tabs and content all start at the same x (N30).

### Round 2 (Dec 21)

Duet's round 1: 26 of 35 passed. Fixed:

1. **N12 Explore**: the gray "From Huddle" banner is gone; a small "From Huddle" line (18px mark)
   sits under the header row (Nate's option 3). The cover photo and its `onError` went with it, so
   that sentence left `resilience.md`'s register row.
2. **N20 builder Cancel** keeps the draft with no question (the notes said so; the code asked
   "Discard changes?"). A changed draft stays as the Routines list's "Unsaved changes" card.
3. **N25** weekly chart axis: whole-number steps below 10 (1, 2, 5, 10), so 0-10 workouts reads
   0, 2, 4, 6, 8, 10; 2.5 steps only from 10 up.
4. **N2 History** records key: a plain line (icons, "Records", ?) across the top of the controls,
   above the tag chips, no box.
5. **N23** someone else's routine page: the lock and "Nate's routine" where Start would be.
6. **N21** empty states: titles only on PRs and Routines; Trends says "Trends show up here after a
   few workouts." ("in the books" gone).
7. **N18 Help**: a router link to `/app/help#trends` while on Help opens that section, not just
   scrolls (adjusted during render, so no new effect).
8. **N30 at 1440**: the Log page's routine row no longer bleeds past the column; from 900px it stops
   at the column edge with a 32px fade.
9. **N22**: the Log row's card tags stay on one line; Shared gives way there (it is still on the
   Routines tab and the routine page).
10. **About sheet**: side by side, the two lists share their heading row (subgrid), so the names
    start level when "Secondary muscles" wraps.
11. **Bodyweight last time**: a page's caption totals reps when that day's sets were all
    bodyweight, even on an exercise that has carried weight ("Dec 22 · 30 reps", not "0 lb").
    Display only; the volume record keeps the exercise's one kind.
12. **Shared page at 320x700**: below 760px tall the Add/Open bar ends the page instead of riding
    over the cover and the first step (measured signed in: the two-line bar covered 545-648 of
    700). Taller screens keep it sticky, with a hairline above it now.

Duet's follow-up, folded into round 2:

13. **Explore cards** share one height; each card is now a column with its facts line (and "In your
    routines") pinned to the foot, so a short name leaves room above the footer rather than an empty
    strip under it. Not seen locally: the seeded account has no Explore shelf, so this is checked on
    the CSS only.
14. **Offline mode + "Looks like you're back online"**: the second green banner is gone. While
    pinned, the same heartbeat (unchanged timing) now adds "Your connection is back." to the one
    offline banner, beside its Go back online, which already did what "Resume syncing" did.
    Measured: one status region reading "Offline. … / Your connection is back. / Go back online".
    `docs/architecture/offline-mode.md` and `offlineMode.js`'s comment updated.
15. **Shared page**: an "Exercises" label over the list, under the dark cover.

Left alone, per Duet: P4 (dropped); Ben's card showing "Nate is doing this now" for 6+ minutes
(live-run timing, out of bounds this loop). Stripe checkout and "Continue with" get checked on lower.

Compile-only: `npm run lint` (no new warnings), `npx vite build`, all five guard scripts green; a
Playwright check measured items 8-12 and Help (1440 row 176-1248 = the column; tags 22px at 375;
both muscle lists' first row at the same y; Help's Trends section expanded; no page errors).

### Step 7 (Dec 22): tests, and what they found

Duet passed round 2 except F3 (the weekly chart's axis), and Nate said yes to step 7: fix F3, add
the tests, merge once CI is green, no round 3. F3: `roundAxis.js` (a nice-number axis), in
`fbe5daf7` with the unit tests.

The full e2e suite then found four real bugs, each fixed with a unit test that fails without it:

1. **Routines flipped to Explore under a tap.** N7's landing was recomputed on every render, so
   Explore arriving after the person's own (empty) list swapped My routines for Explore, taking
   New routine away mid-tap; and after Cancel the waiting draft was on My routines while the tab
   landed on Explore. The landing is now HELD (`RoutinesTab`): at once while no Explore switch
   shows (New routine is already on screen), otherwise once their routines have settled, so back
   from saving a first routine it waits for the refetch instead of settling on the empty list.
   **For Duet:** when Explore's list is not on the device yet (it is warmed at boot, so rarely),
   a person with no routines now stays on My routines and gets the switch when it arrives,
   rather than being moved to Explore.
2. **The tour's "New routine" step spotlit nothing**: N7 lands a new person on Explore, which
   has no New routine. The tab shows My routines while the tour is on that step.
3. **The tour's spotlight sat 69px below Weight and reps** for a brand-new person: P2 draws no
   summary cards, so the skeleton above the steppers just leaves, and the body (held a screen
   tall) never resized, so nothing remeasured. `ProductTour` now also watches the content column.
4. **The Pro card's Monthly/Yearly radios sat outside their pills** (`.sr-only` is absolute and
   the pill was not positioned). Taps on the pills always worked; the inputs now sit inside them.

Test changes for the loop's own decisions: App settings pages, the Routines landing
(`showMyRoutines` / `startNewRoutine`), the Added weight button (N32), P2's no-cards
(`data-ready` on `.log-entry-card`), N6's chips gone, "Name A–Z", N1's set text, P1's note case,
N22's card line, folding Help sections, the History empty state (`openLogPastWorkout`).

Checks: full e2e 706 passed / 5 failed, then the 5 fixed and every touched spec rerun (61 passed);
Vitest 4593 passed; lint (no new warnings: the three on touched files are on main); build; all
five guard scripts.

## Status

Step 7: tests green locally; pushed for CI. Merging #732 waits on CI and Nate's go.
