import { formatActiveTime } from '../../utils/activeTime';
import { formatWhole } from '../../utils/formatSet';
import { fromLb } from '../../utils/formulas';

// The five ways the chart at the top of Trends (ActivityCard) can count a period, a week or a month. Split
// out of the component (and mirroring exerciseMetrics.js, which was always its twin) so chartHelp.js can
// read a spec without importing the chart -- the chart imports chartHelp, and a cycle between the two would
// leave one of these tables undefined at module-evaluation time depending on which side loaded first.
//
// Workouts answers "did I show up", volume answers "how much load did I move", sets/reps answer
// "how much work did I do". They disagree often: a heavy squat week can outweigh a whole week of
// accessory work on volume while logging fewer sets, which is exactly why set count is the metric
// the evidence-based apps lead with.
//
// Workouts used to be a whole second bar chart of its own (WeeklyFrequencyChart), sitting directly
// above this one and rendering the same `overview.weeks` rows in the same card at the same height
// -- it simply predated this switcher and was never folded in when the other three were. It is a
// fourth column on the same row, so it is a fourth option here. Order matters: it is listed first
// because it is what the tab showed first before the merge, and showing up is the read this
// household actually opens Trends for.
//
// `barMeaning` is the plain-English sentence ChartHelp shows for this metric. It rides on the spec
// for the same reason exerciseMetrics.js's `dotMeaning` does: a new metric can't ship without one,
// and it reaches the screen through weeklyMetricSpec's fallback rather than a raw table lookup.
//
// Time (Active time, 2026-12-04) is the fifth: time recorded on sets. It reads the week's
// `totalHoldSeconds`, charts it in minutes (`toChart`) and words its tooltip through
// formatActiveTime. Its pill says "Time" and its title "Active time": five pills share one row on a
// 375px phone (.claude/rules/trends.md, "A fifth option needs .seg-fill's budget checked").

export const WEEKLY_METRICS = {
  workouts: {
    label: 'Workouts',
    dataKey: 'workoutCount',
    isWeight: false,
    barMeaning:
      'Separate workouts are counted, not exercises and not sets. Two workouts in the same day count as two.',
  },
  volume: {
    label: 'Volume',
    dataKey: 'totalVolumeLb',
    isWeight: true,
    barMeaning:
      'Volume is weight × reps, added up over every set of every exercise. A bodyweight ' +
      'set adds nothing (there is no weight on it), and neither does a Time exercise (it has no reps).',
  },
  sets: {
    label: 'Sets',
    dataKey: 'totalSets',
    isWeight: false,
    barMeaning:
      'Every set you logged counts once, across every exercise, whatever the weight or ' +
      'the reps.',
  },
  reps: {
    label: 'Reps',
    dataKey: 'totalReps',
    isWeight: false,
    barMeaning:
      'Every rep you logged, across every exercise, added up. A Time exercise counts as ' +
      '0 reps. It is measured in seconds.',
  },
  time: {
    label: 'Time',
    title: 'Active time',
    dataKey: 'totalHoldSeconds',
    isWeight: false,
    unit: 'min',
    toChart: (seconds) => seconds / 60,
    formatValue: formatActiveTime,
    barMeaning:
      'Active time is the time recorded on your sets, added up: holds, carries, runs, ' +
      'rides and stretches. It never counts how long a workout was open, or rest between sets. Only ' +
      'sets that record a time add to it.',
  },
};

export const WEEKLY_METRIC_OPTIONS = Object.entries(WEEKLY_METRICS).map(([value, m]) => ({
  label: m.label,
  value,
}));

// Mirrors exerciseMetrics.js's metricSpec. Every read of WEEKLY_METRICS goes through this: an
// unrecognized metric used to fall back in the chart body but NOT in the tooltip, so a person
// whose persisted UI state predated this switcher rendered the chart fine and then blanked the
// whole page the moment they hovered it. See docs/incidents/2026-08-08-trends-hover-blank-page.md.
//
// The fallback tracks AppStateContext's `trendsWeeklyMetric` default, so an unreadable persisted
// value lands on the same bars a first-time visitor sees rather than a second, silent default.
export function weeklyMetricSpec(metric) {
  return WEEKLY_METRICS[metric] || WEEKLY_METRICS.workouts;
}

// The "?" sheet's heading. Most metrics are named by their pill; Time's pill is short for room, and its
// heading says what it is.
export function weeklyMetricTitle(spec) {
  return spec.title ?? spec.label;
}

// One period's, week's or month's number: `row` is any of them (utils/trendsPeriod.js).
export const metricValue = (spec, row) => Number(row?.[spec.dataKey]) || 0;

// The same number as the bars are drawn from: pounds in the household's unit, time in minutes.
export function chartValue(spec, row, unit) {
  const value = metricValue(spec, row);
  if (spec.isWeight) return fromLb(value, unit);
  return spec.toChart ? spec.toChart(value) : value;
}

// A number as { value, unit }: "7,840" "lb", "5" "workouts", "1 hr 12 min" with nothing after it.
export function metricParts(spec, value, unit) {
  if (spec.formatValue) return { value: value > 0 ? spec.formatValue(value) : '0 min', unit: '' };
  if (spec.isWeight) return { value: formatWhole(fromLb(value, unit)), unit };
  return { value: formatWhole(value), unit: countNoun(spec, value) };
}

export function metricReading(spec, value, unit) {
  const parts = metricParts(spec, value, unit);
  return parts.unit ? `${parts.value} ${parts.unit}` : parts.value;
}

// The same with no unit and never more than a few characters, for a fifth of a phone's width.
export function metricBrief(spec, value, unit) {
  if (spec.toChart) {
    const minutes = Math.round(spec.toChart(value));
    return minutes < 100 ? `${minutes} min` : `${Math.round(minutes / 60)} hr`;
  }
  return briefNumber(spec.isWeight ? fromLb(value, unit) : value);
}

// "9,840", "31k", "30.6M": a total where there is room for about five characters.
export function briefNumber(value) {
  const n = Math.round(value);
  if (n >= 999500) return `${(n / 1e6).toFixed(1).replace(/\.0$/, '')}M`;
  return n >= 10000 ? `${Math.round(n / 1000)}k` : formatWhole(n);
}

// Sets, reps and workouts are counts, named by lowercasing the option's label -- which would read as
// "1 workouts" on the single most common value here.
export function countNoun(spec, value) {
  const noun = spec.label.toLowerCase();
  return value === 1 ? noun.replace(/s$/, '') : noun;
}
