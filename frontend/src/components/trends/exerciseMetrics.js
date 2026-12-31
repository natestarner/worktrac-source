// The five ways an exercise's page on Trends can plot its history (ExerciseLine). All five are read off the
// same points, so switching between them is instant.
//
// Est. 1RM alone used to be the only view, and it's the wrong default for some work: the backend
// substitutes rep count for estimated 1RM at weight 0 (see SetMeasures#comparableLb), so a
// pull-up "1RM" is really a rep count. Total reps is the honest metric there, which is why the
// switcher exists at all.
//
// isWeight decides whether a value goes through displayWeight for a kg household -- reps and set
// counts must never be scaled by 2.2.
// `dotMeaning` is the plain-English sentence ChartHelp shows for this metric, and it lives here
// rather than in chartHelp.js so a new metric cannot ship without one -- and so it reaches the
// screen through metricSpec's fallback like every other field (see the hover-blank-page incident).
// Three of the five are a single BEST SET; two are session TOTALS. That distinction is the whole
// reason this copy exists, so every sentence has to say which it is.
//
// `recordMeaning` and `sortLabel` are the PRs board's half of the same table (see
// components/prs/prMeasures.js). The board's record picker offers these same five words, so they
// live on the SAME spec rather than in a parallel table keyed by metric name -- that parallel table
// is the raw lookup the hover-blank-page incident was about, one indirection later.
//
// `pr` is the third consumer of the same table: which measures produce a celebration and a History
// badge, and what that badge looks like. It lives here for exactly the reason recordMeaning does --
// a measure that can be celebrated must not be describable one way on the board and another way in
// the overlay. Read it through metricSpec()/prSpec(), never by indexing EXERCISE_METRICS directly.
//
//   scope       'set'     -- the record belongs to ONE set, so it can badge a set pill
//               'session'  -- the record is a session total, so it badges the exercise ENTRY header
//                             in History instead; no single set is the answer
//   celebrates  whether beating it raises the celebration overlay
//   badgeLabel  the human name used by the badge, the overlay row and the accessible label
//
// There is deliberately NO `tone` here any more. Every record renders in the single
// --color-record-* trio and the GLYPH says which type it is -- see PrBadge.jsx. A per-type tone
// failed twice at once: the three were 1.05:1 - 1.43:1 apart (indistinguishable), and each sat on
// top of an alert fill (the est.-1RM tint was CIEDE2000 2.21 from --color-danger-bg, below the
// just-noticeable-difference threshold, so a record was drawn in the error colour).
//
// Only three measures celebrate. `bestSetVolume` is a third scoring of the same single set that
// est1rm and heaviest already score, so it fires alongside them almost every time and adds noise
// rather than signal; `totalReps` rewards volume of reps irrespective of load. Both remain full
// records on the PRs board -- not celebrating a measure is not the same as dropping it.
//
// recordMeaning cannot just reuse dotMeaning: these sentences describe an ALL-TIME best on a board
// with no chart on it, so "each dot" would name something that is not on screen. What it must keep
// is the best-set-vs-workout-total distinction, because that is the whole point of both.
export const EXERCISE_METRICS = {
  est1rm: {
    label: 'Est. 1RM',
    dataKey: 'est1rmLb',
    isWeight: true,
    title: 'est. 1RM',
    sortLabel: 'Best est. 1RM',
    pr: { scope: 'set', celebrates: true, badgeLabel: 'Est. 1RM' },
    // The first thing its "?" says, on PRs and on an exercise's page (Nate, 2026-12-30): the name stays "Est. 1RM",
    // so somebody who has never heard of one is told what it is before anything else.
    about:
      'Your 1RM (one-rep max) is the most weight you could lift once. Huddle estimates it from your best set ' +
      'with the widely used Epley formula: 300\u00a0lb\u00a0×\u00a08 comes out at about 380\u00a0lb.',
    dotMeaning:
      'Each dot is that workout’s best set, as an estimated 1RM. Only the first 12 reps of a set count, so a very ' +
      'long light set can’t beat a heavy one. A bodyweight exercise shows your reps instead, and an assisted ' +
      'machine the help it gave you, where less is better.',
    // A new line is a new paragraph in the sheet; the handbook's table runs them together.
    recordMeaning:
      'Only the first 12 reps of a set count, so a very long light set can’t beat a heavy one.\n' +
      'Some exercises have no weight to estimate from. A bodyweight exercise shows your most reps, a Time ' +
      'exercise your longest time or distance, and an assisted machine the least help.',
  },
  heaviest: {
    label: 'Top weight',
    dataKey: 'heaviestWeightLb',
    isWeight: true,
    title: 'top weight',
    sortLabel: 'Heaviest weight',
    pr: { scope: 'set', celebrates: true, badgeLabel: 'Top weight' },
    dotMeaning:
      'Each dot is the heaviest weight you touched that workout. This is often a different set ' +
      'than your best estimated 1RM: a heavy single tops the bar but loses to a lighter set ' +
      'done for more reps once reps are counted.',
    recordMeaning:
      'The heaviest weight you have ever put on this exercise, whatever the reps. This is often ' +
      'a different set than your best estimated 1RM: a heavy single tops the bar but loses to a ' +
      'lighter set done for more reps once reps are counted. A bodyweight exercise has nothing to ' +
      'rank here, and neither does an unweighted hold. A weighted hold ranks on the heaviest load held.',
  },
  // `isWeight` is the LOADED case only: this measure is in the exercise's own unit (pounds, total
  // reps or total seconds -- utils/sessionVolume.js), so a consumer plotting or formatting it asks
  // sessionVolume.js#volumeIsWeight / formatVolume with the kind the data carries.
  sessionVolume: {
    label: 'Volume',
    dataKey: 'sessionVolume',
    isWeight: true,
    title: 'volume',
    sortLabel: 'Most volume',
    pr: { scope: 'session', celebrates: true, badgeLabel: 'Volume' },
    dotMeaning:
      'Each dot is weight × reps for every set you did of this exercise in that workout. For a ' +
      'bodyweight exercise it is your total reps, and for a Time exercise your total time. It adds ' +
      'up all your sets of this exercise, not just one.',
    recordMeaning:
      'Your biggest single workout of this exercise: weight × reps for every set of it, added ' +
      'up. For a bodyweight exercise it is your total reps, and for a Time exercise ' +
      'your total time, not the longest single hold. It adds up all your sets of this exercise, not ' +
      'just one. Your first workout of an exercise sets the baseline, so it is never marked as a ' +
      'volume record. An assisted machine has none, because more help makes more reps easy.',
  },
  bestSetVolume: {
    label: 'Best set',
    dataKey: 'bestSetVolumeLb',
    isWeight: true,
    title: 'best set',
    sortLabel: 'Best set volume',
    pr: { scope: 'set', celebrates: false, badgeLabel: 'Best set' },
    dotMeaning: 'Each dot is your single best set that workout, scored by weight × reps.',
    recordMeaning:
      'Your single best set ever, scored by weight × reps. It is one set, not all of them added up. ' +
      'A bodyweight exercise and a Time exercise have no weight × reps to rank.',
  },
  totalReps: {
    label: 'Reps',
    dataKey: 'totalReps',
    isWeight: false,
    title: 'in total',
    sortLabel: 'Most reps',
    pr: { scope: 'session', celebrates: false, badgeLabel: 'Reps' },
    recordMeaning:
      'The most reps you have ever done of this exercise in one workout. It adds up all your ' +
      'sets of this exercise, not just one. A Time exercise has no reps to add up.',
    dotMeaning:
      'Each dot is every rep you did of this exercise that workout. It adds up all your sets of ' +
      'this exercise, not just one. A Time exercise counts as 0 reps.',
  },
};

// A Time exercise's chart (lower test pass, Dec 4: Child's Pose was plotted under "est. 1RM" with a
// bare number axis). Its five weight-and-reps metrics say nothing true about a hold, so it gets two
// of its own, read off the trend point's seconds and drawn in m:ss (`seconds`). Kept OUT of
// EXERCISE_METRICS on purpose: that table is also the PRs board's measures and the celebrated
// records, and neither changes -- a hold's records still rank on seconds through the same specs.
export const TIME_METRICS = {
  longestTime: {
    label: 'Longest time',
    dataKey: 'bestHoldSeconds',
    isWeight: false,
    seconds: true,
    title: 'longest',
    dotMeaning: 'Each dot is your longest single hold in that workout.',
  },
  totalTime: {
    label: 'Total time',
    dataKey: 'totalHoldSeconds',
    isWeight: false,
    seconds: true,
    title: 'in total',
    dotMeaning: 'Each dot is all your time on this exercise in that workout, added up.',
  },
};

// Cardio's two records (V178), for sets logged with a distance. Celebrated, badged and on the PRs board,
// but kept OUT of EXERCISE_METRICS: that table is also the switcher of an exercise measured in weight and
// reps. `dataKey` is where PrMeasuresDto and the exercise summary carry each.
export const DISTANCE_METRICS = {
  longestDistance: {
    label: 'Distance',
    dataKey: 'longestDistance',
    isWeight: false,
    title: 'longest distance',
    sortLabel: 'Longest distance',
    pr: { scope: 'set', celebrates: true, badgeLabel: 'Longest distance' },
    dotMeaning: 'Each dot is the farthest you went in one set of that workout.',
    recordMeaning:
      'The farthest you have ever gone in one set of a cardio exercise you log with a distance, whatever ' +
      'the time. Miles and kilometers are compared fairly.',
  },
  bestPace: {
    label: 'Pace',
    dataKey: 'bestPace',
    isWeight: false,
    title: 'best pace',
    sortLabel: 'Best pace',
    pr: { scope: 'set', celebrates: true, badgeLabel: 'Best pace' },
    dotMeaning:
      'Each dot is your fastest set of that workout: time per mile, kilometer or 500 meters, or speed on a bike ' +
      'or elliptical. Higher on the chart is always faster.',
    recordMeaning:
      'Your fastest set of a cardio exercise you log with a distance: time per mile, kilometer or 500 ' +
      'meters, or speed on a bike or elliptical. It counts from 1 mile, 1 kilometer or 500 meters, so ' +
      'a short sprint cannot hold it.',
  },
};

export function metricSpec(metric) {
  return EXERCISE_METRICS[metric] || TIME_METRICS[metric] || DISTANCE_METRICS[metric] || EXERCISE_METRICS.est1rm;
}

// The `pr` block for a measure, via metricSpec's fallback so an unrecognised key can never throw.
// Always reach the pr fields through this -- see the file header.
export function prSpec(metric) {
  return metricSpec(metric).pr;
}

// The measures that raise a celebration, in the order their rows are shown when a single set takes
// more than one at once. Top weight leads because it is the one record nothing can inflate: you
// physically lifted more than you ever have. Est. 1RM follows as the broader "best effort" number,
// and the session total comes last because it describes the workout rather than the set just
// logged.
//
// Longest distance and Best pace never fire beside the others: a set with a distance is judged on
// those two alone (prDetection.js).
//
// Derived from the specs rather than written out, so a measure cannot be marked `celebrates: true`
// and then be silently missing from detection.
export const CELEBRATED_PR_TYPES = ['heaviest', 'est1rm', 'longestDistance', 'bestPace', 'sessionVolume'].filter(
  (key) => prSpec(key)?.celebrates,
);

// Set-level celebrated measures badge an individual set row in History; session-level ones badge
// the exercise entry header, because no single set is the answer.
export const SET_PR_TYPES = CELEBRATED_PR_TYPES.filter((key) => prSpec(key).scope === 'set');
export const SESSION_PR_TYPES = CELEBRATED_PR_TYPES.filter(
  (key) => prSpec(key).scope === 'session',
);

// What an exercise is measured in decides which views of it mean anything (utils/exerciseProgress.js#kind),
// and each is offered only those, the headline first:
//
//   weight    all five
//   reps      an exercise never loaded: weight and weight x reps are flat zero lines, and est. 1RM IS the best
//             set's reps (comparableLb), so it is called that. "Est. 1RM 9 lb" on a push-up is a claim about a
//             weight nobody lifted (Duet, 2026-12-25)
//   assisted  a machine that lifts part of you: the help it gave, and less is better
//   time      a hold: seconds, never reps
//   distance  a run or a ride logged with how far it went
const METRICS_BY_KIND = {
  weight: Object.keys(EXERCISE_METRICS),
  reps: ['est1rm', 'totalReps'],
  assisted: ['est1rm', 'totalReps'],
  time: ['longestTime', 'totalTime'],
  distance: ['longestDistance', 'bestPace', 'totalTime'],
};
const LABELS_BY_KIND = {
  reps: { est1rm: { label: 'Most reps', title: 'in one set' }, totalReps: { label: 'Total reps', title: 'in total' } },
  assisted: { est1rm: { label: 'Least help', title: 'of help' }, totalReps: { label: 'Total reps', title: 'in total' } },
  distance: { longestDistance: { title: 'farthest' }, totalTime: { label: 'Time', title: 'in total' } },
};

// [{ value, label, title }]: `label` for the pill, `title` for after the number ("134 lb est. 1RM"). A title is a word
// or two: number, unit and title share one line on a phone, or the chart under them moves as the tiles are tapped
// (Nate, 2026-12-28). The date above says it is one workout's, and the "?" says the rest.
export function metricOptions(kind) {
  return (METRICS_BY_KIND[kind] ?? METRICS_BY_KIND.weight).map((value) => ({
    value,
    label: metricSpec(value).label,
    title: metricSpec(value).title,
    ...LABELS_BY_KIND[kind]?.[value],
  }));
}
