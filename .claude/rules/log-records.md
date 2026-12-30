---
paths:
  - "frontend/src/components/log/ExerciseDetail*"
  - "frontend/src/components/log/SessionSummary*"
  - "frontend/src/components/shared/PRCelebration*"
  - "frontend/src/components/shared/NewPrCard*"
  - "frontend/src/components/shared/PrClimbChart*"
  - "frontend/src/utils/prCard*"
  - "frontend/src/utils/prDetection*"
  - "frontend/src/utils/historyPrFlags*"
  - "frontend/src/utils/sessionVolume*"
  - "frontend/src/utils/exerciseSummaryFromHistory*"
---

# Records on the Log screen

Full story, tests and rejected designs: `docs/architecture/log-screen.md`, from "TWO 'is this a PR'
predicates" on. What "volume" means and the shared fixture: `trends.md`.

## Two "is this a PR" predicates, on purpose

| Predicate | Where | Question |
|---|---|---|
| `beatsPrior`: `>`, or an equal est. 1RM at a heavier load, vs prior best | `prDetection.js#setPrTypes` | "did this set beat my best": **the celebration** |
| the same `beatsPrior` vs running best (trend dots: strict `>`) | `historyPrFlags.js`, `StatsService#getExerciseTrend` | "was it a PR *when recorded*": **every record badge**, trend dots |

- **Don't bring back the third** (`isPrSet`, a tie with the all-time best): it made Log and History
  disagree and knew only est. 1RM.
- They share maths through `prDetection.js#SET_MEASURE_VALUE` (imported, never copied) but stay two
  functions: the celebration must not depend on a cache that freezes offline.

- **Reps at bodyweight and pounds are never compared**: a bodyweight set is held to `bodyweightReps`, any other
  to the best set with weight on it (`trends.md`).
- **A SET with a distance is judged on Longest distance and Best pace alone**, never also time or volume
  (`prDetection.js#isRecordMark`). One without still ranks on time. The first distance is quiet.

## One fold feeds every badge: `buildHistoryPrFlags(history, { liveSession, exerciseId })`

- The `exerciseId` filter keeps the walk over `history` off the Log screen's hot path.
- `liveSession` badges the workout in progress, queued sets included. Not a connectivity branch.
- Offline its id is `null`: look flags up with `liveSessionPrFlagKey(...)`, never a hand-built key.
- Once synced it is matched by id and *replaced*; folding twice drops every mark it earned.
- ⚠️ `history` is clamped to the Free-tier window and `exerciseSummary` is not, so a badge can appear
  without a celebration. Don't "fix" it by clamping detection (`FreeTierHistoryWindowTest`).

## The celebration is decided at DISPATCH, client-side (`handleLogSet`)

It reads `effectiveBest` / `effectiveHeaviestLb` before the new set joins `displaySets`, which is why
it works in all four connectivity modes.

- **Don't consume `LogSetResultDto.isPR`**, even as a fallback: it never arrives offline and would
  disagree on a queued write.
- **The block stays in `try/catch`**: it runs before the write is dispatched, so a throw loses the set.
- **An exercise's first workout is quiet, and that needs the server to have confirmed it** (Nate, 2026-12-27):
  `summaryConfirmsNoneEarlier` (settled this visit, nothing before this workout). Never relax it to "nothing
  found here": a real PR must never go unsaid. Unconfirmed gets the full "New PR!". A person's very first set
  gets the one card ("Your first set in Huddle!"); a set that would have been a record says "Best so far today"
  above Log set (`utils/bestToday.js`). Badges and the ending card don't change.
- **Priors come from `exerciseSummary`, merged with `history` by max** (`mergeBestWithHistory`,
  `mergePriorWithHistory`), never replaced by it: a max can withhold a false record, never invent
  one, and the summary still wins past the Free window. It feeds `effectiveBest`, so the Best card,
  the hint and the celebration agree. Volume is merged in ONE kind via `priorSessionVolume`.
- **"Last time" is merged by RECENCY** (`mergeLastSessionWithHistory`; a tie keeps the summary's
  copy). It must return one of its two inputs, never a new object, or the prefill effect loops. The
  effect's `userOwnsDraft` early return keeps a late history off a typed value.
- **Read History here through `useHistoryWithSavedSets`**, not `useHistory`: it folds in sets the server
  confirmed that a failed or paused refresh hasn't brought yet, and sets still queued from a workout
  already ENDED, or "Last time" is a workout behind. Never a queued set of the workout in progress.
- **What the card adds ("Beat your best by", "Your climb") is decoration** (`prCard.js#withGains`): it says
  nothing when it can't be sure, and never throws, so the "New PR!" always shows. The climb is drawn from
  History, folded with today's sets, so it works offline and covers 90 days on Free.
- Accepted cost: after the best is deleted or lowered, `history` can stay high until it refetches, so
  a real record between the two goes uncelebrated.

## The "Last time" card's second page (best-volume workout)

- **Display only**: `prefill` reads `lastSession` whichever page is up.
- **In a self-paced routine with a target, Target is the first page**, and the card opens on it at each step.
- Offered only when the two sessions differ; `bestVolumeSession` is null until two earlier sessions
  exist. `mergeBestVolumeSessionWithHistory` always returns one of its inputs.
- **State follows the scroll** (`handleLastCardScroll`); `pagerScrollTarget` makes it ignore the
  button's own smooth scroll, and a no-deps `useLayoutEffect` re-aligns the strip.
- The off-page one is `aria-hidden` + `inert` but in the DOM, so Playwright calls it visible: assert
  inside the strip's box (`shownOnCard`), not a bare `getByText`.
- **One white card** (`.summary-card-frame`): sets left, record right, the last workout's note along the bottom.
  Its columns go by the card's own width (container queries). Three rows of sets, then "+5 more"
  (`CappedSetPills`); two lines of note, then More (`LastWorkoutNote`). On another page the note is hidden
  but keeps its space, so turning never moves the steppers.
- The best page collapses runs; the Last-time page stays per set. The view is stamped with
  `exercise.id`. Keep `overscroll-behavior-x: contain` (else a swipe becomes browser Back).
- Unfilled dots + accent chevron + swipe is the settled design; a segmented control was rejected.

## Session volume is a CROSSING, not a flag

`sessionVolume.js#crossesSessionVolume` asks whether the total passed the record *with this set*.
Don't key "already celebrated" on a session id: it is `null` for the whole offline stretch.

- `bestSessionVolume` **excludes the current session** (by id, offline by `startedAt`), or the record
  chases itself. `heaviestWeightLb` deliberately does not.
- The celebration merges kinds (`mergeVolumeKinds`), since today's sets may not have synced.
- `volumePrCelebrated` is only a backstop for `displaySets` churn. Read it through `latchedVolume`;
  a bare number is an old latch, in pounds.
