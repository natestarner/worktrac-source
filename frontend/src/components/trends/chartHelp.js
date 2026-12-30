// Plain-English explanations of what a mark on each Trends chart actually represents, shown by
// the "?" (components/shared/ChartHelp.jsx) on every chart header.
//
// These exist because the charts answer questions that LOOK obvious and aren't:
//   - an exercise's line plots one dot per SESSION, not per day, so two workouts in a day give two
//     dots;
//   - what that dot measures changes with the metric switcher, and two of the five metrics are
//     session totals rather than a best set;
//   - PR dots track estimated 1RM whatever metric is on screen (a PR is a fact about the session,
//     not about the current view);
//   - the heatmap deliberately ignores the range toggle.
//
// The per-metric sentence lives on the metric spec itself (`dotMeaning` / `barMeaning`) and is
// read through metricSpec/weeklyMetricSpec, never off the table directly -- see the note in
// .claude/rules/trends.md about the tooltip that blanked the page on an unrecognized metric.
//
// Each `label` is the "?" button's accessible name. They must stay mutually non-containing:
// Playwright matches an accessible name as a case-insensitive SUBSTRING, and the Trends ones are
// on screen at once. prRecordHelp's label lives here with them even though it renders on the
// PRs tab, because checking them against each other is only easy where they sit side by
// side -- and that check is what chartHelp.test.js does.
// Both specs come from the metric-table modules, never from the chart components -- the charts
// import this file, so reaching back into one would close an import cycle.
import { DISTANCE_METRICS, EXERCISE_METRICS, metricSpec } from './exerciseMetrics';
import { weeklyMetricSpec, weeklyMetricTitle } from './weeklyMetrics';

export const CONSISTENCY_HELP = {
  label: 'What your calendar shows',
  title: 'Your calendar',
  lines: [
    'One square per day, oldest on the left. The darker the square, the more you did that day: by sets, or by minutes of active time (holds, carries, cardio), whichever is more.',
    'This grid is always the last 6 months. The range buttons at the top of the tab do not change it.',
    'Tap a square for that day’s totals, then See workout to open it in History.',
  ],
};

// The muscle map's rule is stated once, here, and the handbook reads these same lines -- so the
// "?" and the Trends section of the Huddle Handbook cannot disagree about what a set counts for.
export const MUSCLE_MAP_HELP = {
  label: 'What the muscle map counts',
  title: 'Muscles worked',
  lines: [
    'Every set you logged in the range, added up by muscle. A set counts as one set for each of the exercise’s primary muscles, and half a set for each secondary muscle.',
    'The darker the muscle, the more sets it got, compared with your most-worked muscle in the same range. The range buttons at the top of the tab change it.',
    'Running, rowing, stretches and other conditioning count as sets of their own, not toward any muscle. An exercise with no muscles listed is not counted; to add them, open the exercise on Log and tap Customize.',
  ],
};

// The chart at the top. The bucketing and the comparison are shared by every metric; what is counted is the
// barMeaning's, where it can differ.
export function weeklyMetricHelp(metric) {
  const spec = weeklyMetricSpec(metric);
  return {
    label: 'What the activity chart shows',
    title: weeklyMetricTitle(spec),
    lines: [
      spec.barMeaning,
      'The big number is the whole time you picked, compared with the same length of time just before it.',
      'One bar per week, starting Monday, or one per month over a longer time. The dashed line is an average week of the time before.',
      'Tap a bar to read it, then the line under the chart to see those workouts in History.',
    ],
  };
}

export const EXERCISE_LIST_HELP = {
  label: 'What the changes beside your exercises mean',
  title: 'Your exercises',
  lines: [
    'The exercises you did in the time you picked, the ones you did most first.',
    'The change is from the first of those workouts to the latest: in estimated 1RM for a lift, reps in a set for a bodyweight exercise, help on an assisted machine (less is better), longest time for a Time exercise, and farthest distance for a run or a ride.',
    'Tap one for its own page.',
  ],
};

// The two things a count of routines can't know, said wherever one is shown.
const ROUTINES_SINCE =
  'Huddle has kept track of routines since December 14, 2026. A workout from before then can’t be counted, and neither can a set you add to a past workout.';

export const ROUTINE_LIST_HELP = {
  label: 'What the marks beside your routines mean',
  title: 'Your routines',
  lines: [
    'The routines you did in the time you picked, the ones you did most first. Each mark is one time you did it, and each column is a week, or a month over a longer time.',
    '“4 of 6 exercises up” compares each exercise with itself, from its first time to its latest, counting only the sets you did in that routine. A hold the routine’s clock ended is left out, because the clock decides how long it lasts.',
    'Tap one for its own page.',
    ROUTINES_SINCE,
  ],
};

export const ROUTINE_TIMES_HELP = {
  label: 'How the times are counted',
  title: 'How often',
  lines: [
    'Every time you did this routine and logged at least one set in it. Doing it twice in one workout counts as two.',
    'Each column is a week, starting Monday, or a month over a longer time. Tap one to read it, then the line underneath to see those workouts in History.',
    'The length is the usual time from starting the routine to its last set. Shorter is not better, so it is never compared.',
    ROUTINES_SINCE,
  ],
};

export const ROUTINE_EXERCISES_HELP = {
  label: 'What counts as an exercise going up',
  title: 'Exercises in this routine',
  lines: [
    'Each exercise compared with itself, from its first time in the time you picked to its latest, counting only the sets you did in this routine. Its own page has every set you have done.',
    'A hold the routine’s clock ended shows its latest time and is not compared, because the clock decides how long it lasts.',
    'An exercise you did instead of another stays in the list. One you have since taken out of the routine is under “No longer in it”.',
  ],
};

export function exerciseTrendHelp(metric) {
  const spec = metricSpec(metric);
  return {
    label: 'What the progress chart shows',
    // Named for the metric currently selected (e.g. "Top weight"), not a generic "Exercise
    // progress" -- the lines below are specific to whichever metric is on screen, and a fixed
    // title read as if they applied to all of them.
    title: spec.label,
    lines: [
      ...(spec.about ? [spec.about] : []),
      'One dot per workout that included this exercise, not one per day. Two workouts in the same day give you two dots. Tap or slide along the chart to read one.',
      spec.dotMeaning,
      // Deliberately NOT "a new best estimated 1RM". PR marking runs through
      // SetMeasures#comparableValue, which ranks a bodyweight set by its rep count and a hold by
      // its seconds -- calling either an estimated 1RM is the "rep count wearing a costume"
      // mistake .claude/rules/trends.md exists to prevent, and it would be wrong on every metric,
      // not just this one. What the reader actually needs from this line is why a larger dot is
      // sometimes not the highest point on the chart in front of them.
      'A larger, darker dot is a personal record: a new best for this exercise as of that workout. ' +
        'PRs are judged the same way whatever this chart is showing: estimated 1RM for a loaded ' +
        'lift, rep count for a bodyweight exercise, least help on an assisted machine, distance for a run or a ride, and time for any other ' +
        'Time exercise. So a larger dot is not always the highest point on this chart.',
      // The cap changes what this line's own numbers mean, so it is stated where the measure is
      // described rather than left to the handbook alone. Only where there are reps, and not where the metric's own
      // sentence has just said it.
      ...(EXERCISE_METRICS[metric] && !spec.about
        ? ['Only the first 12 reps of a set count towards an estimated 1RM, so a very long light set ' +
            'can’t beat a heavy one.']
        : []),
      'A small note mark means you left a note on this exercise that day. Pick that workout to read it.',
      'Dots are spaced evenly, so the gap between two of them does not show how much time passed.',
    ],
  };
}

// The PRs board's record picker. Same shape and same source specs as exerciseTrendHelp above,
// because the picker and the chart's metric switcher offer the same five words -- the whole reason
// recordMeaning lives on EXERCISE_METRICS rather than in a table of its own.
//
// Est. 1RM applies to every exercise, and Volume to all but an assisted machine. The others leave some
// rows out, and those rows show the best effort in grey rather than a bare dash. That sentence
// used to be identical on every sheet, so the Est. 1RM sheet told you a Time exercise had no reps
// and would go grey -- the opposite of the longest-time row sitting under that same choice.
// The set list only belongs on the two session totals; on a single-set record it described a line
// that is not there.
const GREY_WHEN_IT_DOES_NOT_APPLY =
  'When this record does not apply, the row shows that exercise’s best effort in gray instead, and says why underneath. Those rows sort last, because there is nothing to rank them on.';

const SESSION_BREAKDOWN = {
  // A hold's volume is its time, so the example has to say so. Reps has no hold row at all.
  sessionVolume:
    'The line underneath lists the sets that made the record, so you can see what the workout was. ' +
    '"3×155lb×8" means three sets of 155 lb for 8 reps. A hold shows the time.',
  totalReps:
    'The line underneath lists the sets that made the record, so you can see what the workout was. ' +
    '"3×155lb×8" means three sets of 155 lb for 8 reps.',
};

const SHOWS_GREY = new Set(['heaviest', 'bestSetVolume', 'totalReps', 'longestDistance', 'bestPace']);

export function prRecordHelp(measure) {
  const key = EXERCISE_METRICS[measure] || DISTANCE_METRICS[measure] ? measure : 'est1rm';
  const spec = metricSpec(key);
  return {
    // Deliberately contains neither "Record" nor "Sort" -- the two dropdowns beside it are
    // labelled exactly that, and Playwright matches an accessible name as a case-insensitive
    // SUBSTRING. "What these records show" made getByLabel('Record') ambiguous with this button
    // and every selectOption on the picker a strict-mode violation. Same rule as the four Trends
    // help labels, one screen over.
    label: 'What this board is measuring',
    title: spec.label,
    lines: [
      ...(spec.about ? [spec.about] : []),
      'Every row is your all-time best for that exercise. Changing the record at the top changes the number on every row, and the date beside it.',
      ...spec.recordMeaning.split('\n'),
      ...(SHOWS_GREY.has(key) ? [GREY_WHEN_IT_DOES_NOT_APPLY] : []),
      // The breakdown replaced a bare "One session", which was unreadable on its own: there was
      // no way to tell a genuine heavy day from ten junk sets of an empty bar. Saying so here is
      // what makes the number trustworthy rather than merely large.
      ...(SESSION_BREAKDOWN[key] ? [SESSION_BREAKDOWN[key]] : []),
    ],
  };
}
