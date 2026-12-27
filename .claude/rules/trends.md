---
paths:
  - "frontend/src/components/trends/**"
  - "frontend/src/components/prs/**"
  - "backend/src/main/java/com/worktrac/backend/stats/**"
  - "frontend/src/utils/sessionVolume*"
  - "frontend/src/utils/muscleSets*"
  - "frontend/src/utils/formulas*"
  - "frontend/src/utils/historyPrFlags*"
  - "frontend/src/utils/prDetection*"
  - "frontend/src/utils/exerciseSummaryFromHistory*"
  - "frontend/src/utils/statsFromHistory*"
  - "frontend/src/components/shared/PrBadge.jsx"
  - "shared/record-rules/**"
---

# Trends & stats invariants

Each rule's full story and tests are under the same heading in
`docs/architecture/trends-reference.md`: **read that section before changing what a rule protects.**
Narrative: `docs/architecture/trends.md`.

## Every record measure has ONE definition per side

| Measure | Client | Server | Shared cases |
|---|---|---|---|
| est. 1RM / rank value | `formulas.js#epley`, `#comparableValue` | `EpleyCalculator`, `SetMeasures` | `set-measures-cases.json` |
| pounds | `formulas.js#weightLb`, `#toLb` | `SetMeasures#weightLb`, `UnitConverter` | same |
| session volume | `sessionVolume.js` | `SessionVolume` | `session-volume-cases.json` |
| does it rank (never a lift of 0 reps: it failed) | `ranksOnValue`, `ranksOnWeight` | same names | `set-measures-cases.json` |
| active time | `activeSeconds` | same name | same |

- **Nothing else re-derives these.** Cases are in `shared/record-rules/`, run by both suites, with no
  tolerance: compute exactly, in integers or `BigDecimal`. `ExerciseSummaryDto` thresholds go unrounded.
- **Every record reader asks `ranksOnValue` / `ranksOnWeight` first**: a weight or reps not recorded
  ranks for nothing. Set COUNTS don't skip them. A hold a Countdown ended (`clockTimed`)
  ranks like any hold.
- Active time is time recorded on sets, never rest or how long a workout was open.

**Session volume:** the unit is per exercise over its whole set list (seconds, reps if all at weight 0,
else pounds). Every DTO carries its `volumeKind`; missing means pounds. The first workout never takes
the record, so `bestSessionVolume` is **null, never 0**. Weekly volume on Trends is a different measure.

**Ties:** the heavier load, then the earlier workout, on both sides. An equal est. 1RM at a heavier load
IS a new record (`beatsPrior`); top weight and trend dots stay strict `>`.

## The board and Trends are folded on the device and must equal the server

- **The oracle is the contract**: change `StatsService`, regenerate
  `stats-from-history-cases.json` (`-Dstats.cases.write=true`) and match `statsFromHistory.js` in one
  change.
- Digests hold only what doesn't depend on the viewer. Combine oldest first; replace only with a
  strictly better candidate. Local dates come from `Intl` and `VIEWER_ZONE`.
- **`calculations.test.js` holds both to a second, plain calculation** (`test/plainMaths.js`) written from the
  rules, over the oracle and made-up histories. It never imports the app's maths. A rule change changes it too.
- Pounds become kilos on screen through `displayWeight` (one figure) or `fromLb` (a total). `convertWeight`'s
  half kilo is only for a box about to be lifted from.
- The server endpoints stay for installed apps.

## Weight 0 and holds

- `comparableLb` is a **rep count** at weight 0: never label it a weight. Trends calls est. 1RM "Most
  reps" there (`metricTitle`, `visibleMetricOptions`).
- **Weight-based readouts disappear, never show zeros** (`bodyweightOnly`, `durationTracked`,
  `visibleMetricOptions`). A fallback metric never overwrites the stored preference.
- **On the PRs board that decision is per ROW**; never filter its picker. `measureEntry` returns null,
  the row shows `measureFallback` in muted text, and nulls sort last, never as 0.
- `bestEst1rm` and `heaviestWeight` are different records. Name the set behind an estimate.
- A session measure lists its sets, capped at `MAX_PR_BREAKDOWN_RUNS` on both sides.

## Measures and badges

- `EXERCISE_METRICS` is one vocabulary for the chart, board and detection. New measures put
  `recordMeaning`, `sortLabel`, `pr` and `dotMeaning` on the spec.
- **One record color; the glyph carries the type.** A hold's record draws a clock: pass the set to
  `PrBadge`. Only `est1rm`, `heaviest` and `sessionVolume` celebrate.

## Ranges and empty states

- **The streak ignores the range**: every week trained, one rule for Trends, the roster and the
  end-of-workout line. On Free it may reach the window's edge: `streakMayBeLonger`, "13+ weeks".
- The heatmap (182 days) and records ignore the range. **No `weeks` on the records endpoint or key.**
- **`hasAnyHistory` is read BEFORE the Free clamp.** Three empty states: never trained, nothing in this
  range, nothing in range with more behind the window (`HistoryWindowNotice`).
- PR chronology follows the session's `startedAt`, never the set's `created_at`.
- **No new full-history loads**: a metric folds into an existing pass or gets its own aggregate.
- Don't repeat what PRs or History already shows.

## Muscle map (`utils/muscleSets.js`)

One set per main muscle, half per helper, as integers. Read off the digests, never a fetch. Range from
`trendsRange`. `countsTowardMuscles === false` and `counted = 0` are conditioning; no muscles is named as
unlisted; a missing catalog is `null`. Bodies sit behind the muscle highlighter setting.

## Charts

- **Never index a metric table directly**: use `metricSpec` / `weeklyMetricSpec`, tooltips included
  (`docs/incidents/2026-08-08-trends-hover-blank-page.md`).
- Weeks start Monday on both sides. Colors come from CSS properties; the heat ramp is sequential.
- `ConsistencyHeatmap` stays plain DOM, one Tab stop, with whole month labels or none. A day is shaded
  by sets or active minutes, whichever is darker.
- **One weekly bar chart**: a new series is an option in `WEEKLY_METRICS` with its own `barMeaning`.
  Counts aren't `isWeight`. The fallback metric matches `PERSON_DEFAULTS`. Check the pills fit at 320px
  with `letter-spacing`, not a named font.
- **Every "?" is `ChartHelp` or `HelpButton`**, opening a sheet, never a hanging panel, unmounted while
  closed. Say whether a dot is a best set or a session total, and don't call the PR measure "estimated
  1RM" flat out. The labels must not contain each other.
