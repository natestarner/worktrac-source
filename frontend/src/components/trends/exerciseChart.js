import { displayWeight, fromLb } from '../../utils/formulas';
import { formatDistanceNumber } from '../../utils/distance';
import { formatRestTime } from '../../utils/datetime';
import { formatDecimal, formatWhole } from '../../utils/formatSet';
import { metricOptions } from './exerciseMetrics';
import { briefNumber } from './weeklyMetrics';

// How one exercise's points (utils/exerciseProgress.js) become a line: for each view its kind offers, the number
// to plot, how to say it, and which way is better. The names are exerciseMetrics.js's.

const seconds = (n) => ({ value: formatRestTime(Math.round(n)), unit: '' });
const tenth = (n) => Math.round(n * 10) / 10;

// A step a clock reads well on: 15 or 30 seconds, then whole minutes.
const clock = (key, step) => ({
  plot: (p) => p[key],
  say: seconds,
  tick: (n) => formatRestTime(Math.round(n)),
  fromZero: true,
  step,
  words: ['longer', 'shorter'],
});

// A workout with nothing on the bar is left off a loaded exercise's weight views. One with some sets loaded and some
// not is on them, for the loaded ones.
const pounds = (key, unit, { whole = false } = {}) => ({
  plot: (p) => (p[key] > 0 ? fromLb(p[key], unit) : null),
  say: (n) => ({ value: whole ? formatWhole(n) : formatDecimal(tenth(n)), unit }),
  // For its tile, a fifth of a phone's width.
  brief: (n) => (n >= 100000 ? briefNumber(n) : null),
  tick: (n) => (n >= 1000 ? `${tenth(n / 1000)}k` : String(n)),
  fromZero: whole,
  words: ['more', 'less'],
});

const reps = (key) => ({
  plot: (p) => p[key],
  say: (n) => ({ value: formatWhole(n), unit: n === 1 ? 'rep' : 'reps' }),
  tick: String,
  fromZero: true,
  words: ['more', 'fewer'],
});

function views({ kind, distanceUnit }, unit, style) {
  if (kind === 'time') return { longestTime: clock('bestHoldSeconds', 15), totalTime: clock('totalHoldSeconds', 30) };
  if (kind === 'reps') return { est1rm: reps('reps'), totalReps: reps('totalReps') };
  if (kind === 'assisted') {
    return {
      est1rm: {
        plot: (p) => fromLb(p.weightLb, unit),
        say: (n) => ({ value: formatDecimal(tenth(n)), unit }),
        tick: String,
        // Turned over like a pace, so up is always better.
        lowIsBetter: true,
        words: ['less', 'more'],
      },
      totalReps: reps('totalReps'),
    };
  }
  if (kind !== 'distance') {
    return {
      est1rm: pounds('loadedEst1rmLb', unit),
      heaviest: pounds('heaviestWeightLb', unit),
      sessionVolume: pounds('sessionVolume', unit, { whole: true }),
      bestSetVolume: pounds('bestSetVolumeLb', unit, { whole: true }),
      totalReps: reps('totalReps'),
    };
  }
  const speed = style === 'speed';
  const paceUnit = style === 'split' ? '/500 m' : `/${distanceUnit === 'm' ? 'mi' : distanceUnit}`;
  return {
    longestDistance: {
      plot: (p) => p.distance,
      say: (n) => ({ value: formatDistanceNumber(n), unit: distanceUnit }),
      tick: (n) => (n >= 1000 ? `${tenth(n / 1000)}k` : String(n)),
      fromZero: true,
      words: ['farther', 'shorter'],
    },
    bestPace: {
      plot: (p) => p.pace,
      say: (n) =>
        speed
          ? { value: n.toFixed(1), unit: distanceUnit === 'km' ? 'km/h' : 'mph' }
          : { value: formatRestTime(Math.round(n)), unit: paceUnit },
      tick: speed ? String : (n) => formatRestTime(Math.round(n)),
      step: speed ? undefined : 15,
      // Less time for the same distance is better, so the axis is turned over: up is always faster.
      lowIsBetter: !speed,
      words: ['faster', 'slower'],
    },
    totalTime: clock('totalHoldSeconds', 300),
  };
}

// [{ value, label, title, plot, say, tick, … }], the headline first. `style` is distance.js#distanceStyleOf's.
export function exerciseViews(progress, unit, style) {
  const all = views(progress, unit, style);
  return metricOptions(progress.kind).map((option) => {
    const view = { ...option, ...all[option.value] };
    if (style === 'speed' && option.value === 'bestPace') return { ...view, label: 'Speed', title: 'best speed' };
    return view;
  });
}

export const sayText = (view, n) => {
  const { value, unit } = view.say(n);
  return unit ? `${value} ${unit}` : value;
};

// The change between two numbers: { better, text } as "10 lb more", or null when it reads as none.
export function changeWords(view, from, to) {
  const { value, unit } = view.say(Math.abs(to - from));
  if (view.say(to).value === view.say(from).value || /^[0:.]+$/.test(value)) return null;
  const up = to > from;
  const better = view.lowIsBetter ? !up : up;
  // "0:20 faster", never "0:20 /mi faster".
  const amount = unit && !unit.startsWith('/') ? `${value} ${unit}` : value;
  return { better, text: `${amount} ${view.words[better ? 0 : 1]}` };
}

// A value axis of three to five round ticks around the line. Counts, times and totals start at zero; a weight or
// a pace doesn't, or five months of getting stronger would be drawn as a flat line.
export function valueAxis(values, { fromZero = false, step: least } = {}) {
  let low = fromZero ? 0 : Math.min(...values);
  let high = Math.max(...values);
  if (high === low) {
    const room = least ?? Math.max(1, Math.round(high * 0.05));
    high += room;
    if (!fromZero) low = Math.max(0, low - room);
  }
  const span = high - low;
  let step = least;
  if (step) {
    while (span / step > 4) step *= 2;
  } else {
    const power = 10 ** Math.floor(Math.log10(span / 3));
    step = [1, 2, 2.5, 5, 10].map((n) => n * power).find((n) => span / n <= 4);
    if (step < 1 && span >= 3) step = 1;
  }
  const bottom = Math.floor(low / step) * step;
  const top = Math.ceil(high / step) * step;
  const ticks = [];
  for (let t = bottom; t <= top + step / 1000; t += step) ticks.push(Math.round(t * 1000) / 1000);
  return { bottom, top, ticks };
}

// Done more often than the line shows, it says which ones the line is made of: a pull-up done four times and once with
// weight on has one point.
export const onTheLine = (progress) =>
  progress.workoutCount > 1 ? ({ weight: ' with weight', distance: ' with a distance', time: ' with a time' }[progress.kind] ?? ' to compare') : '';

// What a line in the list says about it: how the headline changed over the period.
export function headline(progress, unit, style) {
  const [view] = exerciseViews(progress, unit, style);
  const series = progress.points.map(view.plot).filter((n) => n != null);
  if (series.length < 2) return { series, text: `One workout${onTheLine(progress)} so far`, note: true };
  const change = changeWords(view, series[0], series[series.length - 1]);
  if (!change) return { series, text: 'No change', detail: sayText(view, series[series.length - 1]) };
  const moved = Math.abs(series[series.length - 1] - series[0]);
  // An estimate's tenths are noise in a list; its page has them.
  const { value, unit: said } = view.say(progress.kind === 'weight' && moved >= 1 ? Math.round(moved) : moved);
  return {
    series,
    text: `${change.better !== !!view.lowIsBetter ? '+' : '−'}${value}${said ? ` ${said}` : ''}`,
    better: change.better,
    detail: { weight: 'est. 1RM', reps: 'in a set', assisted: 'help', time: 'longest time', distance: 'farthest' }[progress.kind],
  };
}

export const setWeight = (lb, unit) => `${formatDecimal(displayWeight(lb, unit))} ${unit}`;
