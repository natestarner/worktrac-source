# Log screen: full reference

The complete reasoning behind the Log screen rules: what was tried, what broke, who decided and which
test pins it. The short rules that load while editing are in `.claude/rules/`: `log-screen.md`,
`log-records.md`, `log-entry.md`, `exercise-picker.md` and `timed-player.md`. Change a rule there
first, then record the story here.


The densest file in the app for cross-cutting invariants. Full narrative:
`docs/architecture/offline-mode.md` and `docs/architecture/data-model.md`.

## ⚠️ Cross-file coupling: which endpoint you call decides `rest_seconds`

`handleLogSet` picks between two backend endpoints, and that choice — not any flag — is what
determines whether `workout_sets.rest_seconds` is recorded:

- `POST /api/people/{personId}/live-sets` (real-time logging) → backend `logLiveSet` → rest time
  **is** computed.
- `POST /api/sessions/{sessionId}/sets` (explicit "editing a specific existing session" mode) →
  backend `logSetIntoSession` → rest time is **always null**.

`logSetIntoSession` is only ever called from this explicit editing mode. If that ever changes,
the backend's rest-seconds rule silently breaks — see `.claude/rules/workout-data-model.md`.

Live-set writes should carry `clientLoggedAt` so a set logged now but synced later keeps an
honest `created_at`, and therefore an honest rest gap.

## The three pending-value fallbacks — don't remove them

`contextSessionId` (`liveSession?.id || editingSessionId`) stays `null` for a person's **entire**
offline/lie-fi stretch: the placeholder `liveSession` seeded by `logSetMutation.onMutate` is
deliberately `{ id: null }` so it can never leak in, and the real id only arrives once the
create-session round trip reaches the server. Every query keyed on it (`sessionSets`,
`sessionExerciseNote`, `exerciseSummary`) is `enabled: !!contextSessionId` and never runs during
that window.

Three fallbacks close that gap:

1. **`pendingBeforeSession`** — unsynced sets, read from the log-set mutation's own variables via
   `useMutationState`.
2. **`derivedSummary`** — the "Last time"/"Best est. 1RM" card, derived from the already-warmed
   `history` cache (`utils/exerciseSummaryFromHistory.js`). Because `history` is unpaginated this
   is the *same* answer the backend would give **for everything already synced** — see the next
   section for the part it cannot see.
3. **`pendingLiveNote`** — a session note saved before/without a synced session, read from the
   pending `SAVE_NOTE` mutation's variables the same way.

`pendingLiveNote`'s "pick the newest" comparison keys off **`enqueueSeq`, not `submittedAt`** —
see `.claude/rules/offline-internals.md`.

**The provisional `{ id: null }` liveSession must never count as fresh.** `onMutate` seeds it with
`setQueryData`, which stamps `dataUpdatedAt = Date.now()` on a value the client invented — so once it
survives a reload it satisfies every staleness check and nothing ever fetches the real session id.
`contextSessionId` then stays null *after* connectivity returns and the outbox has drained, and the
person's synced sets are missing from "This workout" entirely. `useLiveSession`'s `staleTime` is a
function for exactly this reason — don't flatten it back to a number
(`docs/incidents/2026-08-12-provisional-live-session-restored-as-fresh.md`).

**…and a "no live workout" answer must not erase it while its sets are queued.** Revalidating it
gets the server's honest "none" until a set lands. `lib/liveSession.js#fetchLiveSession` (the one
fetcher of the key) keeps the placeholder in that case; without it, a late answer blanked the
session bar and the next set restarted the workout from its own time, so `useSessionRecap`'s
`clientLoggedAt >= startedAt` scoping dropped the earlier sets. `offline-internals.md` has the
rules; `docs/incidents/2026-11-02-late-live-session-answer-splits-workout.md` the story.

### Handing a row OFF those fallbacks must OVERLAP, and `tempId` is the hinge

A pending row leaves `pendingBeforeSession` the instant its mutation reports `success`
(`isUnsyncedWrite`). Nothing else was putting it back: on the FIRST set of a workout `onMutate` had
no session id to write an optimistic `sessionSets` row against, and `contextSessionId` was still
null pending a `liveSession` refetch. So the set vanished for **two sequential round trips** and the
"This workout" card unmounted around it. The same `null -> real` key flip cold-keyed
`exerciseSummary`, dropping the summary cards to skeletons and blinking the steppers through an em
dash (`prefill` derives from `summary.lastSession`).

`LOG_SET`'s `onSettled` (`queryClient.js`) closes it by reconciling **from the response** instead of
refetching to discover what the response already carried — `LogSetResultDto` holds the same
`WorkoutSessionDto` and `WorkoutSetDto` records the two GET endpoints return. Three things there are
load-bearing together:

- **The confirmed row is seeded carrying `vars.tempId`.** That single field is what couples the two
  halves: `pendingBeforeSession`'s exclusion predicate matches `real.id === tempId ||
  real.tempId === tempId`, and the row's React key is `set.tempId ?? set.id`. Drop it and you get
  BOTH the flash back (the row unmounts and replays `set-row-new`) and a transient **duplicate**
  row — `setQueryData` and the `success` dispatch are separated by an `await` inside TanStack's
  `execute()`, so `notifyManager` can flush a render between them.
- **The seed REPLACES a matching optimistic row in place; it does not append.** Sets 2+ and
  session-edit mode *do* get an `onMutate` row (keyed on the tempId), and appending beside it paints
  the same set twice.
- **The session promotion is guarded on `mode !== 'session'` and `isSessionEnded`.** A
  `mode: 'session'` response carries the PAST session being edited, not the live one; and a set
  replaying after End Workout must not resurrect a finished session into the cache.
- **…and a create the End recorded (`isCreateInEndedWorkout`) marks its session ended first.** A
  workout ended before its first set synced has no id at the tap, so its session is only
  identifiable when that set lands. The mark must come BEFORE the `isSessionEnded` guard, which
  then skips the promotion. `docs/incidents/2026-09-23-end-workout-mid-save-resurrected.md`.

**None of this may become a connectivity branch.** It sits behind `if (data?.set?.id &&
data?.session?.id)`, and `data` is non-undefined only when the server answered — so it is
unreachable while paused offline (never settles), under lie-fi or a definitive 4xx (settles with
`data === undefined`), and against a 5xx/cold start. That is why it needs no row on
`resilience.md`'s register. `queryClient.test.js` asserts the inertness directly, and
`e2e/tests/parity-first-set.spec.ts` samples the row count **per animation frame** across all four
modes — a retrying matcher cannot express "this was never absent", it just waits the bug out.

**`displaySets` MERGES `pendingBeforeSession` into `sessionSets` by time — it does not prepend**
(`mergeSetsByTime`, bottom of `ExerciseDetail.jsx`). Prepending assumed the queued rows are the
session's earliest, which is untrue once one set has confirmed and a later one has not: mid-drain,
or — the case lower kept hitting — a first set still on the wire as the connection drops, a second
logged with no session id, then the first's response landing. The second set was drawn above the
first ("Set 1" on the wrong row), and since record badges fold in display order it took the first
set's records too (`parity-record-badges.spec.ts` in lie-fi/hard-offline, ~1 run in 3). Pending rows
are timed by `clientLoggedAt` and synced rows by `createdAt`, which the server takes from that same
`clientLoggedAt` for a live set, so both are one device clock. onMutate's optimistic row takes its
waiting save's `clientLoggedAt`; a row with no time at all is never taken ahead of a pending one, so the old order is what you get wherever a
time is missing. Pinned by `ExerciseDetail.test.jsx`'s "places a queued set AFTER a synced set".

## Anything derived from `history` must also fold in the unsynced sets on screen

`history` and `exerciseSummary` are only ever **invalidated** after a write, never optimistically
written (`queryClient.js`) — and invalidation is a no-op while a query is paused or its refetch is
failing. So a value derived from `history` alone freezes at the moment connectivity dropped, while
`displaySets` keeps growing for the rest of the offline/lie-fi stretch.

That gap put the PR pill on the **wrong row**, not merely missing: `isPrSet` asks "does this *tie*
the all-time best", so against a frozen best a genuine offline PR went unbadged while a later,
lighter set that happened to tie the *pre-offline* best got badged instead. `effectiveBest`
(`mergeBestWithLocalSets`) closes it, and both the pill and the Best card read it.

- Fold **`displaySets`**, not `sessionSets` — while offline `onMutate` writes no optimistic
  `sessionSets` row at all (that branch needs a real `contextSessionId`), so `pendingBeforeSession`
  is the only source for those rows.
- Applied in **every** connectivity mode, not gated on `isPaused`/`isError`. Folding is a `max`, so
  online it's a no-op except in the window before the post-write refetch lands.
- **Known gap:** because it's a `max` it can only ever *raise* the best. An offline **delete** or
  downward edit of an already-synced set that was the all-time best leaves the best stale-high
  until the outbox drains. Symptom is a *suppressed* badge, not a misplaced one.
- **It now also carries a DATE.** `mergeBestWithLocalSets` takes the live session's `startedAt` and
  stamps `sessionStartedAt` on a best that came from an unsynced set, because the Log screen's Best
  card renders one. Its old comment said the card "doesn't render one" — it does now. Leaving the
  field undefined blanks the date precisely for the record you just set.

**When adding any other value derived from `history`, ask:** would it be wrong for a person who has
logged sets that haven't synced yet?

## TWO "is this a PR" predicates, and the third was retired on purpose (2026-09-20)

| Predicate | Where | Question it answers |
|---|---|---|
| `>`, or an equal est. 1RM at a heavier load (`beatsPrior`, Dec 20, 2026) vs prior best | `prDetection.js#setPrTypes` | "did this set beat my best" → **the celebration** |
| the same `beatsPrior` vs running best (trend dots: still strict `>`) | `historyPrFlags.js`, `StatsService#getExerciseTrend` | "was this a PR *when recorded*" → **every record badge in the app** + trend dots |

**⚠️ This section used to say there were THREE and that unifying them was the bug. That was
reversed by decision, and the third one is gone — don't reintroduce it.** `formulas.js#isPrSet`
was a `|Δ| < 0.5` **tie** with the all-time best, answering *"is this my best"* for the Log
screen's pill. Its documented consequence was that hitting your best three times badged one row on
History and pilled all three on Log. Shipped alongside two more record types, that stopped reading
as a deliberate nuance and started reading as the app disagreeing with itself — and it was wrong
in a second way the old text didn't mention: it only ever knew about **est. 1RM**, so a top-weight
record went unmarked on the Log screen while History marked it.

The two that remain share their *maths* through **`prDetection.js#SET_MEASURE_VALUE`, which is now
exported and imported rather than copied** into `historyPrFlags.js`. They differ only in what
"prior best" means — the set before this one, versus the running best as of that point in history.
That is a narrowing, not a merge: keep them as two functions. Folding the celebration into
`historyPrFlags` would make it depend on a cache that freezes offline — the exact thing
`mergeBestWithLocalSets` exists to work around.

### One fold now feeds History, the Log screen and This workout

`historyPrFlags.js#buildHistoryPrFlags(history, { liveSession, exerciseId })` is the single
derivation behind every record badge. The old objection to putting it on the log screen — that it
would drag `history`'s whole-array walk onto the hot path — is answered by the **`exerciseId`
filter**: `ExerciseDetail` asks only about the exercise on screen.

- **`liveSession` is how the workout in progress gets badged at all.** Its sets are not in
  `history` yet. Entries come from `useSessionEntries` / `displaySets`, both of which already merge
  still-queued writes, so a record set with no signal is badged immediately, by one code path. This
  is **not** a connectivity branch and needs no row on `resilience.md`'s register.
- **Offline its `id` is `null` for the person's whole stretch**, so it is keyed under
  `LIVE_SESSION_FLAG_KEY`. Look it up with `liveSessionPrFlagKey(sessionId, exerciseId)`, never by
  building the key by hand.
- **Once it syncs it is in `history` too** and is matched by id and *replaced*, not folded twice —
  a double fold compares the session against itself and drops every mark it just earned.
- **⚠️ `history` is Free-tier window-clamped; `exerciseSummary` (the celebration's source) is not.**
  So for a Free household whose all-time best predates the window, a badge can appear without the
  celebration having fired. Pre-existing — it was already true of History's badges — and now
  visible on one more screen. Do **not** "fix" it by clamping detection; that is what
  `FreeTierHistoryWindowTest` exists to prevent.

### The celebration is decided at DISPATCH, client-side — and that is what makes it work offline

`ExerciseDetail#handleLogSet` raises it, reading `effectiveBest` / `effectiveHeaviestLb` before the
new set joins `displaySets`. It used to hang off the log-set response's `isPR`, which meant it
**never fired in three of the four connectivity modes**: hard-offline the mutation never settles,
lie-fi it settles with `data === undefined`, and a write replayed from the outbox after a reload
has no component observer, so the callback never ran even once the set landed. A record set in a
gym basement was silently never celebrated.

- **`LogSetResultDto.isPR` still exists on the wire and is deliberately not consumed.** Don't wire
  it back up "as a fallback": two mechanisms answering one question is the bug `resilience.md`'s
  table exists to prevent, and they *would* disagree — the server compares against its own best at
  insert time, which for a queued write can be hours later.
- **The whole block is wrapped in `try/catch`, and the wrap is load-bearing.** It is decoration
  over a write that has not been dispatched yet, so any throw in it would take the set with it.
  Losing a rep because the confetti broke is the worst possible trade.
- **It cannot double-fire.** A replay has no observer, so `handleLogSet` is never reached twice for
  one set.
- **An exercise's first workout is quiet, and a person's very first set gets the one card (Nate, 2026-12-27).** Walked
  through as a new person, five of the first six sets popped the full "New PR!" when nothing had been beaten yet.
  Nate asked for one card on the very first set that also says why nothing else will celebrate that day; the words
  ("Your first set in Huddle!", "Today sets your starting marks. Beat one next time, and you'll get the confetti.")
  are approved. It replaced "First Bench Press", which every exercise's first set showed.
  - "First workout" is per EXERCISE, in any week: a new exercise in month three is quiet the first day too.
  - In place of the card, the line above Log set says "This would be your best today" while the numbers on screen
    would beat the day, and "Best so far today" once logged (`utils/bestToday.js`).
  - **It needs the SERVER to have confirmed it**: `prDetection.js#summaryConfirmsNoneEarlier`, the summary query
    settled this visit (`status === 'success'`, `fetchStatus === 'idle'`) with nothing before this workout. **Never
    relax that to "nothing found here"**: a Free device holds 90 days of History, and a cached or paused summary may
    be from another day or device, so a real PR could go unsaid, and Nate's hard rule is that a PR is never missed.
    Unconfirmed → the full "New PR!", as every first workout showed before (register row in `resilience.md`).
  - "Very first set" is `hasLogged`, kept per person in `AppStateContext`. A workout logged for another day gets no
    card: it isn't today's beginning.
  - Badges, the Best card, History and the ending card are untouched: the set IS the best, it just isn't an event.
  - The "New PR!" literal stays pinned for every other card (`PRCelebration.jsx` header).
- **The "New PR!" card is a keepsake (Nate chose it 2026-12-26).** `NewPrCard.jsx` draws the exercise's
  picture with the record's own symbol, ONE large number (est. 1RM whenever it fell, else the first
  record), "Beat your best by 5 lb", and the other records as rows under it. With at least three workouts
  that each raised that best, a second page, "Your climb", draws them (`PrClimbChart.jsx`): one dot per
  workout, not per set, so a warm-up ladder doesn't read as six records.
  - The gain and the climb come from `prCard.js#withGains`, read from the priors the detection already
    holds and from `history` folded with today's sets, so both work with no signal. A prior that is
    missing or in another measure gives no line rather than a wrong one. It is wrapped in its own
    `try/catch`: a decoration must never cost anyone the celebration, or the set.
  - On Free the climb starts at the 90-day window, and says "since <day>", never "all time".
  - A tap on the front page closes the card like the scrim does; a tap on the climb page does not, and a
    swipe only turns the page. All four exits work from both pages.
- **Prior bests come from `exerciseSummary`, checked against `history` — never replaced by it.**
  `getSummary` applies no Free-tier window (unlike `getPrList`), so a Free household is never
  congratulated for beating a 90-day best; deriving the priors from the window-clamped `history`
  cache *instead* would reintroduce that. But the summary alone was wrong the other way (#326): its
  no-live-session cache entry is fetched before a workout and never refreshed when that workout
  ends, so until its refetch lands (a round trip online, the whole retry run in lie-fi) it can be a
  workout or more out of date — "New PR! · Most reps · 11" with 12 done last time. So every prior
  (est.-1RM best, top weight, session volume) is the **stronger** of the two:
  `exerciseSummaryFromHistory.js#mergeBestWithHistory` / `#mergePriorWithHistory`.
  - **A max is what makes adding history safe.** Each source is at or below the true best, so the
    stronger one is too — it can withhold a false record and never invent one. The Free-tier guard
    holds because the summary still wins whenever it knows more.
  - **It feeds `effectiveBest`, not just the celebration**, so the Best card, the close-to-a-PR hint
    and the celebration cannot disagree. Folding it into `handleLogSet` alone would let the hint
    promise a record the celebration then refuses.
  - **Session volume is merged in ONE kind**: both kinds join `mergeVolumeKinds`, and each prior is
    re-expressed through `priorSessionVolume` *before* the max. Never compare the two raw numbers.
  - **Accepted cost, pinned in `ExerciseDetail.test.jsx`:** right after the best set is edited down
    or deleted, `history` can be the stale-HIGH source until it refetches (a round trip on the same
    device, up to its 60s `staleTime` from another), and a genuine record between the two values goes
    uncelebrated. The client cannot tell which source is stale; a missed celebration is the cheaper
    mistake.
  - **Not a connectivity branch** — one code path in every mode, and the identity while paused or
    errored (there `summary` *is* `derivedSummary`). No row on `resilience.md`'s register.
  - **`lastSession` ("Last time", and the weight prefill it seeds) gets the same treatment by
    RECENCY:** `mergeLastSessionWithHistory` returns whichever names the later session. The server's
    `buildLastSession` and `deriveLastSession` pick by the same rule (most recent `startedAt` among
    sessions with sets for the exercise; sets in `createdAt` order; history never holds a note-only
    entry), so the later one is the fresher answer. Same session on both sides, or a start-time tie
    → the summary's copy, i.e. exactly what showed before. The Free-tier window can only make
    history *miss* a session, so a more recent summary session always wins.
    - **It must return one of its two inputs, never a new object** — it is in the prefill-recording
      effect's dependency list (history can now change the prefill without `summary` changing), and
      a fresh object per render would re-run that effect forever.
    - **The prefill guard is unchanged and load-bearing:** that effect's `userOwnsDraft` early return
      is what keeps a late-landing history off a typed value
      (`docs/incidents/2026-08-12-prefill-overwrites-typed-weight.md`). `ExerciseDetail.test.jsx`
      pins it, verified non-vacuous by removing the guard.
    - Still gated on `summary` exactly as before, so first-load behaviour is unchanged — only WHICH
      last session is used once there is one.
    - **Accepted cost**, the same as the priors': a last session deleted or edited on another device
      can linger in `history` for up to its 60s `staleTime` and show here, and seed the prefill, for
      that long.

### The "Last time" card's second page: the best-volume workout

When the earlier session holding the volume record is not the last session, the card has two
pages — "Last time" and "Best volume" — in a horizontal **scroll-snap strip**
(`.summary-card-pager`). A swipe, or a trackpad's sideways scroll, is the browser's own scrolling;
dots plus an accent-coloured chevron in the corner page by click. Each page ends in a
"date · total volume" caption, so the label row only has to fit the name beside the button. The
sessions come from `ExerciseSummaryDto.bestVolumeSession`, mirrored offline by
`exerciseSummaryFromHistory.js#deriveBestSessionVolume` and checked against history by
`mergeBestVolumeSessionWithHistory` (a max by total, ties to the earlier workout, always one of
its inputs).

**Design history — don't re-derive it.** Bare pager dots on the label were not recognized as a
control; a `Last time | Best volume` segmented control was recognizable but disliked; a filled
pill behind the dots clashed with the set pills below it. Unfilled dots + accent chevron + swipe
is what was settled on (2026-10-04).

- **Display only.** `prefill` reads `lastSession` whichever page is up; paging must never change
  what gets logged. `ExerciseDetail.test.jsx` pins it (verified red).
- **Offered only when the two differ.** Same session → no pager, a volume glyph on the label
  instead. `bestVolumeSession` is **null until two earlier sessions exist** (a lone session is a
  baseline), so a second-ever workout never claims a "best".
- **The state follows the scroll, not the other way round.** `handleLastCardScroll` sets
  `lastCardView` at the halfway point of a swipe. The button sets the state *and* scrolls, and
  `pagerScrollTarget` makes the handler ignore that smooth scroll's intermediate positions —
  without it, the halfway read flips the view straight back. A no-deps `useLayoutEffect` re-aligns
  the strip when the two disagree outside a gesture (a remount starts at page 0; the routine strip
  swaps exercises without remounting, which resets the view but not the scroll).
- **Pages are flex items, so both are as tall as the taller** and paging never moves the steppers.
  The off-page one is `aria-hidden` + `inert` but **in the DOM and beside the card**, so Playwright
  calls it visible, even in viewport. Assert what is inside the strip's box
  (`parity-best-volume-card.spec.ts`'s `shownOnCard`), never a bare `getByText`.
- **The best page collapses runs** (`SetPillRow collapseRuns`, "4×105lb×10"), as the PRs board
  shows this record. Uncollapsed, a five-set day stacked one pill per row down the half-width card
  and pushed the steppers down ~110px at 390px. The Last-time page stays per-set.
- The view is local state stamped with `exercise.id` — every exercise opens on "Last time".
- `overscroll-behavior-x: contain` on the strip is load-bearing: without it a swipe past the last
  page carries on into the browser's back/forward gesture.

### One card: the sets, the record and the note (Dec 26, 2026)

"Last time" and the record used to be two cards side by side. The record's was solid peach and stretched to
match a long note, so the loudest thing on the page was an empty box, and a ten-set day with a note pushed
Log set under the bottom bar. Nate picked one white card (screen 6 of the brand guide's twelve, "One card").

- **The record** is one large number in the record color, with what it doesn't say on a line under it: "from
  172.5 lb × 9" for an estimate, "with 112.5 lb" for a loaded hold. Cardio keeps its two lines.
- **Columns go by the card's own width**, not the screen's: 52% at most for the record, 38% and no "from" at
  345px and under, and under the sets at 295px and under (cardio's two records at 320px and under).
- **Three rows of sets**, then "+5 more" (`CappedSetPills`). How many fit is worked out from the pills' own
  widths (`utils/pillsThatFit.js`), so the ones past the third row stay in the page, `visibility: hidden` and
  out of the flow. Don't draw a second, hidden copy to measure: every set would then be on the page twice.
  Its tolerance is a fiftieth of a pixel on purpose: with half a pixel, two pills the browser had wrapped
  still counted as one row at 390px, and the cap never came.
- **Two lines of note**, then More (`LastWorkoutNote`). More and Less are one button, so a keyboard keeps its
  place. On the target and best-volume pages the note is hidden but keeps its space.
- Nothing measured (jsdom, no `ResizeObserver`) means everything shows.
- The heights, at 402px: ten sets with a 1,000-character note is 185px, from 468.

`e2e/tests/parity-summary-card.spec.ts` holds the ten-set case in every connectivity mode.

### Session volume is a CROSSING, not a flag — don't key it on a session id

`sessionVolume.js#crossesSessionVolume` asks whether the running total passed the record *with this
set*. That is inherently once-per-session, because once you are past it `volumeBefore` stays past
it for the rest of the workout.

What "volume" means (pounds, reps or seconds per exercise), the first-workout rule and the
cross-language fixture are in `trends.md` → "Every record measure has ONE definition per side". **The celebration
merges kinds** (`mergeVolumeKinds(summary.volumeKind, kindOf(today's sets))`) because today's sets
may not have synced, and `priorSessionVolume` re-expresses the summary's best in the merged kind (an
all-`reps` history read as `load` is exactly 0 lb).

**The obvious implementation — "have I already celebrated this session?" — cannot work here.** The
only natural key is the session id, and `contextSessionId` is `null` for a person's entire
offline/lie-fi stretch, so the flag would be dead in precisely the modes this feature exists for.

- `bestSessionVolume` **excludes the current session** (`getSummary`'s `excludeSessionId`;
  offline, `exerciseSummaryFromHistory` excludes by `startedAt` instead). Include it and the record
  chases itself: after the crossing, today *is* the best, `before <= prior` goes true again, and
  every later set re-fires. The sibling `heaviestWeightLb` deliberately does **not** exclude it —
  see `ExerciseSummaryDto`'s header for the table.
- `PERSON_DEFAULTS.volumePrCelebrated` is a **churn backstop, not the mechanism**. It exists only
  because `displaySets` can churn mid-drain; if a row ever went missing the total would dip below
  the record and re-arm the crossing. Entries are `{ kind, value }` and read through
  `latchedVolume`, so a reps high-water mark never gates a pounds record after an exercise is
  first loaded; a bare number is a pre-kinds latch, i.e. pounds.

## Weight prefill: blank, then today, then last session

**A set can be saved without its weight or reps** (a timed routine nobody typed numbers into:
`weightNotRecorded`, `repsNotRecorded`), and its stored 0 means "unknown". Log set used to open on it,
ready to save "BW × 0" (Duet, 2026-12-25). So `computePrefillDraft` looks each number up on its own:
the set the order below picks, then the nearest set of that workout that has it, then today's latest,
then the last one recorded in any workout (`lastKnownNumbers`), then blank. "Last time" passes over a
workout with no numbers at all while an earlier one has some (`deriveLastSession` and
`StatsService#buildLastSession`, one rule on both sides), and with none anywhere the card isn't drawn.

**A timed routine's sets are passed over while there are any others** (2026-12-27, `startingSession`, `startingSets`). The
clock sets the rests, so its weights are lighter, and Log opened at a circuit's 25 lb for somebody who squats 45. "Last
time" still shows the last workout whichever it was, and records and Trends count every set. A timed routine's set is
known by what is on it (`elapsedSeconds`, or `clockTimed` for a Countdown); a hold timed until done carries neither. The
suggested weight and the Watch's starting numbers (`watchPlan.js#lastTimes`) go by the same workout.

`utils/formulas.js#computePrefillDraft` resolves in one fixed order — the prior session's set at
the same index, else **the last set logged today**, else `weight: null`. Three things must hold:

- **What a blank weight means depends on the exercise's LOAD TYPE (decided 2026-11-24, reversing
  "blank is never a gate").** `exercises.load_type` (V107, `utils/exerciseLoad.js`) is read from
  the CATALOG row, which `LogTab` passes in as `loadType` like the muscles:
  - **`bodyweight`** (pull-ups, planks; set by V108 for the library, chosen on Add exercise for
    your own): a blank shows as **0** under **"Added"** (`Added (lb)` is the field's name; the
    visible label drops the unit, which shows once, under the number, Duet loop 4; "Added weight (lb)" wrapped to two lines on an iPhone), and Log set is one tap.
  - **`external`** (the default, and what any unknown or missing value reads as): a blank stays an
    em dash, the box is highlighted (`stepper-value--needed`), **Log set is disabled and reads
    "Enter a weight"**, and the muted line **"Enter 0 for bodyweight"** under it says how to log
    none (typing 0). Since 2.6 it is said only where that could be meant: a barbell says **"Count the bar
    too"**, and dumbbells, kettlebells, cables and machines say nothing (`emptyWeightHint`). It was a "No weight, just bodyweight" ghost button above Log set until
    2026-11-25: it read as plain text on TestFlight, and its leaving moved Log set up under the thumb. Before this, a blank logged 0
    for every exercise, so a new person's first Barbell Bench Press was a bodyweight set ("BW x 8")
    with a Most reps record.
  - **Only blank is affected** (`needsWeight`): a prefill, a carried-forward set or a typed 0 logs
    as it reads, so after the first set nothing changes. 0 still means "bodyweight" everywhere
    downstream (`comparableLb`, `prSort.isBodyweight`, the backend's `bodyweightOnly`); records
    never read the load type. Not a connectivity branch: the load type rides on the cached catalog.
  - The hint sits UNDER Log set, outside its `ReadOnlyWrap` (which wraps exactly one child). It is
    text, not a control, so nothing above it moves when it goes.
- **The effect reads `displaySets`, never `sessionSets`** — and is declared below `displaySets`
  for that reason. Offline, `contextSessionId` stays null for the person's whole outage, so the
  `sessionSets` query never runs and its data stays `[]` however many sets they log. Reading it
  would freeze the set-index walk at set 1 *and* silently disable the carry-forward, online-only.
  `parity-active-loop.spec.ts` asserts the carry-forward across all four modes.
- **The carry-forward is the no-prior-session fallback only.** It must never override the
  set-index walk, which is the more informative answer whenever a prior session exists.

### The draft is stamped, and the stamp is what decides

`weightDraft`/`repsDraft` are **per-person** state (`AppStateContext`, mounted above the router)
describing a **per-exercise** value the person may also have typed by hand. Three more fields say
which: `draftExerciseId`, `draftSetCount`, `draftSource` (`'prefill' | 'user'`).

- **Never paint the stored draft without checking the stamp.** `ExerciseDetail` derives
  `shownWeight`/`shownReps` **during render** — stored draft only while `userOwnsDraft`, else the
  freshly computed `prefill`, else `null` (em dash). An effect cannot do this job: it runs after
  paint at best, and not at all until this exercise's summary lands, which is how the *previous*
  exercise's numbers used to show through. The effect that remains only *records* the seed.
- **`draftExerciseId` must be checked on both switch paths.** `LogTab` renders `ExerciseDetail`
  under `selectedExercise &&`, so the picker path unmounts and remounts it while the routine strip
  swaps the prop without unmounting — and the draft outlives both. `key={exercise.id}` fixes
  neither and would break the routine path.
- **Re-seed on `displaySets.length > draftSetCount`, never `!==`.** The count is transiently `0`
  while `sessionSets` reloads after a remount; `!==` reads that as "a set was logged" and destroys
  a value the person typed before stepping away.
- **One `SET_DRAFT` writes both numbers and the whole stamp.** There is deliberately no way to set
  weight without reps: a partial write stamps the new exercise while the other field still holds
  the old one's value.
- **Only an exercise change or a set actually being added may re-seed over `source: 'user'`.** Not
  a background revalidation, not the window-focus refetch `staleTime: 0` guarantees, not a pending
  row reconciling. `docs/incidents/2026-08-12-prefill-overwrites-typed-weight.md`.
- **⚠️ A temp→real id swap is NOT an exercise change.** A just-created exercise is open under its
  temp id, and LogTab moves the selection to the real id when the create syncs. `userOwnsDraft`
  therefore compares the stamp through `resolveExerciseId` on both sides; a raw `===` re-seeded at
  the swap and logged the prefill over a weight or hold dialled while the create was in flight —
  invisible locally (the create always wins), 3/3 in lower's nightly WebKit run (2026-11-19).
  `endurance.spec.ts`'s "dialled before the new exercise finishes saving" holds the create's
  response until after the dial, so it is red every run without the resolve.
- Reps has a `null`/em-dash state for the same reason weight does — an honest blank beats another
  exercise's rep count.
- **An emptied box asks for its number (Nate, 2026-12-26).** `WeightRepsStepper` used to commit 0 for a box
  that was cleared and left ("Done on empty", from the old keypad), so clearing a weight and tapping Log set
  saved a bodyweight set, and in Edit set overwrote a real one. It now hands its screen null. Log keeps
  `EMPTIED` in the stored draft rather than null, because null there means "not known yet" and is filled in
  from last time: the person's own clearing would have been undone. The button asks from the keystroke that
  empties the box, not from leaving it. A blank box that is only tapped and left commits nothing.
  Added weight on a bodyweight move is left out: empty there is "none", which is 0.
  `leaveNumberBox()` guards both save buttons against a press that never blurs the box (a screen reader),
  which would send the number from before the typing.
- **The Watch saves the `Draft` its boxes draw.** Three slips went with the test for it (2026-12-26): a hold
  that began at 0:00 was saved as 0:01, since the floor was applied in `log` and `change` instead of the
  draft; numbers turned with the crown were lost when the wrist went down, because `SetView` held them and
  is replaced by `DimmedSet`, so the next tap saved last time's; and Edit set found its set by position, so
  one deleted on the iPhone meanwhile pointed it at another (`find`).
- **Nothing is logged that wasn't on screen (2026-12-26).** The defaults in `repsValue` (`?? 8`),
  `weightValue` (`?? 0`) and `durationValue` (`?? 30`) used to be logged under a dash. On lower a weight
  typed before "Last time" had loaded claimed the draft with Reps still unknown, so Reps stayed a dash and
  Log set saved 8. Now a `null` in a typed draft falls through to `prefill` when that arrives, and Log set
  waits while a number is blank (`missing`): under its own name while the answer may still come, then
  "Enter a weight", "Enter reps" or "Enter a time". Two things keep that wait short: History saying there
  is no earlier workout is enough to fill in a first set, and the summary's first failed attempt is enough
  to fall back on History.

`WeightRepsStepper`'s value is a real `<input>` that **selects its text on focus**, so the first
keystroke replaces the prefilled value instead of appending to it. Without that, tapping a
prefilled 135 and typing 225 produced 135225, so every exact entry began by backspacing the
prefill out. (A custom on-screen `NumericKeypad` modal used to fake this with a manual "fresh
buffer" flag; the native input gets the same behaviour from the platform, for free, and doesn't
pop an unrequested keypad over a mouse-and-keyboard session.) It commits on blur/Enter, not on
every keystroke — see the component's header comment for why a plain controlled input can't
support typing a decimal digit by digit.

**What can't be part of the number is refused as it is typed, with the reason under the row**
(`utils/typedNumber.js`, shared with the targets' `TargetField`). The box used to take anything and read
it with `parseFloat` on blur, so 1,250 was saved as 1, 62,5 as 62, letters as 0 and 5.5 reps as 6
(Duet, 2026-12-25). Refused in `beforeinput`, so the selected prefill stays selected, and again in
`change` for a paste. A comma is a decimal point on many phones: it is one unless three digits follow a
number of one to three digits, which can only be thousands, since a weight has two decimals at most. A
lone "." puts the number back; an emptied box is still 0.

## The second stepper's meaning is the whole endurance feature

`isDuration = exercise.trackingType === 'duration'` is the single flag. Same screen, same two
steppers, same one `variant="primary"` — only the second stepper changes from **Reps** to **Time**
(m:ss, ±5s). **This is not a connectivity branch**, so it does not belong on `resilience.md`'s
register; that list is specifically for behaviour that differs by network state.

- `handleLogSet` sends exactly one measure: a hold carries `reps: 0` and `durationSeconds`, a lift
  carries `reps` and `durationSeconds: null`. See `workout-data-model.md` for why reps is 0.
- **`durationSeconds` must be selected in `pendingBeforeSession`'s `useMutationState` projection.**
  It is the only source of those rows while `contextSessionId` is null (a person's whole outage),
  so missing it renders a hold correctly online and blank in all three degraded modes.
  `parity-endurance.spec.ts` fails in exactly that shape — verified by breaking it.
- `mergeBestWithLocalSets`/`deriveBest` rank through **`outranks`**, which reads `comparableValue`, not `comparableLb`.
  Routed through `comparableLb` a hold's weight-0/reps-0 pair reads as a comparable of 0, the `max`
  silently becomes a no-op, and the PR pill lands on the wrong row for the whole outage.
- **The Time value opens a picker, and Weight/Reps deliberately do not.** `WeightRepsStepper`'s
  `onPick` is the Time field's third mode: the value becomes a read-only `<input>` that opens
  `DurationPickerSheet` (a min/sec wheel — `DurationWheel` — in `Modal align="bottom"`). The
  asymmetry is the whole justification, so don't "unify" it: a numeric keypad expresses a weight
  or a rep count exactly, and cannot express `m:ss` at all, because it has no colon key. That gap
  is why `parseDuration` had to accept a bare second count in the first place — the field showed
  `1:30` while the only thing a thumb could physically type was `90`.
  - It stays an `<input readonly>` rather than becoming a `<button>`. A button takes its
    accessible name from its text content, which would replace `aria-label="Time"` with `"1:30"`
    and break both test layers at once. `readOnly` is also what suppresses the mobile keyboard.
  - **`DurationWheel`'s keyboard interface is load-bearing, not an accessibility afterthought.**
    Arrow keys, Home/End, PageUp/Down and **digit typeahead** are what answer the objection that
    removed the old `NumericKeypad` ("doesn't pop an unrequested keypad over a mouse-and-keyboard
    session"). It is also what the e2e helper drives — scroll-driving a snap container from a test
    means racing momentum physics for a value you then read back. Typeahead resets on blur so a
    keystroke's meaning depends only on the current visit.
  - `EditSetModal` renders the same wheel **inline** rather than opening the sheet: a sheet there
    would be a modal over a modal — two scrims, two focus traps, and an Escape whose target you'd
    have to guess.
  - **Turning the wheel is not a decision — only Done is.** `DurationPickerSheet` holds the value
    as local draft state, so the header X and Escape both discard. This is the same principle as
    "a modal never closes on a backdrop tap", pointed the other way: if closing *kept* the value,
    a stray Escape mid-set would silently **overwrite** a time rather than silently discard an
    edit. `EditSetModal`'s inline wheel needs no Done of its own because that modal already has
    the pair — Cancel discards, Save commits.
  - **The sheet has no footer Cancel, and adding one back is the bug.** It had one, and it was a
    second control for an act the header X already performs — same `onClose`, same meaning, on a
    row read one-handed mid-set. This is a deliberate divergence from the thirteen modals that do
    carry a `cancelButtonStyle`/submit pair: those are centred dialogs whose footer is the whole
    exit vocabulary, whereas a short sheet puts the X within the same thumb's reach as the
    controls. `DurationPickerSheet.test.jsx` asserts the dialog's buttons are exactly
    `Close, Clear, Done`, so a Cancel restored "for consistency" fails there.
    - **Clear then takes the vacated slot, and the two split the row as equal `flex: 1` halves**
      — the same shape `cancelButtonStyle` gives the other thirteen modals. Equal widths are what
      put the gap between them on the sheet's centre axis, where it lines up with the wheel's
      colon directly above; that shared axis is what makes the footer read as settled under a
      centred wheel. Three earlier placements were rejected on sight — don't re-derive them:
      Clear alone at the far left (flush to the content edge, and again optically aligned past it
      so its glyphs met the selection band) read as a control that had drifted out of the row,
      and a right-grouped pair at their natural widths left the footer visibly heavier on one
      side than the wheel above it. Hierarchy is carried by **weight** instead: a ghost Clear
      against a filled Done. Their gap is `--space-3` rather than the old pair's `--space-2`,
      because Clear's neighbour is now the button that commits.
  - **`0:00` on the wheel means *unset*, and commits as `null`.** That one rule is what makes the
    sheet's **Clear** button work, and three earlier attempts at it were each wrong in an
    instructive way — don't re-derive any of them:
    1. *Clamping inside the wheel* snapped it back from `0:00` under a finger still moving, and
       made Clear a lie: the button claimed an empty state the control then refused to show.
    2. *Clamping on the way out* meant you cleared to `0:00`, pressed Done, and the field read
       `0:01` — the app silently overruling a number you had just chosen.
    3. *Disabling Done at `0:00`* (what a platform countdown timer does) is honest but a **dead
       end here**: it leaves no way to commit the thing Clear just did. A countdown timer has no
       "unset" to fall back on, so refusing is all it can do. This screen does have one.

    `null` is already how Weight and Reps say "no value chosen yet" (an em dash), so a cleared duration
    lands in exactly that state, and Log set then reads "Enter a time" (since 2026-12-26; until then it
    logged 0:30, a time nobody had seen). `null` is not `0`, so the `@Min(1)` floor is untouched by any
    of this.

    **The `−` button follows the same rule**, on both screens: stepping off the bottom (from
    `0:05` or less) goes to empty/`0:00` rather than parking on `0:01`. A minimum left sitting in
    the field reads as a deliberate one-second hold, and it gives the last press of `−` nothing to
    do. **No duration control clamps on its own** — the floor lives on the commit, and only there.

    **A HELD `−` stops one step above that, and the difference is deliberate.** Press-and-hold
    (`hooks/useHoldRepeat.js`) repeats the step, and `ExerciseDetail` passes it
    `holdFloor={durationValue <= DURATION_STEP}` — so a finger held down lands on `0:05` and stops,
    while a deliberate tap still clears to the em dash: reachable by six considered taps is a choice,
    reachable by leaving a thumb down is an accident. Note `atMin` (the dimmed-bound treatment) is **false** on
    this control, unlike every other `−` in the app — there is no value here where `−` does
    nothing, because from blank it jumps back to 25.

    ⚠️ **That `next <= 0 ? null : next` line is now load-bearing twice.** Besides the rule above, it
    is also what `useHoldRepeat`'s backstop keys on: this is the one control in the app whose
    decrement never repeats a value on consecutive ticks — it cycles `10 → 5 → null → 25 → 20 → …`
    — so "the value stopped moving" cannot stop it and only the null arm can. "Simplifying" this to
    clamp at `MIN_HOLD_SECONDS` would break the documented invariant *and* silently move which half
    of the backstop is doing the work.

    `EditSetModal` differs in what the bottom *means*, not in whether `−` can reach it: an
    already-logged set has no blank to fall back on, so it has no Clear, `0:00` is simply not
    saveable, and its Save is `disabled` below `MIN_HOLD_SECONDS` (the same answer
    `DurationPickerSheet` cannot give, because there Clear must stay commitable). Its `−` used to
    clamp at the minimum and was the one control out of step; it now reaches `0:00` like its own
    inline wheel already could. The dead end is one press of `+` wide, which is what makes
    refusing acceptable there and unacceptable on the log screen.
  - The sheet caps its width via `Modal`'s `width` prop. For `align="bottom"` that prop is a
    **max**-width, not a width: full-bleed on a phone, and not a 1400px band of controls on a
    desktop monitor.
  - `onPick` is suppressed while `holdRunning` — the field is then a live readout of the timer,
    and a picker onto a number moving underneath it has no coherent answer for what happens when
    you let go.
- `formatRestTime` still renders the field in **both** states, and `parseDuration` still backs
  `EditSetModal`'s stepper. The two halves must stay in step: formatting as m:ss while parsing
  with `parseFloat` reads "1:30" as 1.
- **A hold's duration is floored at `MIN_HOLD_SECONDS` (`utils/datetime.js`), and every path that
  can commit one must agree** — the ± steppers clamp, the two picker commits *refuse* (see above),
  and `handleLogSet` clamps as the last line before the wire.
  `LogSetRequest`/`EditSetRequest` declare `durationSeconds` `@Min(1)`, so a 0 is
  a 400 — and a definitive 4xx is the one thing that ends a durable write's retries, so a
  0-second hold isn't rejected with a chance to fix it, it's **discarded for good** behind a
  "Couldn't save that set" toast. `0:00` is the top of both wheel columns, i.e. one flick away.
  The `handleLogSet` clamp is not redundant with the control clamps: it also covers a hold stopped
  the instant it started, and a draft persisted by a build that predates the floor.
- The **Start/Stop timer** button is `variant="dark"`, not `secondary`. The input card is already
  `--color-surface` with a `--color-border` edge and `.btn-secondary` is that exact pair, so a
  secondary button there is surface-on-surface and reads as a label rather than a control. It is
  soft charcoal, 48px high with a stopwatch (a stop square while it runs), so Log set below it stays
  the one big button. It was near-black and as tall as Log set, and the two competed (2.5, Nate).
- **A very long name ends in "…" on Log set**, on a 320px phone too: `.log-set-button > span` holds
  `Button`'s own wrapper to the button. Without it the words were cut off at both ends.

### The hold timer is wall-clock, and that is load-bearing

`UIContext`'s ticker drives `holdTimers` (up) beside `restTimers` (down) from **timestamps**, never
by counting interval fires. iOS throttles then suspends timer callbacks when the screen locks —
mid-plank, tap Start and set the iPad down, that is the normal case. A counted timer under-reports
by however long the screen was off. `startedAt` is also persisted through `AppStateContext`
(localStorage, synchronous) so `swUpdate.js`'s silent post-deploy reload resumes a max hold instead
of destroying it at 1:55.

**Stop fills the field; it does not log.** A mis-tap would otherwise commit a set, and "review,
then tap Log set" is what the primary button means on every other exercise.

Three details of that ticker are load-bearing together — changing one without the others regresses
something:

1. **It samples every 200ms, not every 1000ms.** A 1s cadence is set when the provider mounts,
   which has nothing to do with when Start was tapped, so `0:00` sat there for up to 2 seconds and
   read as "the timer didn't start". The displayed value is still whole seconds.
2. **Both updaters return `current` unchanged when the displayed number hasn't moved**, so React
   bails out and the 5x sampling rate still costs ~1 re-render/second. Without this it is a 5x
   render-rate regression on a context most of the app reads.
3. **The interval only exists while a timer is running** (`hasActiveTimers`). The provider lives for
   the whole app, so an always-on ticker fires forever to do nothing — and the old routine dialog's test
   mounted the real provider with real timers, where that showed up as intermittent failures.


### The rest timer counts UP, and lives in two places at once

`RestTimerBar` is gone. The rest timer has no overlay of its own: it renders as a readout in
`SessionBar` (fixed bottom chrome, `components/layout/`) and as a ring on every person's pill in
`PersonPillBar`. `restTimers[personId]` is `{ startedAt, targetSeconds, elapsed, capped }`.

- **It counts up toward a target, never down to zero, and that is not cosmetic.** A full ring is a
  stable "you're ready" state that holds indefinitely; a drained one at zero is empty, i.e.
  visually identical to "not resting". Counting up also preserves **overrun** — the old
  self-destruct-at-zero destroyed the difference between going at 0:90 and sitting for five
  minutes, a number `workout_sets.rest_seconds` already records on every set.
- **`targetSeconds` is snapshotted at `startRestTimer` and never re-derived.** The obvious
  implementation looks it up from the open exercise, but that is what the person is *looking
  at*, not what they last logged — browse from bench to curls without logging and the ring jumps.
- **There is a 10-minute ceiling, and a capped timer must stay in the map while leaving
  `hasActiveTimers` false.** Counting up has no natural end, so without it a forgotten timer keeps
  the shared 200ms ticker alive forever. Dropping the entry instead would blank the ring for
  someone who genuinely still hasn't gone.
- **Both numbers come from `UIContext`, never from `sessionSets`.** "Elapsed since the last set in
  this session" reads like a query, but `contextSessionId` is `null` for a person's entire
  offline/lie-fi stretch, so any query keyed on it never runs — that would ship a live ring above a
  blank readout for the whole outage. One clock, client-side, wall-clock derived.
- **`startedAt`/`targetSeconds` are persisted to `AppStateContext`** (localStorage, synchronous) so
  `swUpdate.js`'s silent post-deploy reload resumes the timer instead of destroying it — the same
  treatment `holdStartedAt` gets, for the same reason. `AppShell` resumes on mount and **discards a
  start already past the ceiling** rather than restoring three days of elapsed.
- **The resume covers EVERY person, not just the active one, and `SET_REST_TIMER` therefore takes
  a `personId`.** This is the one projection that reads across `byPerson`
  (`selectRestTimersByPerson`), and it has to be: the ring answers *"is anyone ELSE ready to go"*,
  so an active-person-only resume blanks precisely the rings the feature exists for. It shipped
  that way — after a reload the other person's ring was gone until you switched to them, which
  restored their timer as a side effect of them becoming active. **A one-person household cannot
  reproduce it**, which is why it got through; the guards are `AppShell.test.jsx`'s resume block
  and `multi-person.spec.ts`'s reload spec, both verified against the old behaviour.
- **Every path that ends a rest must clear BOTH copies in one synchronous step** — ending the
  workout (`EndWorkoutSheet`) and starting a hold (`ExerciseDetail`). Clearing only the
  in-memory one leaves the persisted start for the next mount to resume, which is the same
  resurrection `endedSessions.js` exists to prevent for the live session.
- **No `+30s`, no `−15s`, no Skip.** `+30s` negotiates with a deadline that has no authority, and
  Skip duplicates what logging the next set already does. Logging the next set restarts it.
- **The target resolves through `utils/restTarget.js`**, not a literal at the call site. It returns
  the app default for everyone today; the per-person and per-exercise columns drop into that one
  function plus their two write surfaces, because every consumer already reads the snapshot.

## Search is its own SCREEN, opened by a tap that focuses its field (2026-11-26)

On the Log page the search "field" is a **button** drawn as the field (`ExercisePicker`'s
`SearchTrigger`, `.input.search-trigger`, named "Search all exercises", always showing that
placeholder). Tapping it switches the Log tab to `ExerciseSearchScreen`: the field at the top
with Cancel beside it, and the results below in **normal document flow, scrolled by the page**.
**Read `docs/architecture/exercise-search-history.md` before changing any of this.** Three designs
before this one (scroll the page to the field; a full-screen fixed layer, with four rounds of fixes)
broke on the iPhone keyboard, all because the field the person tapped **moved while the keyboard
opened**. Here nothing moves.

- **The ORDER inside the tap is the whole design** (`LogTab#openSearch`, a click handler):
  0. push the route FIRST, while the page is still where the person left it. The browser saves an
     entry's scroll at the push, and its own Back restore puts that back on Cancel/Back. Pushed
     last (until 2026-11-30) it saved the 0 of step 2 and restored it over the app's own restore,
     so Cancel always left the Log page at the top. Don't move it back after step 2, and don't
     "fix" the symptom with `history.scrollRestoration` (tried: WebKit restores after popstate, so
     handing the mode back needed its own machinery);
  1. `flushSync` the screen open (UIContext `exerciseSearchOpen`), with the chrome hidden in the
     same render, so the field is at the top;
  2. `window.scrollTo(0, 0)`;
  3. `focus({ preventScroll: true })` the screen's field. Inside a click handler that is a user
     gesture, so iOS raises the keyboard, and the field is already where it stays.
  **A click, never a touch handler:** `click` is the tap's last
  event, so no synthetic "ghost" click follows it onto the new screen. The layer's touchend handler
  had exactly that: WKWebView's ghost mousedown took the focus back (TestFlight 1.5.0 build 40).
- **The trigger is not an `<input>`.** A real field mid-page takes the focus (and starts the keyboard
  and Safari's scroll toward it) where it is, and then has to move -- the failure every earlier design
  shared. Its accessible name is "Search all exercises", which tests, Maestro and the tour find it by.
- **`exerciseSearchOpen` lives in UIContext, not LogTab**, because `AppShell` hides the chrome off
  it (`.app-shell--searching`: header, person bar, tab bar, SessionBar, plus the SessionBar's
  reserved bottom padding). Hiding is by CSS class, never by unmounting or wrapping: the chrome keeps
  its state, and a wrapper would become the sticky tab bar's containing block. Not per person (the
  person bar is hidden while it is open); not persisted (only a tap can raise the keyboard).
- **The route `/app/log/search` (`searchRoute.js`) FOLLOWS the state, only for Back.** React Router
  renders a navigation after the handler that asked for it, so the tap cannot wait for it. (Not a transition: `main.jsx` sets `useTransitions={false}`, or a navigation paints frames later than the writes beside it -- 19 e2e specs.) Both routes render the same
  `LogTab`, so switching between them does not remount it (`LogTab.test.jsx` would lose its open
  state if it did). Closing paths:
  - **Cancel / Escape** = `navigate(-1)` when the entry was pushed (`searchEntryPushedRef`), else
    close directly. Back's handling below then closes it, and the Log page comes back **where it
    was** (`pageScrollRef`, restored in a layout effect, and by the browser's own Back restore --
    the two agree only because the route is pushed first, step 0 above). `keyboard-scroll.spec.ts`'s
    Cancel test never scrolled before 2026-11-30, so it passed at 0 while Cancel lost the place; it
    now asserts a real scroll first. **The typed text goes with the screen**
    (`ExerciseSearchScreen`'s own `useState`): Cancel means "never mind", so the next search starts
    empty (Nate, 2026-11-27). It was a per-person persisted draft, kept across Cancel, a person
    switch and a reload, from when the field sat on the Log page itself; on its own screen that text
    read as stale. Don't move it back into `AppStateContext`. A choice or "+ Add your own exercise"
    still carries the term onward, and Back from a chosen exercise brings it back (below): that is
    the way back to results, not a draft, and it lives in the history entry, never in app state.
  - **Browser Back** closes it two ways, both needed: the route leaving the search path (works in
    `MemoryRouter`), and a **`popstate` listener** while open. A Back pressed before the search route
    has rendered never "leaves" anything, so only popstate sees it -- red in WebKit e2e without it.
  - **Choosing an exercise** (a result, or one created or opened from "+ Add your own exercise")
    leaves for it: the search's entry is REPLACED with what it showed (`keptSearchState`: the term
    and the scroll) and the exercise's route is pushed on top (below). **Back from the exercise
    reopens those results** as they were, unfocused (no tap, no keyboard; none is needed to read a
    list), scrolled back once the deferred list is drawn; a second Back is the Log page. Nate,
    2026-11-29: "clicking back should take you back to the screen which you came from". A reopened
    screen is an ordinary one: Cancel pops to the Log page, a choice leaves again.
  - **Arriving on the search route closed WITH kept results** (that Back, or a reload on it) reopens
    them, on a POP only: the replace a choice makes is not a move back to it.
  - **Arriving on the search route closed with nothing kept** (a restored `lastTab`, a deep link)
    goes to `/app/log`. `AppShell` also records the search route as `/app/log` in `lastTab`.
- **Back goes to the screen you came from because an open exercise is a ROUTE**
  (`/app/log/exercise/<id>`, `searchRoute.js`; Nate, 2026-11-29). Back and Forward are the
  browser's own; nothing keeps a selection and the history in step. It used to be app state
  (`selectedExerciseId`), so every Log screen was one URL and Back popped to an entry with the same
  address: nothing changed on screen and a second press was needed. **A first fix kept the state and
  synced it to history entries with three effects; it failed 22 e2e specs** (History's Done raced
  the sync and landed on the search screen). Don't bring a selection back into `AppStateContext`.
  - **`useExerciseScreen()` is the one way to open, switch or close an exercise.** `openExercise`
    pushes the route; `switchExercise` REPLACES it (a routine step, a temp id getting its real one),
    so Back leaves a routine instead of walking back through its steps -- the pills are how you move
    between steps; `closeExercise` ("← Log", finishing a routine, ending the workout) opens the Log
    page as a plain new screen, so Back from it returns to the exercise. Off the exercise screen it
    only resets `lastLogPath`. Plain navigation, deliberately: an earlier cut tagged each exercise
    with where it came from and stepped back when that was the Log page; Nate chose the simpler
    rule (2026-11-29). Every Back still changes the screen.
  - **Deleting the exercise on screen is `leaveDeletedExercise` = `useGoBack()`**, back to where it
    was opened from (or the Log page with no history). Opening the Log page instead would leave the
    deleted exercise's address one Back away, showing nothing. `keyboard-scroll.spec.ts` ("deleting
    the exercise on screen") and `LogTab.test.jsx` were both red with `closeExercise` there.
  - **The link is "← Log", not "← All exercises" (Nate, 2026-11-29).** It goes to the Log page, and
    "All exercises" is the search screen's A-Z list -- a different place under the same name. It
    names a destination, so it is `closeExercise`, not `useGoBack()`.
  - **`lastLogPath` (per person, `PERSON_DEFAULTS`) is the last Log screen**, kept by
    `SET_LAST_TAB` (the Log page or an exercise, never the search). The Log tab links to it
    (`TabsNav`'s `logPath`), so checking History mid-set and tapping Log comes back to the exercise;
    and `AppShell` replaces a COLD START on `/app/log` with it, because the App Store app always
    starts there and the open exercise used to come back with the persisted selection. Once, on
    mount: arriving on the Log page later is a choice. A fresh sign-in, a past session starting or
    ending, and ending a workout off the Log tab reset it to the Log page.
    - **⚠️ It is per person, and a person switch must not write it.** `AppShell`'s lastTab effect
      re-runs on the switch with the PREVIOUS person's path still in the URL; it skips that run
      (`recordedTabRef`). Recording it filed one person's exercise under the other, whose Log tab
      then opened it. `AppShell.test.jsx` and `keyboard-scroll.spec.ts` ("each person's Log tab")
      were both red without the guard.
    - **The Log tab is a plain `Link`, lit on every `/app/log` path.** A `NavLink` lights only when
      the URL is under its link, and that link is the LAST Log screen, which for a moment after
      leaving an exercise still names it (`TabsNav.test.jsx`).
  - **The tour opens its exercise by navigating to its route** and restores the snapshot's path;
    the draft is written in the same handler, and the navigation renders after it.
  - History's "← Back to {exercise}" is `useGoBack()`, so it returns to the exercise's entry.
    **After an edit it can't be**: the editing page is in between. A day opened from a program or from Trends
    (`historyDates.backPath`) is remembered with the edit (`editingFrom`), and Done opens that day again with a link
    straight to that page (test-2.6, PRG-F5).
  - Pinned by `LogTab.test.jsx`'s "Back from an exercise" block and routine tests,
    `AppShell.test.jsx` (relaunch), `AppStateContext.test.js` (`lastLogPath`), `searchRoute.test.js`
    and `keyboard-scroll.spec.ts`; each rule was verified red on its own.
- **The Log page stays MOUNTED, hidden (`hidden` attribute), while the screen is up.** Expanded
  lists stay expanded, and the past-workout wrapper keeps its tree position (below). The Add exercise
  dialog renders outside it, so "+ Add your own exercise" on the screen opens it over the screen.
- **Nothing on the screen is fixed, sized from JS, scroll-locked or moved.** The bar is
  `position: sticky` in flow at `top: var(--safe-top)`; the results are ordinary content. In the app
  the window shrinking above the keyboard just shortens the page. **Don't add a scroll lock, a touch
  guard, keyboard padding or a visualViewport-sized box here** -- each was a fix for the layer, each
  produced its own bug, and the history doc lists them.
- **An empty field lists the whole library A-Z** under "All exercises", with the hint above it, so
  it can be browsed (Nate, 2026-11-26); typing narrows it to ranked "Search results".
  `exerciseSearch.js#allSearchableExercises` is the same rows a search draws from (the household's
  own exercise still hides a library twin), so typing only ever narrows the list. Alphabetical, never
  by use: the same reason the picker is never reordered (below). The routine builder's add screen
  lists the library too, A-Z, under its Recent five (`RoutineExercisePicker`).
  - **⚠️ The list is drawn AFTER the tap** (`useDeferredValue(true, false)` in
    `ExerciseSearchScreen`). Whatever the screen draws on mount is drawn inside `openSearch`'s
    `flushSync`, before the focus that raises the keyboard; ~200 rows there held the tap 0.65-1.4s
    on a phone-speed CPU (Chromium 4-6x throttle), ~40-110ms without. The results also follow a
    deferred copy of the term, so a keystroke never waits on a long list. `keyboard-scroll.spec.ts`
    pins it deterministically: zero result rows exist at the instant the field takes the focus
    (213 without the deferral).
- **The screen waits for the LIBRARY (`useExercises`' `loading`), not the person's own list**
  (2026-11-27). It waited on `personExercisesLoading`, which usually lands first, so right after
  sign-up (and on lower under load) it said "All exercises" over "No exercises yet" until the
  library arrived. With no library on the device and its fetch paused or failing it says the library
  needs a connection (`unavailable`, on `resilience.md`'s register). `search-library-loading.spec.ts`
  holds the library response to pin it.
- Enter (the keyboard's Search key) blurs the field so every result can be seen; scrolling does not
  (the person may still be typing).
- Searching never hides or replaces anything on the Log page (the 2026-11-08 first-letter jump came
  from hiding the routine block above the field). The page is exactly what it was when Cancel
  brings it back.
- The screen is a region named "Exercise search", never "Search all exercises": Maestro matches
  labels, and `tapOn: 'Search all exercises'` must find the Log page's button.
- **e2e: use `support/exercises.ts`'s `searchTrigger` / `searchFor` / `searchField` / `searchScreen` /
  `closeSearch`**, never a bare `getByPlaceholder('Search all exercises').fill()` on
  the Log page -- there is no such field until the screen is open. (The routine builder's add screen
  has a real input with the same placeholder; reach it through `addExercisesToRoutine`.)
- Pinned by `ExercisePicker.test.jsx` (the trigger), `ExerciseSearchScreen.test.jsx`,
  `LogTab.test.jsx`'s "exercise search screen" block (the order inside the tap, Cancel, Back, the
  closed-route redirect, Add over the screen), `e2e/tests/keyboard-scroll.spec.ts` (frame-sampled:
  the field and the page never move from the tap through the keyboard and typing; results scroll
  with the page and end at "+ Add your own exercise"; Back however soon; by touch; by finger drag,
  including the Add dialog opened from the screen) and Maestro flow `09-search-focus-holds.yaml`
  (types with no tap on the field, so the focus must have held; a swipe with the keyboard up moves
  the results; with it put away, "+ Add your own exercise" is scrolled to and TAPPED -- Maestro
  counts a button behind the keyboard as visible, so only a tap proves it was reached; app evidence
  `[search] screen open, field focused true`).

## The picker is BOUNDED but never REORDERED

`ExercisePicker` reads two ways, and they want opposite orderings: **recognition** ("get me to
what's next") and **retrieval** ("where is Bulgarian Split Squat?"). Retrieval needs a position
that is the same on every visit, so the alphabetical order `PersonExerciseService.listForPerson`
returns is preserved exactly.

- **Never rank the picker by recency or frequency.** It was considered and rejected: a list that
  re-sorts itself between visits cannot be learned, and "Previously Logged" grows
  monotonically forever, so it is the list most in need of a stable position. Bounding is the only
  lever, because it shortens a list without moving anything in it. (`PersonExerciseDto` carries no
  `lastLoggedAt`/`logCount` and deliberately should not gain them for this purpose — see
  `docs/exercise-favorites-redesign.md`'s 2026-09-04 entry.)
- **Groups are bounded by ROWS, not by a count of items** (`--picker-chip-rows`, index.css).
  Chips are variable-width, so a fixed item cap shows a wildly different amount of the list
  depending on how long someone's exercise names are. Rows also make the bound responsive for
  free: a wider screen fits more chips per row and therefore shows more items in the same nine
  rows. **A test that pins an item count is pinning the wrong thing** — `picker-bounds.spec.ts`
  counts distinct row tops, and runs at a 390px viewport because at 1280px forty chips fit inside
  nine rows and there is nothing to assert.
- **The clip is pure CSS; the hook only measures.** `.picker-chip-wrap--clipped` caps the height,
  so the first paint is already correct at any width — measuring first and rendering second would
  cost a wrong-height frame on the app's most-used screen. `useChipRowOverflow` adds only the two
  things CSS cannot express: whether to offer the disclosure, and which chips are past the cut.
- **`.picker-chip` pins its own height and stays single-line.** That is what makes every wrapped
  row exactly `--picker-chip-h`, which is what lets the clip land on a row boundary. Derive the
  height from padding instead, or let a long name wrap, and the clip silently lands mid-row.
  Truncation is visual only — the full name stays in `aria-label`. Each chip also carries the
  exercise's picture (34px, 2026-12-16), looked up in the CATALOG by id (`catalogById`), since the
  person's rows have no `imageKey`; the ellipsis is on `.picker-chip-name`, beside it.
- **The overflow must be `inert`.** A clipped-but-present chip is still focusable, still in the
  accessibility tree, and **still passes Playwright's `toBeVisible()`**. Dropping it from the DOM
  instead is the bug: that shrinks the container below its own cap, which re-fires the observer,
  which reports no overflow, which restores it — an oscillation. See `useChipRowOverflow`'s header.
- **The disclosure sits BELOW its list, and the chevron flips.** Beside the section heading it read
  as decoration on a label and sat nowhere near the place the list stops. The chevron carries most
  of the signal because the clip lands on a row boundary, so a truncated list looks deliberately
  complete — no half-row peeks out to suggest otherwise.
- **Every disclosure label names its own noun** (`Show all 40 favorites` / `Collapse favorites`).
  Up to three are on screen at once and Playwright matches an accessible name by **substring**, so
  a bare "Show all" (or "Collapse") is mutually ambiguous. The label is a **direct text-node
  child** beside the icon, never wrapped in a `<span>` — RTL's `getByText` concatenates only direct
  text children.
- **With no routine, the page opens on a shelf of workouts** (`ReadyMadeShelf.jsx`; Nate, 2026-12-27: "B. Shelf on
  Log", then "A. First on the shelf"). Few new people found Explore, one tab away. It holds their own last workout
  from the day AFTER it (on the day itself they have just done it), then Explore's cards, then "Or make your own
  routine". The program "Strong Start" is second among those, after the quickest workout (Nate, 2026-12-30), found by its
  name (`useReadyMade.js#FIRST_PROGRAM`), so it is simply not there while it isn't published. It goes once they have a routine, while a workout is under way, or when they close it, which is the
  stored dismissal the one-line "create a routine" prompt had. That line is still what shows where the shelf would
  be empty: Explore off or never loaded here, and no workout yet.
  - It reads the gallery and History as this device has them, so it is the same in every mode
    (`log-shelf.spec.ts`), and its row keeps one height, so the exercises under it don't move when cards arrive.
  - The row is a new element when their workout arrives after Explore's cards: the browser keeps a snapped row on
    the card it was at, which left theirs out of sight to the left.
- **A person is offered starters until they have five exercises of their own** (`starterExercises.js`):
  the same pictured rows and preview button as search (`ExerciseSearchResults`), a fixed list in a fixed
  order. With nothing on their list it is "Start with one of these" (under the shelf, "Or start with one exercise") and all five; after that "Try one of
  these", below their own and less what they have. They used to go with the first exercise logged, which
  left a page with one chip on it (Nate, 2026-12-26). Opening one adds nothing; logging a set (or a favorite) does. They come from
  the cached library through `allSearchableExercises`, so a household exercise of the same name
  wins, as in search, and they show in every connectivity mode whenever the library is on the
  device (`log-starters.spec.ts`'s parity block); with no library, the old "Let's find your first
  exercise" copy. The names are LIBRARY names: a rename in a migration drops one silently, which is
  why `log-starters.spec.ts` asserts all five against the real seed.
  **The list learns of the first set from `LOG_SET`'s `onSettled`**, which invalidates
  `personExercises` when the cached list lacks the set's exercise (and holds no temp exercise, which
  a refetch would drop). LogTab's refresh on the way back to the picker can be answered before the
  set exists and then stands for 60s; lower's burn-in caught it, and the spec now holds the save.
- **The Log page's top (Duet loop 4): routines in a sideways row, favorites as a grid.** "Start a
  routine" shows the first four routines (`ROUTINE_PREVIEW_COUNT`) as cards in a scroll-snap row;
  with more than one, a "View all N" link (`aria-label="View all N routines"`) goes to the Routines tab.
  From six routines the row ends on `AllRoutinesCard`: "All 12 routines", the next three names and "and 5
  more", one button to the same tab. Swiping to the end of four cards looked like the end of the list
  (Nate, 2026-12-26). Five are all shown, so the card never stands in for just one. The row keeps its
  place per person while the app is open (`useSideScroll`'s `placeKey`), so Back returns to the same card.
  It used to appear only past four, so on a desktop, where nothing swipes, a fourth card off the edge
  could not be reached at all (Nate, 2026-12-23). With a mouse the row also has arrows
  (`shared/ScrollArrows.jsx` over `hooks/useSideScroll.js`, shared with Explore's row). There is no
  expand-in-place for routines any more. Favorites are a two-column grid (three from 720px) of
  pictured tiles, picture and name only (the last-set line went in loop 5, N10), the "+ Add your own
  exercise" tile last (it carries the tour's anchor). Past seven favorites, "Show all N favorites" / "Collapse favorites" as before. Previously
  Logged stays the bounded chip group described above. The tiles are A to Z, never by last use.
- **Expanded state is local `useState` + `key={activePersonId}` on `<ExercisePicker>`.** The picker
  is NOT unmounted by a person switch on its own (AppShell navigates to that person's `lastTab`,
  usually this one), so without the key one person's expanded list shows on the next person's
  screen. Same isolation route `useExerciseFilter` takes on History/PRs, and it keeps a
  visit-scoped preference out of the persisted `PERSON_DEFAULTS` schema.

## Routine stepping is index-based, and that is load-bearing

A routine may list the same exercise more than once (bench, row, bench). `AppStateContext`'s
`routineIndex`, `JUMP_TO_ROUTINE_INDEX`, `NEXT_EXERCISE_IN_ROUTINE` and `LogTab`'s pill strip
(`key={`${exerciseId}-${idx}`}`) are all keyed on **position**, never on exercise id. Resolving the
current step by exercise id would collapse the duplicates back together.

Two consequences that are correct, not bugs: with *adjacent* duplicates "Next exercise" leaves
the open exercise unchanged, so only the pill and the "n of m" counter move; and both positions
write into the same exercise's single set list for the session, which is the whole point of
cycling back.

### A green pill means a set was logged AT that step — never "it's behind you"

`utils/routineProgress.js` is the one derivation behind the pills, the Next/Finish button and the
routine question's status line. Pills used to go green for `idx < routineIndex`, so skipping ahead painted every
earlier exercise as complete.

- **Done = the step index is in `PERSON_DEFAULTS.routineLoggedSteps`**, recorded synchronously when
  a set is logged for the current step's exercise (`ExerciseDetail`'s `onSetLogged` →
  `LogTab.handleSetLogged`). By index, for the duplicate-exercise reason above. A set logged off-script
  (its exercise opened from the picker while the routine runs) is recorded the same way, at the step
  `stepForOutsideSet` names: where that exercise's work already went, else its first position, and
  never a step with a number of sets.
- **Next on the Apple Watch moves this page too** (Nate, 2026-12-28), unless the person is mid-set here: numbers
  typed and not logged, a box in use, a hold running, a sheet open. It then stays until the next move. A page on
  another exercise, tab or person is left alone; coming back to the step's own page follows then.
  `routineMovedFrom` is the step it was at, and a set logged for that exercise meanwhile counts there, toward its
  number of sets.
- **⚠️ Never derive "done" from the workout's sets** (`useSessionEntries`, History). Two reasons, each a bug
  we shipped or nearly did:
  - **A routine starts fresh** (Nate, 2026-12-26). Off-script sets used to be read from the workout, so a
    routine started partway through one came up with earlier exercises already checked. Leaving out sets
    timed before the routine began worked only until they had saved: a set from History carries no time.
    So the credit is recorded at the tap, like any other step's. What that gives up: an off-script set
    logged on ANOTHER device while the routine runs here no longer ticks a step.
  - A set leaves `useSessionEntries` the moment its LOG_SET succeeds and returns only when `history`'s
    refetch lands (the window `SessionSummary#mayHaveServerRows` describes). Online, finishing inside
    it counted the step just logged as skipped. `parity-routine-progress.spec.ts` caught it
    intermittently; delaying `/history` reproduces it every time.
- **Un-greening is explicit:** Remove on "This workout" forgets that exercise's steps
  (`FORGET_ROUTINE_STEPS_LOGGED`), and so does deleting the last set logged at a step
  (`FORGET_ROUTINE_SET`). Until 2.4 that one was left done; counting sets made it easy to get right.
- **A step with a target number of sets is done at that many.** `routineSets` (`[{ id, stepId }]`, beside
  `routineLoggedSteps`) holds the sets logged at each step of this run, by the device's own name for
  them, so counting never waits for the server and never loses a set between its save and `history`'s
  refetch. Nothing logged outside the routine counts. Part-way is neither done nor skipped: stopping
  early is the person's call. A run saved by a build without `routineSets` counts one set for each
  recorded step.
- **Skipped = not done and before the furthest point reached** (the later of the current step and
  the last done one), so going back to fill a gap leaves the steps in between reading as skipped.
- **A step opens at its top** (`useStepSlide`'s `scrollTo`; Duet, 2026-12-25). Next is always in reach in
  the bar, so it was tapped from far down the last exercise and the next one opened part way down.
- **"Next exercise" goes forward only**, to the next step that is not done; with none ahead there is
  no Next (a phone's bar says "Finish"). Wrapping back to earlier skipped steps would mean a deliberately skipped step
  could never be finished past — the pills are how you go back.
- A pill's status is carried by `aria-label` (`"Bench Press, done"` / `", skipped"`) and a check
  icon, not colour alone. Use `aria-label` rather than an `sr-only` span: browsers differ on
  whitespace around a visually hidden span, and e2e selects pills by exact name.

### A self-paced routine's targets: the card's first page, and what each set starts from

Nate's three rules (2026-12-25), after a first design put a Target line and a set counter on the screen:

1. The target is the **first page of the "Last time" card**, not another line: "55 lb × 8", "Set 2 of 3",
   then "All 3 sets done". Where the sets differ each is a pill with the next one tinted, and a shared
   unit goes on the label ("Target · lb"): repeated in every pill it stacked them one to a line on a
   phone and pushed Log set under the bar.
2. The **picture's corner** counts: ×3 until the first set, 1/3, then the check.
3. **A set with a target starts at it, always.** Not at the weight just lifted, not at last time's. Without
   one, everything is as it was. This replaces "a target never prefills": what the 2026-08-12 incident
   was about is a prefill replacing a number somebody TYPED, and that still can't happen, because the
   target is part of `prefill`, which the stamp already guards.

A person with no reps of their own sees the plan's (`planTargets.js`; Nate, 2026-12-28), and those don't start the set:
last time does, or the plan's reps the first time. A hold has sets only. On an iPad on its side, and
a short laptop window, the page loses a little air while a routine runs so Log set clears the bar
(`index.css`, last block). Pinned by `parity-self-paced-targets.spec.ts` in every mode.

### Suggested weights: an offer in the Target card

Nate, 2026-12-26: "I like option A, and I want to make sure we don't lose the N number of reps until est 1rm", then
"I think this makes sense. Make sure it look premium". So the record hint keeps its place under the numbers, and the
offer sits in the Target card: "You hit 3 × 10 last time" and a soft gray "Try 162.5 lb". The peach on this screen
belongs to the record, so the button has none.

- **The rule is one pure function**, `utils/suggestedTarget.js#suggestTarget`, from numbers on the device: every planned
  set at the target or better in the last workout, warm-ups aside. Up by the person's weight step, or one more rep where
  that step is over a tenth of the weight. From what they really did when that was more than the target. Nothing after
  28 days, on an assisted machine, where the sets differ, or once a set is logged at the step.
- **A routine with the same lift at two steps offers it at the heavier one only** (`isHeaviestStep`). Last time's sets don't
  say which step they were logged at, so 3 × 8 at 100 lb and later at 80 lb offered 105 at the lighter one (Fable's review,
  2026-12-27). Sets from a lighter step never reach the heavier target. On a tie, or where the other step has no weight,
  neither offers. A step where the lift is another choice counts too.
- **Taking it moves the TARGET**, so the prefill, the Watch and the next workout follow with nothing new to read. A number
  typed before the tap gives way to it. "+2.5" and Undo stand until the first set; they are this screen's own state,
  so leaving it keeps the new target and drops the Undo.
- **`RAISE_TARGET` carries `from` and `to`.** It may wait hours for a signal; a target somebody changed since is left
  alone, and a replay does nothing. The run copies its targets when it opens, on the first set, which is queued behind it.
- **Who sees it**: `suggestWeights` on each person in `/me`, decided by `PersonService#suggestsWeights`. Missing (a snapshot
  from before V197) is off, because a trainer's client must not see one until the trainer says so.

### A timed routine's weights, kept for next time

Built with programs (2026-12-27): a program done three times asked for every weight three times, because a review fills
in from targets and never from the last set (Nate, Dec 11). So the review can write the person's target.

- **Weights only** (`utils/nextWeights.js`). The weight is what somebody picks up before a step; the reps are what they
  then manage, so those are asked each time. Planned reps stay as they are, and none are made up.
- **"Remember these weights"** shows only when saving would change a target, and starts on. **"Try 32.5 lb next time"** sits
  under a line that was easy: 12 or more reps in every round where no reps are planned (15 where the step up is over a
  tenth of the weight), else `suggestTarget`'s own rule. It needs `suggestWeights`; the switch doesn't.
- **The same step up, once, for lifting heavier outside the routine** (`liftedElsewhere`), with the reason under it: "You did
  45 lb × 12 on Dec 23". Nate, 2026-12-27, agreed to three points: every set counts wherever it is logged; each routine
  keeps its own weight; lifting elsewhere can only prompt an offer. So it is one step, never the weight lifted there, and
  only a tap moves it. It takes 12 reps or more, in the last four weeks, at the weight it offers, and 8 or more in every
  round here; not where reps are planned, since those already say whether it was easy.
- **Once for a weight, on this device** (`lib/outsideOffers.js`). Somebody who lifts heavy and also does a circuit has the
  same reason in every workout. Another weight in the routine makes another offer.
- **On a trainer's account only blanks are filled**: a weight the trainer planned is never moved by a review.
- Both live on the run (`run.review[personId]`), so a reload keeps them, and are sent only on Save, behind the sets, as
  `RAISE_TARGET` with `from` and `to`. A target that was empty starts from `{}`. Rounds at different weights travel as `sets`.
- **The server makes a first target only for an exercise the step can really be done with** (its own, an alternative, or
  the one kept): one done there once has nowhere to keep it (`RoutineTargets#raise`).
- Tests: `nextWeights.test.js`, `TimedReview.test.jsx`, `SuggestedWeightTest`, `parity-timed-weights.spec.ts`.

### A timed routine's Target line: shown and NEVER prefilled

`ExerciseDetail`'s Target line reads the routine step at `routineIndex` (`prescribed`, from
`LogTab`; by position, never by exercise id, since a routine may repeat an exercise). It is text
and nothing else: it never writes the weight, reps or Time fields
(`docs/incidents/2026-08-12-prefill-overwrites-typed-weight.md`).

- **On a TIMED routine (phase 3) it also carries the step's time, the rest after it and the step
  note** ("Target 5:00 · rest 0:30 · Easy pace"): `prescribedTimed` / `prescribedRestSeconds` from
  `LogTab`, formatted by `timedSteps.js#formatStepTarget`, the one rule the builder uses too. The rest
  is as it is RUN (`restAfter`: none after the last step). Any other routine has no line (above).
- **Nothing counts down here, ever: the player does (phase 4).** Starting a timed
  routine opens the player (`components/timed/`, below) instead of today's routine flow, so this
  line shows the step's time only where the player is not running it. Don't start a timer from it.
- Pinned by `ExerciseDetail.test.jsx`'s "Target line" block (verified red without the note).

### While the player runs someone's routine, the Log page steps aside

A person in a playing timed run (`useTimedPlay().includes(personId)`, with their run key on both the
player's run and their own `routineRun`) still has a Log page: they can open it from the playing bar's
tabs and log off-script. Three things change there, all in `LogTab` / `ExerciseDetail`:

- **No routine card, no Target line** (`inPlayer`): the player is the routine's one place. Two places
  that each move the routine on would disagree about where it is.
- **A set logged there carries the player's step** (`playerStepIdFor`: the step on screen, or the next
  one when it is the same exercise), so it counts for that step exactly as a routine-card set would.
- **The rest timer does not start** for a person in the run: the player's own rest is the rest, and a
  second clock under the playing bar would contradict it.

The player itself logs nothing (Nate, Dec 4): it keeps a result per step and person
(`utils/timedPlay.js`, `results[seg][personId]` = seconds, skipped, clock-timed) for the review to
save (phase 5), so in-player logging can later go through the same save path. Its rules:

- **One run per device, wall clock only.** `TimedPlayContext` holds it and writes it to localStorage
  synchronously on every change (`lib/timedPlayPersistence.js`, keyed by account and LOGIN, the same
  reason as the app-state snapshot); `timedPlay.js#catchUp` moves it on from timestamps, never by
  counting ticks, so a reload, a kill or a locked phone comes back where the clock says it is.
  `persistedCompatibility.test.js`'s `timedRunV1` freezes the shape.
- **The large picture shows on a step, on Get ready and on a rest** (Nate, 2026-12-26 and 2026-12-30). Getting
  ready and resting show the next step's, so its flight from the Next bar comes as the rest begins, and is left
  out when the step starts because its picture is already there.
- **A step left in its first 5 seconds is skipped** (`SKIP_FLOOR_MS`); after that End keeps the time it
  ran, on an Until done step too, whether or not anyone ticked their check. That is deliberate, so that
  ending needs no extra tap (Nate, 2026-12-26); PR 785 changed it for a few hours after a regression run
  read "0 of 2 done", then two sets in the review, as a bug. **Skip on a Countdown is always a skip** and goes straight to the next step, past the rests in
  between (Nate, Dec 13: Skip means "didn't do it"; Duet saw six seconds of bench come in as its
  target). **Skip on an Until done step moves on like Done**, counted for everyone whether or not they
  checked in (past the floor). `timedPlay.js#skip`.
- **End pauses the clock while it asks; Cancel resumes it** (Duet, Dec 13: a step ended 2s in came in
  kept, because the clock ran on under the question). The step is judged at the End TAP: `end()` folds
  an open pause into `pausedMs`. A run already paused stays paused on Cancel. The cancel hook is
  `openConfirm`'s `onCancel` (Cancel, the X, Escape).
- **A 0 target means none, exactly as the review reads it** (`playSteps.js#targetOf`): 0 reps is no
  reps; 0 weight is no weight on an external-load exercise, but stays 0 on a bodyweight or timed one.
  The player shows a dash rather than "0 lb" for a 0x0 bench (Duet, Dec 13).
- **The finish screen's Exercises count is the exercises done** (a ticked or saved round), not the
  routine's exercise count. A run waiting on a Done, or paused, for `IDLE_END_MS` ends at the moment it went idle.
- **Starting goes through `useRoutineStart`** like any routine (`plays(routine)` = timed and early
  access), and so through `startRoutine` / `startRoutineTogether`: each person still gets their own
  run in their own slice, which is what the routine's end, History and the report read. A family run
  passes `firstPath: PLAY_PATH`, so whoever is switched to opens the player, not a Log step.
- **Ending stamps each person's run with when it ended** (`stampRoutineRunEnded`), once, and the run
  waits for its review; Discard ends everyone's routine (`endRoutineFor`) and forgets the run.
- **Minimized, the SessionBar becomes the mini player** (`frontend-core.md`, "The bottom chrome").
- **Rounds and sections are expanded at Start** (`playSteps.js`: warm-up once, the workout once per
  round with each step's `round`, cool-down once), so each round's step has its own result and review
  row. `segmentsOf` puts the routine's rest between rounds (seconds, or Until ready: a rest that waits
  for Start) in place of the round's last step's own rest, and no rest between sections.
- **A check-in only marks a person done; it saves nothing and moves nothing** (`run.checks`, cleared
  when the run moves on). The Next bar's Done moves everyone on, checked or not, and its time counts.
- **The routine list (the progress bar's sheet) is to read, never to jump**: its rows are not
  buttons. Back/Skip move the run.
  It is drawn in the builder's and the review's containers (`RoutineSection`, Nate, 2026-12-26: a line of
  words said the workout repeats, where the other two screens put a box around it). The workout is there
  once, not once per round: its box carries "3 rounds" and, while it is under way, "Round 2 of 3" in
  the exercise count's place.
- **Its pictures count rounds across the whole routine** (`ProgressBadge`, the self-paced card's own; Nate,
  2026-12-26): "×3", "1/3", "2/3", then the check once every round is done. A warm-up, a cool-down and a
  single round have only the check. It counts what was really done (`timedPlay.js#roundsDone`): a skipped
  round never counts, so that exercise ends on "2/3"; one Back reopened comes off until it is left again; in
  a family run a round counts once anyone did it, as on the finish. The round under way has no mark of its
  own: the current step is highlighted, the ones behind it are muted, and a skipped one says "Skipped" where
  its time was.
- **The finish shows only for a run that reached its end** (`finished`, set by `moveOn`; End never
  sets it), once (`celebrated`), before the review.
- **Lanes list everyone, always** (the player hand-off, replacing Dec 7's "no targets on the
  get-ready, leave people off"): getting ready and resting each lane shows the NEXT step's target; no
  target is a dash; nobody with a target on a timed step shows the step's length. **Solo is the
  exception (Nate, Dec 11):** one "Target" lane with no avatar, shown ONLY when the step has a
  target; with none there is no lane at all (the clock's caption already gives the length).
- **Ended, the player is one page (`TimedFinish.jsx`; Nate, 2026-12-30, "This looks good").** Until 2.6 it took four
  taps and up to four screens: a celebration, the review, "End this workout?" and "Workout done". Now the workout's
  card is there at once (one each together, as on History, in a pager), with one line under it that leads to the
  numbers ("Counted your reps? Log reps", or "Your sets. Review"), then Keep logging, Done and Discard. Done saves and
  ends everyone's workout; the card's words are honest when it was stopped early. The household offer ("Who else
  trains with you?") is a row on it, due by the same rule as on the end sheet (`useHouseholdAsk.js`), and Done
  declines it.
- **The numbers behind it (phase 5, `TimedReview.jsx`; rebuilt from the review hand-off, Dec 11).** Rows (one per round) from `timedReview.js#reviewRows`, grouped into one LINE per
  exercise (`reviewLines`, by `baseIndex`) under the builder's sections and repeat box. No edit mode:
  each line is a button opening a bottom sheet (weight once or per round, each round's check and reps
  or time, typed `TargetField`s). Person pills (`PersonPillButton`) only for two or more people this
  login may log for, the person on the phone first, a gray count of lines with a blank. A
  missing number is a blank (an empty box and "Add", in ordinary colors, never the warning ones: Nate,
  Dec 25), never required. Edits go into the persisted run
  (`play.replace` + `editRows`/`editLine`), so a reload keeps them. Done there goes back to the page. Saving
  (`useRunReview.js#useSaveRun`) dispatches one durable `LOG_SET` per ticked round (`reviewWrites`), then
  `endRoutineFor`, then the End of each person whose OPEN workout holds the run (`runInLiveWorkout`). Data rules:
  `workout-data-model.md`, "Timed routines: the review and save".
- **A set logged on the Log page during the run marks the player's step saved**
  (`LogTab#handleSetLogged` → `markStepSaved` with the set's tempId, through `playerStepIndexFor`,
  only while the run is `playing`). That mark is what keeps the review from logging it twice; don't
  route it through `recordRoutineStepLogged`, which is the routine CARD's progress.
- **The Log page says a review is waiting**: a "Routine to review" card ("Unsaved routine from 6:10
  PM", Review opens the player), for anyone in the run, never while a past session is being edited.
  While the review waits the bottom bar stays the playing bar, so there is no End workout there: the
  review is the way out (Save or Discard).
- **Following on your own phone (phase 6, `FollowAlong.jsx`; `docs/architecture/follow-along.md`).**
  A phone that joined someone else's family routine plays the same player, in step with the
  starter's phone (`groupRun.js#applySnapshot`), and **Leave is its only control** (Nate, Dec 14,
  "make that obvious"): no End, no Back/Pause/Skip/+30s, no check-ins, the Next bar reads "Up next"
  and is not a button, and `TimedPlayContext#act` ignores every action while `isFollowing`. The
  controls' place says who does ("Dad controls this routine", "Paused by Dad", "Waiting for Dad to
  tap Done") with "Leave anytime. You'll go to your own review." Leave goes to the person's OWN
  review (their run, their sets); opening the link again before saving rejoins at the current step,
  the steps missed counted as skipped (`rejoinGroup`'s `gaps`). **Joining REPLACES the follow
  link's history entry with the player** (`follow`'s `navigate(PLAY_PATH, { replace: true })`):
  pushed, Minimize's Back landed on `/app/follow/…`, which joined again and reopened the player, so
  Minimize did nothing on a joined phone (found by `parity-follow-along.spec.ts`; pinned by
  `TimedPlayContext.test.jsx`, verified red). After 60s with nothing from the
  starter's phone it offers "Continue on your own" (`goOwnWay`): the run becomes this phone's, and
  the starter's phone shows "Left · Step 4 of 5".
- **The starter's phone keeps everyone in view** (`StarterPresence`, only when `play.role ===
  'starter'`: a phone that went its own way listed itself, Duet Dec 16): under the names, in the markup
  too, from Start (Duet Dec 17), a line per person and no sentence above them (Nate, Dec 22), from `groupRun.js#followerLines`: "Invited, not here yet",
  "On Sam's phone · Step 3 of 5", "On their own · Step 5 of 5", "Left · Step 4 of 5", "Finished on their own"
  (V151) or "Not connected" (10s without a check-in), in body text with a dot per state. They
  leave this phone's run (`away`: off the lanes, the Who's in it sheet says "On their own phone",
  Finish skips them), and its review says "Sam reviews and saves on their own phone" and saves and
  discards nothing for them.
- **A following phone has no dead control anywhere (Duet, Dec 16).** The playing bar shows no
  button for it and its tray no check-ins, with Leave where End routine would be (the player's
  own confirm, `askToLeave.js`); the clock's caption says "so far", never "Tap Done below";
  after 10s without the starter it says "Can't reach Dad's phone right now" (`starterQuietText`),
  and never "Your timer is still going" while the run is paused (Duet, Dec 17).
- **Back keeps a done step's result aside (`timedPlay.js#back`, `undone`), on every phone.** A redo
  left as a skip gets the earlier result back; done again, the redo's wins (Duet, Dec 17: a follower
  who had done the step and left during the redo saw it Skipped).
- **"Who's doing this?" marks who can follow** ("Can follow on their own phone.", `hasOwnLogin` on
  /me's people: a login other than this one, the invite's own rule), only on a routine that plays.
- **After Leave, the review offers Back to the routine** until it is saved: it navigates (replace)
  to the follow page, the one way into a group, whose `follow()` rejoins a left run. When the
  routine is over or out of reach, that page offers "Back to your review" instead of Routines.
- **A routine already in this phone's player is Open on the Routines tab**, never Join or Start
  (`RoutinesTab`'s `InPlayerRow`, for a person in the run).
- Pinned by `timedPlay.test.js`, `TimedPlayContext.test.jsx`, `TimedPlayer.test.jsx`,
  `parity-timed-start.spec.ts`, `parity-player-leave-reopen.spec.ts`, `parity-timed-review.spec.ts`, `parity-follow-along.spec.ts` (all verified red with
  offline modes broken) and `timed-player-resume.spec.ts` (online only: a reload offline needs the
  service worker).

### Saying the next exercise

Off until turned on (Nate liked the idea on 2026-12-27; it came from reviews of other timer apps). For someone whose
phone is across the room, so the words are about what to do next and nothing else: no targets, no time left.

| The run gets to | It says |
|---|---|
| the get-ready | "Get ready. Next: Squat", or "Get ready. Warm-up: Jumping Jack" |
| a rest | "Rest. Next: Push-up", or "Rest. Round 2: Squat" |
| the step after either | nothing: it was just named, and the beep starts it |
| 10 seconds before a step that no rest leads into, on a Countdown of 30 seconds or longer | "Next: Lunge" |
| that step | "Lunge" |
| the end | "Routine complete" |

- A note is read with the name up to 40 characters ("left side"). A longer one stays on the screen.
- `spokenLine` compares the view before with the view after, as `cueBetween` does, so Skip and Back need nothing of
  their own. It shares `nextParts` with the Next bar, so both name a round or circuit alike.
- **Per device, not per person**: on a family routine only one phone in the room should talk. The switch is in App
  settings and on top of the player's routine list. It isn't a mute button on the player: Nate doesn't want one, people
  use the phone's own controls (2026-12-25).
- **The built-in voice, to start** (Nate, 2026-12-27, after asking whether it would sound robotic). `SpokenSounds.voice`
  and `bestVoice` take the most natural English one installed; iOS comes with a basic one, and better ones are the
  person's own download. Recordings in one natural voice are a possible later step, with this as the fallback. They
  would slot in where a phrase becomes a file (`SpokenSounds.file(for:)`) and in `speech.js#speak`.
- Turning it on says a sample at once. That tap is also what unlocks speech in an iPhone's browser.
- In a browser it is `speechSynthesis`, on screen only. Safari lowers other audio while it speaks (WebKit bug 278598)
  and may interrupt the page's own audio session, which is how the player recognises a phone call: `isSpeaking` tells
  the two apart. In the App Store app it is a sound file, on screen and locked: `native-apps-reference.md`, "The Live
  Activity".

### The routine card: pictures, with Next in the bar

A self-paced routine felt "less premium" than the timed player (Nate, 2026-12-24). `RoutineRunCard.jsx`
replaced a row of text pills, a scrollbar and a dark button; `layout/RoutineBar.jsx` gave the bottom bar
the mini player's look, so the two kinds of routine read as one app.

- **Turned down by Nate:** a big hero picture per exercise (too much space, too much scrolling), a
  checklist you log from (too different from logging a set), a big dark Next button ("clunky"), and a
  small peach Next in the card's top line. A cream "Up next" panel at the card's right end shipped to
  lower and went after Nate used it on a phone held sideways (2026-12-26): it took a quarter of the card
  to repeat what the bar under it already said.
- **Where Next is.** In the bottom bar, at every width and on every tab. `barHasNext` false covers the
  bar being taken by something else: the card then has a Next row under its pictures. On the last
  exercise with one still to do, wide screens show no Finish in the bar on Log, since End routine and End
  workout are both there.
- **Next on another tab moves the routine and stays on that tab**, as the timed bar's button does; it
  sets the Log tab's place (`setLastLogPath`). A tap on the rest of the bar, or a swipe up, opens the
  exercise.
- **The bar shows the ACTIVE person's routine**, as the plain session bar shows their workout. It is
  there from the start of the routine, before the first set, because a phone has no other Next.
- **A phone's bar has no End workout**: there is no room beside the clock and Next, and End routine on Log
  offers it. The workout's start time is left out for the same reason; History has it.
- **Finishing.** The card's own
  `End routine` is the way out, and once every exercise has its check it becomes a softly tinted
  `Finish routine`. At the same moment the bar has a `Finish` in the same tint at every size, in place
  of `End workout` on wide screens (same sheet): after the last set the card can be scrolled away. Nate turned down
  a finish block at the card's end (a ring and a peach glow) once it was on a real screen: it looked
  out of place in this app (2026-12-25). A finish tile at the end of the row was the other idea; it
  would scroll out of view and read as one more exercise.
- **Double taps.** Next turns into the exercise after it, so the second half of a double tap would skip
  one, or on the last step land on whatever took its place (so the pictures share its guard).
  iPhone Safari reports every tap as a first click, so `useMultiTapGuard` also goes by time there.
- **On a phone the weight and reps sit side by side** and the muscles go under the name, so Log set
  stays above the bars at 402px wide. At 320px the steppers stack as before.
- The step slide is the Web Animations API on a wrapper, not a remount: `ExerciseDetail` holds drafts and
  timers that must outlive a step.
- Pinned by `RoutineRunCard.test.jsx`, `RoutineBar.test.jsx`, `useMultiTapGuard.test.jsx`,
  `parity-routine-bar.spec.ts` and `routine-card-layout.spec.ts`.

### Every routine control lives in the card, and none of them may be gated on `selectedExercise`

`LogTab`'s routine card renders above **both** the picker and the exercise screen, which makes it
on Log for the whole life of a routine. That is why it carries the controls (Next aside:
above), and why a gate on `selectedExercise` is wrong on any of them: the picker is a normal mid-routine
place to be (back out, log something off-script, resume), and a gated control leaves a position
readout there with nothing but the pictures to act on.

- **`Next exercise` is deliberately ungated.** It briefly wasn't: the condition
  came along verbatim in #64 when the button moved up out of `ExerciseDetail` (which only renders
  *with* an exercise open), so it was incidental, never a decision. From the picker the label still
  means what it says — it advances a step and opens it.
- **`End routine` is the early exit, and it must stay reachable from step 1.** Before it, the only
  control that cleared routine state was `Finish routine`, which appeared on the **last** step
  alone — so leaving a routine early meant stepping through the remainder or scrubbing the pill
  strip to its end and tapping in. Reaching the end is not a precondition for stopping.
- **`Finish routine` and `End routine` open the SAME question (Nate, 2026-12-03), and so does the
  session bar's `End workout` while a routine runs (2026-12-06; it used to end the routine
  silently)** — the end-workout sheet in its routine form (`EndWorkoutSheet`'s `RoutineActions`,
  rendered by `SessionBar`; `LogTab#askToEndRoutine` and the bar open it through UIContext's
  `endSheet`, both building the facts with `routineProgress.js#routineQuestion`, the bar through
  `hooks/useRunningRoutine.js` since LogTab is not mounted on other tabs). Title
  "End {routine}?", a status line ("2 of 3 done · 1 skipped"), "Your workout keeps going until
  you end it.", then three stacked buttons, each naming what it ENDS. **ONE sheet** (Nate,
  2026-12-06; a question with no card followed by a "Routine complete" screen was the version he
  rejected): it shows what was done while it asks, and nothing follows a choice (below):
  - **End routine & workout** = the End workout tap exactly (no second confirm); what follows is
    below.
  - **End routine only** = `END_ROUTINE`, which leaves the open exercise **alone**, so the person
    stays on the exercise they were on, session running, free to keep logging off-script.
  - **Back to routine** = nothing (like the X and Escape).
  It replaced two toasts ("Routine finished — N skipped", "Routine ended.") that said nothing
  about the workout carrying on, so people finished a routine and left the session open. It is a
  choice, not an "are you sure?", which is why the old "no confirm on End routine" rule no longer
  applies. Labels are mutually containing ("End routine" ⊂ "End routine only"): scope selectors
  to the dialog, `exact: true` for the bare one.
- **A finished routine asks the workout's question, not the routine's (Nate, 2026-12-26, on his phone:
  "it is the wrong card - it should be the end workout card").** `routineQuestion`'s `finished` (every
  step done) turns the sheet into the plain End workout one:
  "End this workout?", the workout's card with its headline in place of the records list, no status
  line. `Keep logging` replaces Cancel and is "End routine only"; the X and Escape change nothing. It keeps the question in the title rather than saying
  "Workout done", because nothing has ended yet and someone closing it would leave a workout running.
  With any exercise not done, or no workout to end, it is the routine's question as below.
- **The question carries the WHOLE workout's card, and nothing follows it (phase 1d; one sheet since
  Nate, 2026-12-06; the whole workout always since 2026-12-25).** Read live while it asks, from what
  the device holds:
  - **The card** is the brand card: exercises, sets, time and headline. When the workout began with
    the routine (`routineRun.freshWorkout`: no live session when Start was tapped, recorded by
    `startRoutine`'s callers) the time is the RUN's; otherwise,
    or when a run doesn't say, the workout's.
  - Until 2026-12-25 a workout that began before the routine got a thin card here ("5/5 steps") and
    then the workout's own card on "Workout done" after the choice: two ending sheets in a row, the
    second with "much more meaningful information" (Nate). Don't bring the steps card back; the
    status line has the steps.
  - **The status line** adds "Nth time" ("2 of 3 done · 6th time") for a run with a set in it.
  - **Records** come from `workoutHeadline.js#workoutRecords`, the headline's own rule: every
    exercise whose badges show a record in this workout -- top weight and session volume included,
    and a first workout's later set that beat its first -- never a first-ever set alone. With any
    listed, the card leaves its headline out (they would name the same best).
  - **"End routine only"** closes the sheet; the workout carries on, and its card comes at End
    workout. **"& workout"** closes it too, and SessionBar toasts "Workout saved to History."
  - The one thing that can follow is the household question ("who else trains with you?"), on
    "Workout done", as after a plain End.
- **With no workout to end, only the routine can end.** No live session (a routine started,
  nothing logged) or a past session being edited → `canEndWorkout` false: no "keeps
  going" line, and the buttons are "End routine" (primary) and "Back to routine". Unlike the
  workout's own question, SessionBar does NOT auto-close the routine form when the session
  disappears; it just stops offering the workout.
- **"skipped" on Finish counts every step not done** (nothing is left ahead, so the step on screen
  was passed over too); on an early End it is the pills' own skipped count.

None of this is a connectivity branch — routine position is pure client state — so it does not
belong on `resilience.md`'s register.

**The exercise screen's two links sit ABOVE the routine card, and are `LogTab`'s, not
`ExerciseDetail`'s.** "← Log" and "Progress & history →" are how you leave the screen, so
they lead it, and the routine card is part of what they leave. Rendered inside `ExerciseDetail` they
could only ever sit below the card. `ExerciseDetail` still takes `onBack`, for the one place it
navigates by itself: after deleting the exercise.

## Creating an exercise selects it SYNCHRONOUSLY -- never behind an awaited refetch

`handleExerciseCreated` receives an **optimistic temp row** (`AddEditExerciseModal` always takes the
durable outbox path for the Log tab, even while genuinely online). `insertOptimisticExercise` has
already written that row into `queryKeys.exercises()` **and** `queryKeys.personExercises()`, so it
is selectable and searchable the moment the modal closes.

- **Do not refetch either key here.** Awaiting an invalidation of the two keys holding the row
  evicts it milliseconds before `openExercise` names it -- `selectedExercise` resolves to `null`
  and `LogTab` falls back to the picker. `CREATE_EXERCISE`'s own `onSettled` already invalidates
  both, at the only moment a refetch can return the real row.
- **It reproduced ONLY while online**, because `invalidateQueries` on a paused query resolves
  immediately without fetching and a lie-fi refetch keeps its `data`. Every spec that created an
  exercise ran in a mode where it works, so it shipped and survived ten PRs. `assert` in
  `parity-exercise-create.spec.ts` now covers all four modes, and `LogTab.test.jsx` drives the
  create with never-settling refetch mocks -- restoring the await fails both.
- **The temp->real remapper needs a catch-up, not just its MutationCache subscription.** The
  subscription only sees mappings recorded from the moment it subscribes, so the effect also
  resolves the open exercise's id through `resolveExerciseId` *before* subscribing (and moves the
  route with `switchExercise`) -- a create that
  synced while `LogTab` was unmounted (another tab, during boot) otherwise strands a temp id
  forever. Don't move that resolution into the `selectedExercise` lookup: the id map is a mutable
  module singleton that triggers no re-render.

- **Because the screen is now reached before the create has synced, the temp->real swap happens
  under someone's thumb.** `CREATE_EXERCISE`'s `onSettled` therefore seeds the server's row into
  both exercise keys before invalidating; without that, `selectedExercise` is `null` for a full
  round trip and this screen unmounts mid-interaction. Don't reduce it back to an invalidation.

Mechanism and the general form of the rule: `.claude/rules/offline-internals.md`. Post-mortem:
`docs/incidents/2026-08-19-exercise-create-navigation-lost-online.md`.

## The strip under the name: "About this exercise" + the exercise's actions (2026-11-06; Duet loop 4)

The exercise's picture, its name and the favorite star share the first line
(`.exercise-detail-head`; the star moved up there in Duet loop 4). Directly under it,
`ExerciseAboutStrip` holds two fixed rows: the About LINE (the Vitruvian Man glyph, the main
muscles' names or "About this exercise", a chevron), which opens `ExerciseAboutSheet` (muscles on a
body, front and back), and the labeled 40px actions **How-to / Note / Customize** (`.exercise-action`,
44px tap area). They were a row of five icons until Duet loop 4. **Each keeps its old accessible name
as its `aria-label`, verbatim** ("Show how-to video", "Edit/Add a note for this workout", "Customize
this exercise"), and shows a short word.

- **Fixed height, and nothing in it waits on data.** It renders synchronously from the props, and
  an exercise with no muscles gets the same box. The steppers sit below it.
- **The picture beside the name (2026-12-16) is the CATALOG row's** (`imageKey`, which `LogTab`
  looks up by id and passes in, like the muscles: the picker row carries none); no key draws
  `ExerciseThumb`'s dumbbell. A tap on it opens the About sheet, but it is a **pointer shortcut
  only**: `aria-hidden` and `tabIndex={-1}`, so the strip's "About this exercise" stays the one
  named way there (a second named one would collide in Playwright's substring match). The head is
  the picture's height: the name is `--text-xl` on a phone and `--text-2xl` from a 520px head
  (`@container`), so every library name fits beside it in two lines at 375px. The About sheet and
  every preview open with the same picture beside the muscle names (`.exercise-about-head`; the
  lists stack in one column below a 320px head, where two columns overflowed). In the About sheet that
  picture is a button, a pencil on its corner (Nate chose it over the word "Change" under it), for
  whoever may change it (`mayDescribeExercise`); everyone else, and every built-in exercise, gets the
  plain picture. Previews never do: they are for looking.
  `parity-log-exercise-pictures.spec.ts` covers chips, head and sheet in all four modes.
- **No How-to button without a video** (Duet loop 4, approved by Nate; it was a struck-through
  "No how-to video" icon from 2026-11-08). How-to comes first in the row, so Note and Customize
  move left on an exercise without one; the row's height never changes. With a video
  (`exercise.video` on the catalog row, library only, read through `utils/exerciseVideo.js` like the
  muscles) it opens `ExerciseVideoSheet`: the video ALONE. **One icon, one sheet** (decided 2026-11-08): the
  body opens only the muscles, play only the video. It used to be one sheet, scrolled to the video
  when opened from play -- and on iOS Safari that `scrollIntoView` also scrolled the page behind
  the fixed overlay, leaving the header and its X above the screen with no way back. **Never
  scroll from inside a sheet.** (Modal's cap is also `min(80dvh, 100%)` now, via `.modal-panel`, not a bare
  `80vh`; the `100%` is the scrim, which follows the keyboard -- `frontend-core.md`.) The previews below keep both, since they have one entry. Not wrapped in `ReadOnlyWrap`: watching is
  not a write. It was "Watch how it's done" until real videos arrived: that contains "Done", and 20
  e2e tests clicking the past-workout frame's Done hit two buttons.
- **The video loads nothing until "Play the video" is tapped** -- no poster, no YouTube request --
  and plays this app's own `/embed/youtube.html` (muted, from `start`). Closing the sheet unmounts
  the frame, which is what stops it. Offline the button becomes a sentence; that is the one
  connectivity branch here, and it is on `resilience.md`'s register. In the App Store app the
  embed page comes from the web host (`config.js#getEmbedOrigin`, written by
  `write-native-config.mjs`), because YouTube refuses to play inside `capacitor://localhost`.
- **Muscles come from the CATALOG row**, which `LogTab` looks up by id and passes in as `muscles`
  (`selectedExercise` is usually the person's picker row, which carries none). Absent fields are
  empty lists (`utils/muscles.js#exerciseMuscles`), never an error.
- **Not a connectivity branch.** Muscles are in the cached catalog and the body art is a build
  asset (precached on the web: `webp` is in `vite.config.js`'s `globPatterns`).
  `parity-exercise-about.spec.ts` covers all four modes; verified red by hiding muscles offline.
- **Labels:** the About button's name starts "About this exercise" and contains no other label on
  the screen; the existing three keep theirs verbatim (tests select by them). The body switch is
  "Show a male body" / "Show a female body", because "Male" is a substring of "Female".
- **The body choice is `PERSON_DEFAULTS.bodyFigure`**, per person, on this device. Null draws the
  male body with no question first (Nate, 2026-11-08); only a tap on the switch stores a choice.
  Kept per device on purpose: a server column like the rest timer's would make the switch
  online-only, and a read-only viewer could no longer flip it.
- **Every body drawing sits behind the muscle highlighter setting** (`AccountDto.muscleMapEnabled`,
  V102, account-wide, owner-set, **off by default** -- decided with Nate 2026-11-08). Read it through
  `hooks/useMuscleMap.js` and pass it down; never read `account` for it at a call site. Off, the
  sheet shows `MuscleMapOffNote` (linking to Settings) where the diagram and the
  body switch would be. (The strip draws no body since #508 -- its About icon is a glyph -- so it
  needs no gating.) The muscle NAMES stay. The components default to OFF, so a caller that
  forgets the prop draws no body. Not a connectivity branch: it comes from the auth snapshot.
- **An undescribed own exercise offers "Add muscles worked"** in the sheet, which opens Customize
  (the one place muscles are edited). Not for library exercises, and not for a temp row: Customize
  is disabled until its create syncs. Customize hands the server's row back through
  `onMusclesSaved`, which patches the cached catalog in place — never builds it.

### Load the bar: the plates, in How-to

Nate, 2026-12-26: "I feel like it could add noise putting additional numbers on the log screen", then "It should be under
the 'how-to' and look more premium". So nothing on Log changes; How-to draws one side of the bar under the video, which
is one line until it plays so both fit a phone. The look took eight rounds: plates of one height from 55 to 10 lb that
get thinner, as bumpers do, only 5 and 2.5 small, soft charcoal with one peach stripe (Nate, 2026-12-27). The number is on
the plate and nowhere else, and there is no clip, because it "looks like a small weight".

- **`utils/plates.js` holds every rule**, all on the device: which exercises have a bar, what it weighs, which plates.
  Heaviest first, the way people load, so 60 a side is 45 + 10 + 5. When the plates can't make the weight it shows
  the closest they can, the lighter of two as near.
- **Two things are remembered.** The household's plates (`accounts.plate_pairs`, `PlatePairs.java`), one list, the owner's to
  change; none is a full gym set without 55s. And each person's bar on an exercise (`person_exercise`, V199), where null
  follows the exercise, so a better default later reaches everybody who never chose. A row with either counts as
  personalized, for the reason a note does (`PersonExerciseService#listForPerson`).
- **A bar entered in the other unit is the bar it stands for** (45 lb is 20 kg), not its exact conversion, which no plates
  could bring to a round number.
- **Change plates** (1.25 to 0.25 lb, 1 to 0.25 kg; Nate, 2026-12-27: "What about small change weights, and different
  weighted bars?") belong to the household like the rest, but sit closed under the list and start at none, because
  few people own any and a gym's set doesn't include them. So a stored list with nothing but change plates still means a
  full gym set. A bar can be any weight, and − and + move it by 1 lb (0.5 kg).
- **Machines are off until somebody turns them on**, and weigh nothing until they say what the empty one weighs.
  A landmine and a T-bar load at one end, so "each side" would be wrong and they have no switch.

Pinned by `plates.test.js`, `PlatesTest`, and `parity-plates.spec.ts` in every mode.

### The same sheet away from the Log screen: "Preview exercise"

`components/exercise/ExercisePreview.jsx` shows an exercise's muscles and video **before** it is
chosen: a "Preview exercise" button on each search result (the Log search, the routine builder's add screen and its steps), and
"About this exercise" in History's and PRs' per-exercise menu. One lookup for all of them (the
catalog row by id), so it shows exactly what the strip would.

- **The button's name never contains the exercise's name.** Specs click a result by
  `getByRole('button', { name: 'Barbell Bench Press' })` and Playwright matches by substring; the
  row is named to a screen reader through `aria-describedby` instead.
- **One dialog at a time.** History and PRs close their menu as the sheet opens; the routine
  editor draws the preview INSIDE its own dialog (`ExerciseAboutContent`), with a back link,
  because a sheet over a dialog is two scrims and two focus traps. The editor's draft is its own
  state, so it is all there on the way back.
- **Read-only.** No "Add muscles worked" in a preview; muscles are edited in Customize.
- Not a connectivity branch: `parity-exercise-preview.spec.ts` covers the picker in all four
  modes (verified red by hiding muscles offline).

## The landscape layout needs a WIDTH gate, not just `orientation` (2026-11-27)

`index.css`'s two-column Log layout is `(orientation: landscape) and (min-width: 640px) and
(max-height: 900px)`. **Don't drop the `min-width`.** Brave on iPhone and Chrome on Android shrink
the page above the keyboard, so a portrait phone typing a weight is ~390x300, which CSS calls
"landscape". Without the width gate the form's grid column computed to 0px (on prod from July to
2026-11-27). The same goes for any new height-based query. `log-keyboard-shrink.spec.ts`
(`@critical`) pins it. `docs/incidents/2026-11-27-brave-keyboard-collapses-log-form.md`.

**A phone on its side splits the screen differently** (2026-12-26; `frontend-reference.md`, "A phone on its
side"): what the exercise is (`.exercise-detail-about`) on the left, the entry card and then this workout's sets
on the right, so Log set is on screen without scrolling. The routine's row of pictures goes under both. Every
other landscape window keeps the card under the exercise and the sets in a narrow column of their own.

### The empty sets column (Duet loop 4, option A)

On the two-column layout only, an exercise with no sets this session shows a quiet placeholder in
the sets column ("This workout", "Nothing logged yet", "{Name}'s sets show up here as you log
them."; "Your sets" in a one-person household) instead of an empty column. It is
`.log-sets-empty`, `display: none` outside that media query, so a phone in portrait draws nothing
new. Not while `sessionSetsQuery.isLoading`, so a slow first read never reads as "nothing". The real
list is `.log-sets-list`; the placeholder repeats its "This workout" heading, so tests that mean "the
list is showing" must look for `.log-sets-list`, never the heading text. Not a connectivity branch:
`displaySets` already folds in queued sets, so the swap to the list is the same in every mode.

## "Working out now": handing the phone over (2026-12-29)

A family that shares a phone usually shares the bench too. Maya logs a set, hands the phone to Chris, and Chris
had to find the same exercise in the search. The card at the top of Chris's Log page lists what the others have
open; "Join in" opens Chris's own screen for it. Nate chose the heading (more than one person can be on it) and
the button ("Join in"), 2026-12-29.

- **Where it comes from.** `AppStateContext` already keeps each person's place (`lastLogPath`);
  `openExercisesByPerson` is a narrow projection of it with `leftScreenAt`, stamped when somebody else is put on
  screen. Whether their workout is still going is `useLivePeople`: the green dots' own cache entries and rule.
  Nothing is asked of the server for it, so it is the same in every connectivity mode
  (`parity-working-out-now.spec.ts`).
- **One row per exercise**, newest first, with everybody on it named. Two rows, then "Show all N".
- **It never appears on a screen being logged on.** Not with an exercise open, a routine under way or a past
  workout open. Maya moving to the squat while Chris is on the bench changes nothing for Chris; "← Log" then says
  where Maya went. An exercise the person has already done in this workout is left out.
- **Somebody drops off** when their workout ends, when they go back to "← Log", or an hour after they were last on
  screen: an exercise left open is then a phone put down, not a set under way.
- **Left out:** other phones (the live workout says a set was logged, not which exercise is open), timed routines
  (one clock for everybody, joined from `JoinRow`), a login that can't log for this person, and accounts where
  people can't see each other.
- **The key.** `ReadyMadeShelf` sits beside it with the bare person id as its key. With the same key on both, React
  kept the last person's card on the page after a switch, inviting Maya to join Maya. Found by the browser test.

## Editable temp rows

`editableTempIds` is what gives a paused/retrying/errored row its Edit and Delete controls
immediately instead of an indefinite "Saving…" spinner. "Saving…" is only for a write's first
in-flight attempt.

**The set's number is live during "Saving…" too** (Nate, 2026-12-28). It wasn't, and with lower's server
waking up a tap on it did nothing for the 15 seconds until the first attempt gave up. The mark is an
`EDIT_SET` queued behind the create, so it needs nothing from the save it is waiting on. Pinned by
`ExerciseDetail.warmup.test.jsx` and `warmup-while-saving.spec.ts`.

## Editing a past workout

While `editingSession` is set (History's "Log a past workout" or a workout's Edit), the Log screens are a page of
their own: a dark bar with "Editing Thu, Dec 24", "Nate's past workout" and **Done** (`PastWorkoutHeader.jsx`), then
when it was and **Delete workout**. Everything below is the ordinary Log screen, writing to that day. The date is said even
for today ("Editing today" read as today's own workout), with the time then, and the card says so when this person's own
workout is still going. A small phone fits the short weekday beside Done, which is why it isn't "Thursday".

It was a card on the ordinary Log page until 2026-12-30. Nate asked for it to be "much more obvious when we are editing a
past log vs entering a new one", and picked the dark header on its own page out of three ideas. What made it look like
logging was the names, the tabs and an orange "Log set for Nate"; and a tap on a name or a tab closed the editing without
a word. `AppShell` hides both with the class every full page uses, and the button is "Add set to Thu, Dec 24".

It used to be a dark outline down both sides of the whole screen, with "Adding/editing past session"
and three raw date and time fields. Duet's design review (2026-12-25, H1) called it the least finished
screen in the app: it looked like an error state.

- **The wrapper `<section>` and its body `<div>` are always rendered; only their classes toggle.**
  Rendering them conditionally would change the tree position of `ExercisePicker`/`ExerciseDetail`
  and remount them on entering or leaving the mode, dropping their local state.
- **With an exercise open only the bar stays** (`slim`), so the orange button is on a 395x689 screen without
  scrolling. The time and Delete are a tap away, behind "← Workout".
- **Every way out closes the editor** (Duet, L7, then the retest). Left open, coming back to Log later
  put today's sets into the old workout. `AppShell` closes it on arriving anywhere that isn't a Log
  screen (`searchRoute.js#keepsPastWorkoutOpen`; an exercise's own history, which comes back to it,
  counts as one) and on a reload, where an exercise of that day goes to the Log page rather than staying
  up to take today's sets. The reducer closes it on a person switch and when a routine starts, whatever
  starts it. Because a reload closes it, `tryForceUpdate` waits until it is closed.
- **No routine mixes with it.** One started here logged its first set to today while the header still
  named the old day. The picker offers none, and `LogTab` treats a routine already running as absent
  until Done: its card, targets and step checks are today's.
- **Date, start and end are the "Date and time" sheet, `PastSessionTimes.jsx`**: rows for Day, Start and
  End (`WorkoutWhen.jsx`, which "Log a past workout" asks with too) and one Save that stays in view. Day
  opens History's own calendar in place (dots on workout days, nothing after today, only the weeks the
  month has) and a day picked closes it. The calendar used to be always open, and on a phone it pushed
  the times and Save off the sheet. A gated write
  (`useGatedMutation`, like logging a past workout), so Save is off with the reason while offline. The
  day and Start move the whole workout (`editSession`'s shift) and End follows on screen until
  someone sets it; End changes only the end (`utils/sessionTimes.js#endIsoFor`: an earlier time is
  the next day up to 12 hours, else that day, which the server refuses as an end before the start;
  empty is the start). A time that can't be is said in the sheet, as is the server's own refusal: a
  toast would be behind it. A field the browser holds half-typed (`validity.badInput`, value '') is
  asked for, since for End it would otherwise clear the length. A new start and a new end go in one
  PATCH; the server then checks only the new end, not the old one moved with the start. No End while
  the workout is in progress; its moved start is patched into `liveSession` so the session bar shows
  it (which names the day when it isn't today).
- **Delete workout** (`DELETE /api/sessions/{id}`) is a gated write behind a confirm. Sets still in
  the outbox for this person stop it ("Some changes are still saving"): they would arrive after the
  workout was gone and be refused for good. A 404 is already-deleted, so it counts as done. A workout
  still going answers 409 and the button isn't shown: end it first. Afterwards the PR celebration
  latch is cleared for its exercises and every number built from its sets is read again
  (`invalidateAfterImport`).
- **A workout can't start in the future**, from "Log a past workout" or the sheet, checked on both
  sides (`createPastSession`, `editSession`). One dated next week sat at the top of History as the
  latest and became everybody's "Last time".
- **The answer lands on the person it was asked for, and only while they still edit that workout**
  (`UPDATE_EDITING_SESSION` takes a `personId` and checks the id). It used to write the ACTIVE
  person unconditionally, so a slow answer after Done reopened the frame, and after a person switch
  put one person's workout in the other's frame. `AppStateContext.test.js` pins both.
- Not a connectivity branch — it keys off client state only, so it is not on `resilience.md`'s
  register.
