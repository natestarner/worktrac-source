import Card from '../shared/Card';
import PrBadge from '../shared/PrBadge';
import { IconChevronRight } from '../shared/icons';
import { formatDay } from '../../utils/dateRange';
import { formatRestTime, toLocalDateStr } from '../../utils/datetime';
import { formatDistance, formatDistanceNumber, formatPace, paceRecordName } from '../../utils/distance';
import { formatWhole } from '../../utils/formatSet';
import { displayWeight } from '../../utils/formulas';
import { dtoVolumeKind, formatVolume } from '../../utils/sessionVolume';
import { setWeight } from './exerciseChart';
import { briefNumber } from './weeklyMetrics';

// The exercise's bests, whatever the range above: all time, or on Free `period` ("last 90 days"), all that Free's
// History holds. The heading says which, so nobody reads a 90-day best as their best ever. A row opens the workout it
// was set in.
//
// Only the records that mean something for it (.claude/rules/trends.md, "Weight 0 and holds"): a column of zeros is
// worse than no column. Est. 1RM and heaviest weight are both here because they disagree: 185 lb x 8 estimates higher
// than a 225 lb single, so the set behind the estimate is named.
function rowsFor(progress, records, unit, style) {
  const lb = (value) => setWeight(value, unit);
  const volume = {
    glyph: 'sessionVolume',
    label: { seconds: 'Most time in a workout', reps: 'Most reps in a workout' }[records.volumeKind] ?? 'Most volume in a workout',
    value: formatVolume(records.bestSessionVolume.valueLb, dtoVolumeKind(records), unit),
    date: records.bestSessionVolume.date,
  };
  if (records.durationTracked) {
    const { longestHold, heaviestLoadHeld } = records;
    const { longestDistance, bestPace, distanceUnit } = progress;
    return [
      longestDistance && {
        glyph: 'longestDistance',
        label: 'Longest distance',
        value: formatDistance(longestDistance.distance, longestDistance.distanceUnit),
        detail: longestDistance.durationSeconds && formatRestTime(longestDistance.durationSeconds),
        date: toLocalDateStr(longestDistance.sessionStartedAt),
      },
      bestPace && {
        glyph: 'bestPace',
        label: paceRecordName(style),
        value: formatPace(bestPace, style, distanceUnit),
        detail: formatDistance(bestPace.distance, bestPace.distanceUnit),
        date: toLocalDateStr(bestPace.sessionStartedAt),
      },
      longestHold && {
        glyph: 'longestTime',
        label: 'Longest time',
        value: formatRestTime(longestHold.durationSeconds),
        detail: longestHold.weightLb > 0 && `at ${lb(longestHold.weightLb)}`,
        date: longestHold.date,
      },
      // Otherwise it only says the longest time again, at 0 lb.
      heaviestLoadHeld?.weightLb > 0 && {
        glyph: 'heaviest',
        label: 'Heaviest load held',
        value: lb(heaviestLoadHeld.valueLb),
        detail: formatRestTime(heaviestLoadHeld.durationSeconds),
        date: heaviestLoadHeld.date,
      },
      // A run is one long set, so its most time in a workout is its longest time.
      !longestDistance && volume,
    ].filter(Boolean);
  }
  const { leastHelp } = records;
  const mostReps = {
    label: 'Most reps in a set',
    value: `${records.mostReps.reps} ${records.mostReps.reps === 1 ? 'rep' : 'reps'}`,
    detail: records.mostReps.weightLb > 0 && `${leastHelp ? 'with' : 'at'} ${lb(records.mostReps.weightLb)}${leastHelp ? ' of help' : ''}`,
    date: records.mostReps.date,
  };
  // An assisted machine: less help is better, and there is no volume record (sessionVolume.js#canTakeVolumeRecord).
  if (leastHelp) {
    const none = leastHelp.weightLb === 0;
    return [
      {
        glyph: 'est1rm',
        label: 'Least help',
        value: none ? 'No help' : lb(leastHelp.weightLb),
        detail: `× ${leastHelp.reps}`,
        date: leastHelp.date,
      },
      mostReps,
    ];
  }
  if (records.bodyweightOnly) return [{ ...mostReps, glyph: 'est1rm' }, volume];
  return [
    records.bestEst1rm && {
      glyph: 'est1rm',
      label: 'Best est. 1RM',
      value: lb(records.bestEst1rm.valueLb),
      detail: `${lb(records.bestEst1rm.weightLb)} × ${records.bestEst1rm.reps}`,
      date: records.bestEst1rm.date,
    },
    {
      glyph: 'heaviest',
      label: 'Heaviest weight',
      value: lb(records.heaviestWeight.valueLb),
      detail: `× ${records.heaviestWeight.reps}`,
      date: records.heaviestWeight.date,
    },
    volume,
    {
      label: 'Best set volume',
      value: `${formatWhole(displayWeight(records.bestSetVolume.valueLb, unit))} ${unit}`,
      date: records.bestSetVolume.date,
    },
    mostReps,
  ].filter(Boolean);
}

// A few short runs come to 3.1 miles, not 3.
const distanceBrief = (n) => (n < 100 ? formatDistanceNumber(Math.round(n * 10) / 10) : briefNumber(n));

function totalsFor(progress, records, unit) {
  const time = { label: 'time', value: formatVolume(records.totalHoldSeconds, 'seconds', unit) };
  // Every set done, a missed lift too, as Trends' own total counts them: the records' count is only those that rank.
  const setCount = progress.setCount ?? records.totalSets;
  const sets = { label: setCount === 1 ? 'set' : 'sets', value: formatWhole(setCount) };
  const reps = { label: 'reps', value: formatWhole(records.totalReps) };
  const workouts = { label: progress.workoutCount === 1 ? 'workout' : 'workouts', value: formatWhole(progress.workoutCount) };
  if (progress.totalDistance > 0) return [workouts, { label: progress.distanceUnit, value: distanceBrief(progress.totalDistance) }, time];
  if (records.durationTracked) return [workouts, sets, time];
  if (records.bodyweightOnly) return [workouts, sets, reps];
  return [workouts, sets, reps, { label: `${unit} lifted`, value: briefNumber(displayWeight(records.totalVolumeLb, unit)) }];
}

export default function ExerciseRecords({ progress, records, unit, style, period = null, onOpenDates }) {
  if (!records || records.totalSets === 0) return null;
  return (
    <Card as="section" flush className="trends-list" data-testid="exercise-records">
      <div className="trends-card-head">
        <h2 className="trends-card-title">Records &middot; {period ?? 'all time'}</h2>
      </div>
      <ul className="trends-rows">
        {rowsFor(progress, records, unit, style).map((row) => (
          <li key={row.label}>
            <button
              type="button"
              className="trends-row trends-record pressable pressable-subtle"
              onClick={() => onOpenDates({ from: row.date, to: row.date })}
            >
              <span className="trends-record-glyph">{row.glyph && <PrBadge glyph={row.glyph} size={16} />}</span>
              <span className="trends-row-text">
                <span className="trends-record-label">{row.label}</span>{' '}
                <span className="trends-row-detail">{formatDay(row.date)}</span>
              </span>{' '}
              <span className="trends-record-value">
                {row.value} {row.detail && <small>{row.detail}</small>}
              </span>
              <IconChevronRight size={16} />
            </button>
          </li>
        ))}
      </ul>
      <dl className="trends-totals">
        {totalsFor(progress, records, unit).map(({ label, value }) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
    </Card>
  );
}
