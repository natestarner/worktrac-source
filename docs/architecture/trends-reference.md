# Trends and stats invariants: full reference

The complete reasoning behind these rules: what was tried, what broke, who decided and which test pins
it. The short rules that load while editing are in `.claude/rules/`: `trends.md`. Change a rule there
first, then record the story here.


Full narrative: `docs/architecture/trends.md`.

## Every record measure has ONE definition per side, pinned across both languages

| Measure | Client | Server | Shared cases (run by both suites) |
|---|---|---|---|
| est. 1RM, and the number a set ranks by | `formulas.js#epley` / `#comparableValue` | `EpleyCalculator` / `SetMeasures#comparableValue` | `shared/record-rules/set-measures-cases.json` |
| top weight, and pounds generally | `formulas.js#weightLb` / `#toLb` | `SetMeasures#weightLb` / `UnitConverter` | same file |
| session volume | `sessionVolume.js` | `SessionVolume` | `shared/record-rules/session-volume-cases.json` |
| does a set rank at all (phase 5) | `formulas.js#ranksOnValue` / `#ranksOnWeight` | `SetMeasures#ranksOnValue` / `#ranksOnWeight` | `set-measures-cases.json` |
| active time (Trends' Time, the grid's minutes) | `formulas.js#activeSeconds` | `SetMeasures#activeSeconds` | same file |

- **A timed routine's set can rank for less (phase 5, V145).** A **weight not recorded** ranks for
  nothing and adds no volume: its stored 0 means "unknown", never bodyweight. **Reps not recorded** (V148) work the
  same way. A **Countdown's** hold (`clockTimed`) ranks like any other hold: Nate decided that on
  Dec 8, because the review lets the time be lowered. (This section said the opposite until
  2026-12-22; `formulas.js#ranksOnValue` and `SetMeasures#ranksOnValue` are what the app does.) Both are still sets and workouts (Sets, the grid, times done). Every record reader asks
  `ranksOnValue` / `ranksOnWeight` first: `statsFromHistory.js`, `historyPrFlags.js`,
  `prDetection.js`, `exerciseSummaryFromHistory.js`, `sessionVolume.js` and `StatsService`. A new
  record reader that skips them crowns an unknown weight. Counts of sets do NOT skip
  them: the muscle map reads a digest point's `allSets`, not its ranked `items`.
- **Active time is a hold's seconds or a rep step's `elapsedSeconds`**, never rest and never how
  long a workout was open.

- **Nothing else re-derives these.** No inline `toLb(set.weight)`, no local copy of the weight-0 /
  hold branches (`prMeasures.js#est1rmEntry` had one), no `weight × reps` outside `SessionVolume` /
  `sessionVolume.js`. A second copy is how the two sides drift without any test noticing.
- **Both sides compute EXACTLY, and the cases compare with no tolerance.** Weights are taken in
  hundredths (the column is `DECIMAL(6,2)`): Epley is `weight × (30 + reps) / 30` in one division,
  half-up to 0.1; pounds are `hundredths × 220462 / 1e7`. The browser does it on integers, the
  server on `BigDecimal`, so the browser's double is always the nearest double to the server's
  exact decimal. This matters because the old float/10-decimal versions disagreed on every x.x5
  estimate (187.5 × 7: 231.3 in the celebration, 231.2 on the board), and a float `kg × 2.20462`
  lands a hair above exact for some weights (32.52 kg) — which, against a server threshold, is a
  fake top-weight record for re-logging your own best.
- **`ExerciseSummaryDto` sends its thresholds unrounded** (`heaviestWeightLb`, `bestSessionVolume`)
  for the same reason: the offline fallback derives them unrounded, and the two must agree.

### Session volume, specifically

`frontend/src/utils/sessionVolume.js` and `stats/SessionVolume.java` are the only places the
session-volume record's measure is defined. `shared/record-rules/session-volume-cases.json` is run
by **both** suites (`sessionVolume.test.js`, `SessionVolumeTest.java`) — change the rule on one
side and a build fails until the other agrees. CI's path filter lists `shared/**` under both
backend and frontend for that reason; don't drop either entry.

- **The unit is per exercise, decided over its whole set list:** total seconds for a duration
  exercise, total reps when every set is at weight 0, otherwise weight × reps in pounds. Never per
  session (a 40-rep day would rank against a 3000 lb day) and never per set (reps added to
  pounds). One loaded set flips the exercise to pounds and re-reads earlier unloaded sessions as
  0 lb — accepted, the same "recomputed from current data" rule History's badges already follow.
- **Every DTO carrying a volume carries its `volumeKind`** (`ExerciseSummaryDto`, `PrRowDto`,
  `ExerciseRecordsDto`, `ExerciseTrendPointDto`), so a client never guesses the unit of a number
  it didn't compute. A payload cached before kinds existed reads as pounds (`dtoVolumeKind`),
  which is exactly what it was.
- **The first workout of an exercise never takes the volume record** — a null prior is a baseline
  (`takesSessionVolumeRecord`), for the celebration and for History/Log badges alike. Set-level
  records still mark a first set. So `bestSessionVolume` must stay **null, never 0**, when there
  is no earlier session.
- **The PRs board ranks "Most volume" within a kind** (pounds, then reps, then time) — 60 reps is
  not less than 4000 lb, it is a different axis (`prSort.js`).
- **Weekly/monthly volume on Trends is NOT this measure.** It sums across exercises, so it stays
  weight × reps (`SessionVolume#loadVolumeLb`). So do best-set volume and lifetime volume.
- `ExerciseSummaryDto.bestSessionVolumeLb` is the pre-kinds field, kept only so a stale cached
  bundle mid-deploy doesn't read `undefined` as "no prior" and celebrate every first set.

### A lift of 0 reps ranks for nothing

It is how people record a missed attempt. 1,000 lb x 0 took "New PR!" for top weight and est. 1RM
(Epley returns the weight itself at 0 reps; Duet, 2026-12-25). `ranksOnValue` and `ranksOnWeight` say no
on both sides, so it is in no record, badge, hint, trend point or volume, and old ones dropped out with
no migration. It stays in History as x 0 and in the week's set count. A hold also stores 0 reps, so the
test is "has a time, or some reps", never the reps alone.

## Weight 0 is a bodyweight lift, and it breaks every weight-based metric

`SetMeasures#comparableLb` returns the **rep count** instead of an Epley estimate when
`weight == 0`, because Epley collapses to 0 and every bodyweight set would tie forever.
`frontend/src/utils/formulas.js` mirrors this. Two consequences any new metric must respect:

- **An "est. 1RM" for a bodyweight lift is a rep count wearing a costume.** Don't label it as a
  weight, and don't make it the only available view — that's why `EXERCISE_METRICS` exists.
- **Whole weight-based readouts must disappear, not render zeros.** `ExerciseRecordsDto`'s
  `bodyweightOnly` (every set at weight 0) switches the records table to a rep-focused view;
  a column of `0 lb` is worse than no column. `bestEst1rm` is `null` for the same reason, and
  `sortPrRows` groups bodyweight rows last under the est.-1RM sort rather than letting them all
  tie at 0. The exercise chart's metric switcher applies the same rule one level up:
  est. 1RM is labelled "Most reps" there, in the pill, the title and the chart's bubble (`LABELS_BY_KIND`):
  the number is a rep count, and "Est. 1RM 9 lb" named a weight nobody lifted (Duet, 2026-12-25).
  `exerciseMetrics.js#metricOptions(kind)` offers a bodyweight exercise "Most reps" and "Total reps"
  only. `kind` is `exerciseProgress.js#kindOf`: judged on the workouts in the range, so one weighted
  pull-up last year doesn't leave three months of bodyweight ones with no line. On a loaded exercise, a
  workout with nothing on the bar is left off the weight views for the same reason (`exerciseChart.js`).
  `TrendsExercisePage` shows the first view when the person's stored preference isn't offered here; it
  never overwrites that preference, so the next lift restores it.

### The PRs board makes the same call PER ROW, not per board

`EXERCISE_METRICS` is now the vocabulary for **three** consumers: the chart's metric switcher, the
PRs board's record picker (`components/prs/prMeasures.js`) and PR detection itself
(`utils/prDetection.js` + `utils/historyPrFlags.js`, via the `pr` block). They read the same specs
so "Volume" cannot mean a session total on one and a single set on the other, and a new measure
ships with `recordMeaning` + `sortLabel` + `pr` alongside `dotMeaning` — on the spec, never in a
parallel table.

The `pr` block is `{ scope, celebrates, badgeLabel }`. `scope: 'set'` badges an individual
set pill; `scope: 'session'` badges the exercise **entry header** instead, because no single set is
the answer to a session total. Both apply on History *and* on the Log tab's "This workout"
list, which is the same entry shape.

**There is deliberately no `tone` any more** (removed 2026-09-20). Every record renders in the one
`--color-record-*` trio and the GLYPH carries the type. The three per-type trios failed twice at
once: they were 1.05:1–1.43:1 apart from each other (indistinguishable), and each one sat on top of
an **alert** fill — `--color-pr-est1rm-bg` was CIEDE2000 **2.21** from `--color-danger-bg`, below
the just-noticeable-difference threshold, so a personal record was drawn in the error colour. The
derivation and the measured margins are in `index.css`'s `--color-record-*` block. Don't
reintroduce a per-type tint: if two record types need telling apart, that is a glyph or a label
problem. **A hold's record is drawn with a clock** (`PrBadge.jsx#recordGlyph` → `longestTime`), not
the trophy, because History's key defines the trophy as an estimated 1RM. It is still the
`est1rm` record (seconds, through `comparableValue`) in every other sense: don't add a fourth
celebrated type for it, and don't add Longest time to the PRs board's Record menu, where a hold's
best effort is already the Est. 1RM row, captioned Longest time. Pass the set to `PrBadge`
wherever it is known, or a hold's record falls back to the trophy. `CELEBRATED_PR_TYPES` is **derived** from
`celebrates`, so a measure cannot be marked celebrated and then be silently missing from detection.
Only `est1rm`, `heaviest` and `sessionVolume` celebrate: `bestSetVolume` is a third scoring of the
same single set the other two already score, and `totalReps` rewards reps irrespective of load.
Both remain full records on the board — not celebrating a measure is not the same as dropping it.

Where they legitimately differ is **filtering**, and it is the one divergence to preserve:

- The chart shows ONE exercise, so `metricOptions` can hide the weight-derived metrics
  outright for a bodyweight lift.
- The board is a MIX of exercises and its picker is board-wide, so applicability is decided per
  row instead: `measureEntry` returns **null**, and the row renders a caption naming why. **Do not
  filter the board's picker** — that would hide "Top weight" from every row because one pull-up
  cannot use it.
- **A null row no longer renders a bare em dash.** `prMeasures.js#measureFallback` shows that
  exercise's est.-1RM record instead — the one measure that always exists, with the weight-0 → reps
  and hold → seconds substitutions already baked in. A pull-up has no top weight and still has a
  record; a dash said "nothing here" about a row that has a number, and "no record" and "no *top
  weight* record" looked identical. It is drawn in `--color-muted`, never the record colour, so it
  cannot read as the selected measure. **This is display only** — `measureEntry` still returns
  null, so the sorting rule below is untouched. An em dash remains for the genuinely empty case.
- A null entry **sorts last**, grouped and name-ordered, and is never coerced to 0. Treating it as
  a number interleaves unrankable rows through the ranking, putting a pull-up above a genuinely
  light lift — the generalization of the bodyweight grouping `sortPrRows` has always done.
- `PrRowDto.bodyweightOnly` / `durationTracked` are what the caption reads. They mirror
  `ExerciseRecordsDto`'s fields of the same name deliberately; don't add a third spelling.

`PrRowDto.best` **is** the est.-1RM measure and is deliberately not repeated inside `measures` —
it is the set `comparableValue` picks, substitutions and all. Two copies of one number drift.

### A session-level measure names the work behind it

`PrMeasureDto.sets` carries the winning session's sets, collapsed into runs (`PrSetDto`, with a
`count`), and `setCount` is the true total. `weightLb`/`reps` stay null — no single set is the
answer — but "One workout" as the whole caption was unreadable: nothing distinguished a genuine
heavy day from ten junk sets of an empty bar, which is exactly how a volume record gets gamed.

- **Capped at `MAX_PR_BREAKDOWN_RUNS` (10), on the server and, identically, in the device's fold**
  (`utils/statsFromHistory.js` — the oracle requires the two to agree). The cap was sized for when
  the board rode on `/prs` and was persisted to IndexedDB; it stays because the board must equal the
  server's. The **client's** second cap of 3 runs was removed (2026-09-20):
  its `+N more` tail was honest about the count but pointed at sets there was no way to see, since
  the row is one button that opens the exercise's page and the tail was not tappable. Showing the
  work *is* the feature, so a caption you cannot finish reading defeats it. The server cap went
  6 → 10 to compensate, which is affordable because runs are collapsed.
- **A session-level caption takes its own full-width line** on the row (`captionOnOwnLine`, keyed
  on `prSpec(measure).scope`), because an uncapped breakdown does not fit the 58%-wide right-hand
  column it shares with a value and a chevron.
- **`+N more` counts SETS, not runs.** A row whose one visible run collapses eight sets would
  otherwise claim far less work than it holds.
- **It folds into `buildPrMeasures`'s existing pass**; `getPrList` has already loaded and grouped
  those rows, so it adds no query.
- **`'One workout'` survives as the fallback** for a row with no breakdown — once a `prs` entry
  restored from an older cache (axis D); the derived board always carries one now. Same
  optional-chaining contract as the rest of `measureEntry`.

## A hold is the same call as bodyweight, one measure over

`ExerciseRecordsDto.durationTracked` flips the records table to a time-focused view for exactly the
reason `bodyweightOnly` flips it to a rep-focused one: a hold carries `reps = 0`, so every weight-
and rep-derived record is `0`, and a column of zeros is worse than no column. `bestEst1rm` and
`mostReps` are **null** whenever `durationTracked` is true; `longestHold` and `heaviestLoadHeld`
carry the signal, and stay two records rather than one fused load-adjusted score.

`WeeklyPointDto.totalHoldSeconds` exists because a hold contributes 0 to both volume and reps —
without it a week of plank and wall-sit work reads as no work at all on every chart but set count.
It is what the weekly **Time** option charts (Active time), and `WorkoutDayDto.activeSeconds` is the
same sum per day.
Both fold into the **existing** `getOverview` / `getExerciseTrend` / `getExerciseRecords` passes;
neither adds a query.

## The board and Trends are derived on the device — and must equal the server's answers

`utils/statsFromHistory.js` folds History into exactly the DTOs `StatsService` returns (PrRowDto[],
TrendsOverviewDto, ExerciseTrendPointDto[], ExerciseRecordsDto), a month at a time.

- **The oracle is the contract.** `StatsFromHistoryCasesTest` (backend) snapshots random real
  Histories beside every answer the server gives, into
  `shared/record-rules/stats-from-history-cases.json`; `statsFromHistory.test.js` must reproduce each
  one field for field — run as one digest, one per calendar month, and random splits. **Change a rule
  in `StatsService` → regenerate (`-Dstats.cases.write=true`) and make the fold agree in the same
  change.** The backend test fails if the file is stale.
- **Exact arithmetic**: pounds as integers ×1e7 (`lbE7`, `setVolumeScaled`), rounded half-up to 0.1
  once (`tenths`, BigInt). Never sum already-divided doubles.
- **Digests hold only what does not depend on the viewer**; zone, today and range are applied when
  they are combined. Memoized per month object (`historyDigests`), so a sync that leaves a month alone
  never refolds it. **Combine oldest first, and replace a candidate only with a strictly better one** —
  that ordering is what makes a full tie go to the earlier workout.
- **The viewer's zone is `useViewerZone()`** — what the endpoints were sent as `zone`, read again when the
  app comes back to the front, so it is right after a flight without a restart. Local dates come from `Intl`, never a fixed offset (the cases include DST edges and 00:01 local).
- **The one accepted Free divergence**: the device holds 90 days, so a trend dot's record flag is
  judged against the window, and a workout on the floor's date but before its instant is not plotted.
  Spelled out in `statsFromHistory.test.js`, not tolerated silently.
- **A second calculation checks both (2026-12-26).** The oracle proves the server and the app agree, not
  that they are right: `StatsService` and the fold are line-for-line twins, so a shared mistake passes.
  `test/plainMaths.js` works every number out again from the rules, with no shared code, and
  `calculations.test.js` holds the server's answers and the app's to it, the app's over made-up histories
  (`test/madeUpHistory.js`: clock changes, New Year, kilos beside pounds, numbers nobody knew) with every badge
  and every "New PR!". The core was right in 3,000 of them. What was wrong was around it:
  - `displayWeight` went through `convertWeight`, which rounds to a half kilo: 41.25 kg read as 41.5 on the PRs
    board and Trends, and an estimate of 116.7 as 116.5. Records reach the screen as pounds to one decimal, which
    still tells every tenth and every quarter kilo apart.
  - The hint under Log set used a strict `>`, so it asked for one more rep on a tie the celebration takes.
  - Best pace's hint divided two doubles: level with your best it could say "0:00 faster".
  - The end-of-workout line compared reps with pounds, called a slower run "up 20%" for its longer time, and
    claimed "your most yet" on Free with workouts out of sight.
- The server endpoints stay, for installed apps from before this; they must keep matching the cases.

## A weighted set outranks any number of reps at bodyweight

Pull-ups are done with weight some days and without on others. `comparableValue` is a rep count on one and pounds
on the other, and until 2026-12-26 the best set was simply the higher number: 35 pull-ups held the PRs board, the
Best card and the celebration's bar over 25 lb × 8 (31.7 estimated). The records table never had the problem,
because `bestEst1rm` skips bodyweight sets. Nate chose "Weighted sets lead" over leaving it and over splitting such
an exercise into two rows.

- **`outranks(set, best)` is the one ranking of whole sets**: a set with weight on it above reps at bodyweight, then
  the higher value, then the heavier load. `formulas.js` and `SetMeasures`, pinned by the shared `outranks` cases and,
  end to end, by the oracle's "pull-ups with and without weight".
- **Most reps at bodyweight is a record of its own.** It is held to the most reps at bodyweight, wherever the
  weighted best stands: celebrated, badged and marked on the chart, and counted down to under the steppers.
- **The first set with weight on takes the record**, as it takes Top weight. **The first bodyweight set after
  weighted ones doesn't**: it is usually a warm-up and there was nothing to beat, like volume's first workout.
- `ExerciseSummaryDto.bodyweightReps` carries that number, over all of History, because on Free the device holds only
  90 days. A summary saved before the field existed is held to its best set instead
  (`effectiveBodyweightReps`): under the old ranking no bodyweight set was above that, so no false record.
- Holds are untouched: seconds alone, weight or not.

## A tie goes to the heavier load, then the earlier workout — on both sides

When two sets tie for a record that names one set, the **heavier load** holds it (or the record's
own second measure: more reps for top weight, a longer hold for heaviest load held). A **full**
tie, such as repeating your best, stays with the **earlier workout**. A session total has no one
load, so it goes straight to the earlier workout. Decided 2026-09-28: 185×9 and 195×7 both
estimate 240.5, and the 195 holds it.

- **Server:** `StatsService#bestSet` (`SetMeasures#outranks`) and every best-set-volume pick (`isBetter(value,
  weightLb, …)`) follow it. Both set loads are **ordered chronologically** (workout start, workout id, then
  each set as logged) so that "first wins" means "earlier workout". Before this they were unordered
  or in creation order, so the index or a past workout logged later decided the tie.
- **Device:** `utils/statsFromHistory.js` applies the same rule, walking History reversed.
- **Pinned by the equivalence oracle** (`shared/record-rules/stats-from-history-cases.json`, generated
  by `StatsFromHistoryCasesTest`, checked by `statsFromHistory.test.js`). Reverting the device's
  tie-break fails the Air Squat row. Change the rule on both sides together, regenerate, and update
  the handbook (`user-facing-help.md` lists the sentence).
- **Detection follows the same rule for est. 1RM (Nate, Dec 20, 2026):** an equal estimate at a
  heavier load IS a new record, celebrated and badged (`prDetection.js#beatsPrior`, shared by
  `historyPrFlags.js`; the rule itself is `formulas.js#isBetterRecord`). 95x10 then 100x8 (both
  126.7) celebrates the 100x8, the order the board already named. An exact repeat, or an equal
  estimate at a LIGHTER load, is still not a record. Top weight stays strict `>`, and so do trend
  dots (`getExerciseTrend`, `exerciseTrend`), which were left alone in loop 1 (see its notes).
  Before Dec 20 detection was strict `>` throughout, and the sentence below described only naming:
- (historical) Detection was unaffected: a tie was not a record (strict `>`). This only decides which set a
  tied record *names*.

## `bestEst1rm` and `heaviestWeight` are different records — keep both

Epley rewards reps, so `185 x 8` (~234 lb) outranks a `225 x 1` single. `heaviestWeight` ranks on
**raw weight**; `bestEst1rm` ranks on the **Epley estimate**, skipping weight-0 sets entirely
rather than routing them through `comparableLb` (a rep count would beat pounds on any lightly
loaded lift). The est.-1RM row must always name the set behind it — a number larger than anything
you actually lifted reads as a bug otherwise.

This replaced the old `repMaxes` table (targets 1/3/5/8/10/12). Note the trap that removal exposed:
the `1+ reps` row was **not** a 1RM at all — `buildRepMaxes(1)` used the same
`isBetter(weight, reps, …)` comparator and identical candidate pool as `heaviestWeight`, so it was
an exact duplicate of it. Don't reintroduce a "1RM" row that ranks on raw weight.

### Best at each rep count came back, on purpose

`exerciseProgress.js#bestAtEachRepCount` is not that table. It answers "what should I load for 8?": the
heaviest set at each rep count this person has really done, dropping any beaten for as many reps or more. Its two
ends always repeat "Heaviest weight" and "Most reps in a set", which is why the old one was dropped. Nate was
told both facts and wanted it (2026-12-26), shown only from **three** counts up, when the middle says something
the records don't. Don't remove it as a repeat.

## Ranges: what follows the toggle and what deliberately doesn't

| Data | Window | Why |
|---|---|---|
| `weeks[]`, exercise trend points | the `weeks` param | what the toggle is for |
| `workoutDays` (heatmap) | fixed trailing `HEATMAP_DAYS` (182) | 4 columns reads as broken, 260 is unusable on a phone |
| `hasAnyHistory` | all time — **pre-clamp** | separates a new person from a lapsed one — see below |
| Muscle map (`muscleSets`) | the `weeks` param, via `trendsRange` | "what have I trained lately" is a range question; it must count exactly the weeks the weekly chart draws |
| `/exercises/{id}/records` | all time, **no `weeks` param** | a record isn't relative to the range; keeping it out of the URL *and* the query key is what stops the toggle refetching it |

**Don't add `weeks` to the records endpoint or `queryKeys.exerciseRecords`.**

### `hasAnyHistory` is read BEFORE the Free-tier window narrows the set list

`getOverview` computes it from the unclamped repository result, not from the `visibleTo(...)` output
every other aggregate on that DTO uses. It was derived post-clamp for a long time, which made it
answer the wrong question for exactly the households it exists to serve: a Free household whose
whole training history predates the 90-day window got *"No workouts logged yet. Trends will show up
here once a few sessions are in the books."* — told they had never trained, by the field added to
stop that. The window clamps **display**; it must never change what the app believes about a person.
Guarded by `FreeTierHistoryWindowTest#aFreeHouseholdWithOnlyOldHistoryIsNotToldItHasNeverTrained`.

### The empty state has THREE cases, not two

The third is "nothing in this range, and there is more behind the Free window". *"Try a wider
range"* is a loop for that household — widening the range is precisely what the window is clipping,
so it cannot reach what it is hiding. `TrendsTab` renders `HistoryWindowNotice` instead; see
`billing.md`. The notice shows on **every** range, not just the wide ones, because the consistency
grid ignores the range toggle and is therefore clipped on all of them — but the range-specific lead
("this range shows…") appears only when the selected range really does reach past the window,
since at 4wk and 12wk the charts for that range are complete and the lead would be false.

### The records say what they cover

"All-time bests" was on screen on Free too, over 90 days of workouts. `ExerciseRecords` and `RepBests` take a
`period` ("last 90 days", from the server's own window) and say it in their headings: "Records · all time" on a
paid plan, "Records · last 90 days" on Free (Nate, 2026-12-26). It goes by the plan, not by whether
anything is hidden, so the heading doesn't change under someone; an unknown plan counts as paid, as everywhere.

### Another exercise is a Back away

The page of an exercise, and of a routine, had two ways on to another: an arrow beside the name that opened a list, and
"Next exercise" at the foot. Both came out (Nate, 2026-12-30: "the dropdown on the name is really confusing", "I don't
think we need a next exercise section"). The name is a heading like any other. The arrow saved no taps: every screen
that opens these pages has a list, so Back and a tap is as short as the arrow and a tap.

That holds only if Back finds the list as it was, so the sheets on Trends ("Your exercises", "Your routines", a muscle)
are open again on the way back, at the same place and with the same search: `useSheetPlace` reads the sheet's scroll,
and `TrendsTab` puts it in its own history entry as `trendsSheet`. It is taken once, so a reload doesn't open it, and it
names its person, so somebody else's Trends never opens with it.

### The period before is compared only where it is fair

`trendsPeriod.js` compares 4 or 12 weeks with the same length of time just before, **up to the same day of
the week**, so a week that began yesterday isn't held against a whole one. `before` is null, and an average is
said instead, when they had not started by then, on All, and wherever the Free window cuts it off. Free has 4 weeks and
90 days and no 12 weeks (Nate, 2026-12-30: two choices for nearly one answer); `useTrendsRange` reads a stored 12, which
everybody starts on, as the 90 days there, and leaves the pick alone for when they have Plus. Counts are said as a difference, weight and time as a percentage. Up is green; down is plain text.
All starts at the first workout, not five empty years ago, and is drawn by month past 26 weeks.

### Worth a look

`worthALook.js`, at most one line of each kind, on every range:

- **A lift that has been level**: trained steadily, still being trained, its best standing 8 to 26 weeks. Not in
  a light block (most workouts near the best) and not climbing back (the last few no higher than where the
  stretch began).
- **A muscle left out**: usually trained (half the weeks before, at least 4), nothing for 3 to 8 weeks.

Facts, never advice, and no new bests, which PRs has (Nate, 2026-12-26). A break is never held against anyone:
nothing is said while someone is away 10 days, and a gap of 14 starts the count again. Each line has an upper
limit because by then it is a choice, and repeating it is a nag. The card isn't there when there is nothing to say.

### An exercise has a page

`/app/trends/exercise/:id`, from Trends, a muscle, "Worth a look", an exercise on PRs or in a workout on History, and
"Progress & history" on the Log screen. A page
and not a sheet, so Back leaves it as anywhere else; `state.from` names where that goes (`PROGRESS_FROM`). It
works for an exercise with a temporary id and follows it once synced. `pageNames.js` counts it as `/app/trends`,
so no exercise id reaches the page-view counts. `hooks/useListScroll.js` puts the scroll place, the bar and the
workout picked into the history entry before leaving, so coming Back from History finds them. There is no swipe
between exercises: sideways reads the line, and is Back at the edge of an iPhone.

**PRs and History open it with no question first.** Both used to ask "View this exercise's history / View progress /
About this exercise", from before the page held all three (its records, its workouts and "Muscles and video").
What the question's first answer did still works, from the page: opened on a workout in History, the page reads that
workout (`pickedWorkout`), and "All N workouts" lands on it, so what came before and after it is right there.
Because leaving is now the only thing a tap does, Back has to be the same place: PRs and History keep their whole
filter (`useExerciseFilter`'s `snapshot`) in their own history entry, PRs its scroll, and History the tapped workout
and how far down the screen it stood (`jumpAndSettle`'s `top`; its blocks have only estimated heights until drawn, so
a scroll position alone would miss). Each is taken once, so a reload still starts clear.

**Chart, recent workouts, records, in that order** (Nate, 2026-12-29). Log's link used to open History filtered to the
exercise, which showed the last sets at once; the page leads with the chart, so its last three workouts come straight
after it, set by set (`useExerciseProgress`'s `recent`, whatever the range). "All N workouts" is there only when there
are more. Opened from Log, Back says "Back to logging", and a past workout being edited stays open,
through "All N workouts" on History too (`state.from === 'log'`, `keepsPastWorkoutOpen`).

**A day with only a warm-up is no workout in the records' count**, as in every other total (2027-01-01). The link
to History, which does list that day, then says "All workouts" without a number.

**An exercise can be done and have nothing to chart**: only warm-ups, or a timed routine's step saved with no reps or
no weight. The PRs board leaves it out, and the page's list of names was the board, so it fell to the first name on
it: Air Squat's picture under "Glute Bridge", over "Not done in the last 4 weeks" (Nate, 2026-12-30). The list is
gone since; the name is the exercise's own. `exerciseProgress`'s `done` holds every workout in the range, charted or not, and "Recent workouts" lists those,
set by set as History does; and the card says what the sets are missing.

Everything below the hooks takes History **digests**, so the same rows, lines and bars can be fed a narrowed
History (one routine's sets, say).

### The streak never follows the range

It is the person's whole run of weeks, wherever it is shown: Trends at any range, the Clients page and
the end-of-workout line. All three read one rule (`WeeklyStreak.java`, `trendsOverview`: weeks start
Monday, and a current week with nothing yet doesn't break it). Trends used to stop at the range on
screen and the roster at 26 weeks, so two years of training read 12, 27 and 105 (Duet, 2026-12-25).

- **The roster still reads 26 weeks for everyone**, then in one more query the older workouts of only
  those whose streak runs off the end (`workoutTimesBefore`). Five queries at most, whatever its size.
- **On Free the device holds only the History window**, so a streak that reaches its edge with older
  workouts behind it is `streakMayBeLonger`: "13+ weeks", "At least 13 weeks in a row". Never the
  bare number, which reads as a streak that began then.

## The muscle map: one set per main muscle, half per helper

`utils/muscleSets.js` + `components/trends/MuscleMapCard.jsx`; narrative in
`docs/architecture/trends.md`, "Muscles worked".

- **Read off `useStatsFromHistory`'s digests**, never a second History walk and never a fetch, so
  the workout in progress (queued sets included) is on it in every mode. `parity-muscle-map.spec.ts`.
- **Range from `trendsRange`**, shared with `trendsOverview`. Don't recompute the Monday maths.
- **Half sets are integers (`halves`)** until display. Don't sum 0.5s as floats.
- **`counted = 0` labels (Full body, Cardio) never land on a muscle**; they are `conditioning`.
  So is every set of an exercise with `countsTowardMuscles === false` (stretches, cardio; V127),
  whatever muscles it lists. Only `false` excludes: absent is a catalog cached before the field.
  An exercise with no muscles is `unlisted` and NAMED. A missing catalog is `null`, never zeros.
- **Shading is relative to the top row** in `SHADE_STEPS`, and every shade is also a row with a
  number. The rule's wording lives once, in `MUSCLE_MAP_HELP`; the handbook renders those lines.
- **Client-only; no oracle row.** If a server endpoint is ever added, it joins the oracle.
- **The two bodies are behind the muscle highlighter setting** (account-wide, off by default;
  `hooks/useMuscleMap.js`). Off, `MuscleMapOffNote` replaces them and the sets-per-muscle list
  stays; `MuscleMapSkeleton` is sized for whichever the card will draw, so loading doesn't jump.

## Empty state: the range being empty ≠ never having trained

`overview.weeks` only describes the selected range. Keying the onboarding copy off it told a
lapsed user with years of history "No workouts logged yet" the moment they clicked 4wk. Branch on
the range-independent `hasAnyHistory`, and name the actual range via `rangeEmptyLabel` (the "All"
option is 5 years, not 12 weeks).

## PR chronology follows session `startedAt`, never set `created_at`

`findByPerson_IdOrderByCreatedAtAsc` orders by *insert* time, so a workout entered through "Log a
past workout" sorts as today. `getExerciseTrend` re-sorts by the session's `startedAt` first, and
the PRs board's "Most recent" sort ranks on `best.sessionStartedAt` for the same reason. This
deliberately can disagree with the PR celebration that fired at log time (`WorkoutSetService`
compares against the best known at insert time) — don't "fix" that into agreement.

## Trends does not re-render what another tab already owns

Trends' job is **aggregation over time**. A "Recent PRs" card lived here until 2026-08-08 and was
removed as redundant: every row repeated a PRs-board row — same exercise, same weight × reps, same
date — because a PR set in the last 30 days *is* that lift's all-time best. The board absorbed the
question instead, via its "Most recent" sort. Before adding anything PR- or session-shaped here,
check it isn't already a row on PRs or History.

## No new full-history loads

`getSummary` now makes **one** load for all four of its fields (it used to make two: `getBest` and
`getLastSession` each issued their own). `heaviestWeightLb` and `bestSessionVolume` fold into
that same pass — the endpoint got cheaper, not dearer. ⚠️ Those two exclude the current session
**differently**, and the asymmetry is load-bearing; the table is on `ExerciseSummaryDto`.

`StatsService` already loads every set a person has ever logged on four separate paths, with zero
SQL-side aggregation. Weekly sets/reps, `workoutDays` and `hasAnyHistory` are all computed inside
`getOverview`'s existing single pass; the per-session metrics inside `getExerciseTrend`'s;
`bestEst1rm` and the other all-time bests inside `getExerciseRecords`'s. **A new metric folds into
one of those passes or gets a projection/`@Query` aggregate — it does not add a fifth
`findByPerson_Id...` call.**

## Charts

- **Never index a metric table directly — always go through its fallback helper**
  (`metricSpec`, `weeklyMetricSpec`). This includes tooltips and any other lazily-mounted
  subcomponent: the old weekly chart's tooltip read `WEEKLY_METRICS[metric]` raw while the chart
  body fell back, so an unrecognized metric rendered fine and then blanked the entire page on
  hover. See `docs/incidents/2026-08-08-trends-hover-blank-page.md`.
- **Every chart is plain DOM or one SVG path**, so its behavior is tested in jsdom, not mocked away.
  recharts (a third of a megabyte, no layout in jsdom, and the hover crash above) went with the 2026-12-26
  redesign. Keep the maths in plain modules: `consistencyGrid.js`, `trendsPeriod.js`, `exerciseChart.js`.
- Colours come from CSS custom properties, so dark mode is free.
  The heatmap's `--chart-heat-*` ramp is **sequential** (one hue, light→dark), validated with the
  dataviz skill's `validateOrdinal` against each mode's surface — not the categorical
  `--chart-cat-*` slots. Re-validate if you restep it; the categorical validator fails a correct
  sequential ramp by design.
- **The chart never moves when a tile or a point is tapped.** "1,305 lb volume per workout" took two lines on a
  phone where the other measures took one, so the chart hopped with each tap on Volume (Nate, 2026-12-28). The
  number over the chart is one line because its words are short (`title`, 10 characters at most), not because it is
  cut; on a card under 280px it is also smaller. Under 250px the comparison on Trends itself keeps room for two lines
  whatever it says. Held by `trends.spec.ts` at 320, 375 and 430px. A picked workout's note is under the chart, so it
  moves the tiles and never the chart.
- **The heatmap is ONE Tab stop** (roving tabindex: Tab lands on today, arrows move by day and
  week, Home/End to the ends, never past today). Every day was a Tab stop: 182 presses to get past
  the card. Pinned in `ConsistencyHeatmap.test.jsx`.
- **The heatmap draws a month label whole or not at all.** On a phone the grid scrolls (opening at
  today) under a weekday column pinned with an opaque background, so the oldest visible month's
  label started under it and read as a fragment ("ul" for Jul). `consistencyGrid.js#firstClearLabelColumn`
  hides any label whose column has slid under that column, following the scroll. Don't "fix" it by
  making the label row sticky or transparent: the weekday column needs its ground to stay readable
  over the squares. `trends.spec.ts`'s scroll test measures every drawn label (red against the old code).
- Weekly buckets start **Monday** (`DayOfWeek.MONDAY` server-side, `mondayOf` client-side). The
  heatmap's rows and the bar chart must agree or the same day lands in different weeks.
- **A heatmap day is shaded by its sets OR its minutes of active time, whichever is darker**
  (`consistencyGrid.js#intensityLevel`; `WorkoutDayDto.activeSeconds`, folded in the same passes on
  both sides and pinned by the equivalence cases). Active time is time recorded on sets, the same
  sum as `totalHoldSeconds`: **never** how long a workout was open, and never rest. A day without the
  field (an older server's answer) shades by sets alone. Its label names the minutes whenever there
  are any, since they can be what shaded it. Narrative: `docs/architecture/trends.md`, "Active
  time".

### There is ONE bar chart, and a new series is an option on it

`ActivityBars` plots any total a week carries: `workoutCount`, `totalVolumeLb`, `totalSets`, `totalReps`, and
`totalHoldSeconds` as **Time** (in minutes through the spec's `toChart`, worded by
`utils/activeTime.js#formatActiveTime`). Workouts-per-week was a second, identical chart above it until
2026-09-20. **Don't add a second one back.** A new series is an entry in `WEEKLY_METRICS` with its own
`barMeaning`; it must not add a `?` label, because they all share `'What the activity chart shows'`.

- **The weeks are one strip and the period is how much of it is in view.** So choosing 4 weeks slides and zooms
  the bars somebody was looking at. That movement answers Nate's complaint that on a phone nothing visible
  changed when the range did; so does the control staying in view. Bars out of view are `aria-hidden`.
- **A count metric must not be `isWeight`.** `convertWeight` would scale a 4-workout week to 1.8
  for a kg household.
- **The noun goes through `countNoun`**, which singularizes at 1: a week with one workout is the most
  common bar this chart draws.
- **`weeklyMetricSpec`'s fallback tracks `PERSON_DEFAULTS.trendsWeeklyMetric`** (both `workouts`).
  Two different silent defaults for "unreadable persisted value" and "first visit" is a bug.
- **Changing the default is only safe because `HYDRATE` underlays `PERSON_DEFAULTS`** — a persisted
  `volume`/`sets`/`reps` must survive untouched, or the change reads as the app forgetting a
  setting. Pinned in `AppStateContext.test.js`.
- `weeklyMetricHelp`'s shared lines say **only** what is true of every metric. Scope — "adding up every exercise you did that week" — lives on each `barMeaning`,
  because it is false of Workouts.
- **A new option needs its tile's budget checked, not just a label.** The five tiles hold a number over a
  name. They share one row from 375px up, the narrowest iPhone Apple still ships, and wrap below that. Two
  claims, on purpose: *inside the card* at **every** width, *one row* from 375px (`trends.spec.ts`).
- **Never assert this layout at the runner's natural font, and never by naming a "wide" font.**
  The app's stack falls through to a substitute on every non-Apple platform, and the Linux CI
  runner's is wider than a Windows dev machine's — the first version of this test had no style tag,
  passed locally at all six widths, and failed lower at 320px on nothing else. Use
  **`letter-spacing`**, which adds a fixed number of pixels per character whatever the face.
  Naming a font does *not* work: `"Times New Roman"` is **narrower** here than the Windows default
  sans, so borrowing that trick from `sticky-chrome.spec.ts` makes the test weaker while looking
  stricter.

## Routines over time

- **A run is one time; the page and the card count runs, not workouts.** Two routines in a workout are one time each, and the
  same one twice is two. `routinesDone` cuts each workout down to a run's own sets in the shape a workout has, so
  `trendsPeriod` and `exercisesInPeriod` work on a routine unchanged. Don't write a second fold.
- **Queued sets join the run they were logged in** (`useSessionEntries` passes `routineRun` on). They join the latest run History
  has for that routine in this workout, so a set logged offline is not a second time.
- **The step's alternatives count as part of the routine** (`exerciseIdsOf`), and so does whatever was done last time, so a swap is
  never under "No longer in it".
- **`timesDone` on the routine list is the check on "never"**: a copy of History from before format 4 has runs without saying so,
  and Free can hide them all.
- **"N of M up" counts only exercises still in it and done in it twice**, and is left out at zero: after two or three times a zero says
  little and discourages.

## Every chart carries a "?" — keep it honest and keep it on screen

`components/shared/ChartHelp.jsx` + `trends/chartHelp.js`. A dot on the line chart is **one
session, not one day**, and three of the five exercise metrics are a single best set while two are
session totals — the chart shows no difference between them, which is what this exists to fix.

- **A new metric ships with its own sentence, on the spec.** `dotMeaning` lives on
  `EXERCISE_METRICS`, `barMeaning` on `WEEKLY_METRICS`, reached via `metricSpec`/`weeklyMetricSpec`
  like every other field. Don't start a parallel copy table keyed by metric name — that's the raw
  table lookup the hover-blank-page incident was about, one indirection later.
- **Say which one it is.** A best-set metric names the set; a total says "session total, not one
  set". `chartHelp.test.js` asserts both.
- **Never call the PR measure "estimated 1RM" flat out.** `isPr` follows `comparableValue`, which
  is a **rep count** at weight 0 and **seconds** for a hold — so that phrasing is wrong for
  pull-ups and planks on *every* metric, not just the rep ones. Name all three cases, or name
  none. The panel's PR line must also survive the metric switcher unchanged, because the measure
  does: what it owes the reader is why a green dot is not always the plotted line's high point.
- **The `?` labels must stay mutually non-containing** — the four Trends ones are on screen at
  once (the PRs one is checked with them), and Playwright matches an accessible name as a
  substring. Also asserted, as an exact count.
- **The explanation is a sheet, not an anchored panel** (2026-11-20, #441). `ChartHelp` opens
  `Modal`: a bottom sheet under 600px wide, centred above. The panel it replaced hung below the
  `?`, and the row below the weekly chart's `?` is its metric switcher: open, it covered all four
  pills at 375px and two at 768px and 1280px, and a tap on a covered pill did nothing. **Don't
  bring back a hanging panel or a tooltip** for this copy — a few sentences is a sheet on a phone by
  platform convention, and a sheet cannot cover a control it doesn't also dim. Its exits are
  Modal's (X, Escape; the backdrop is inert, as everywhere). `trends.spec.ts` measures the sheet at
  390px; jsdom has no layout.
- **Every `?` in the app is `ChartHelp`** (History's record key and the PRs board use it too), or
  its exported `HelpButton` where the explanation is richer than a `help` object (the Free-window
  note, which opens `HistoryWindowModal`). Don't hand-roll a third `?`.
- **Keep the dialog unmounted while closed.** Its copy repeats phrases other specs on this screen
  select by; an always-mounted copy breaks them.
