import { useMemo } from 'react';
import { useStatsFromHistory } from './useStatsFromHistory';
import { useViewerZone } from './useViewerZone';
import { useDistanceStyles } from './useDistanceStyles';
import { exerciseProgress, exercisesInPeriod, bestAtEachRepCount } from '../utils/exerciseProgress';
import { exerciseRecords, exercisesLogged } from '../utils/statsFromHistory';
import { ALL_WEEKS } from '../utils/trendsPeriod';

const RECENT_WORKOUTS = 3;

// One exercise's page on Trends, derived from the History this device holds, as useTrendsOverview derives the tab:
//
//   progress  its workouts in the range, its kind and its totals; null when it has no sets here
//   charted   whether any of its workouts, whatever the range, has a number for the chart
//   recent    its latest workouts, newest first, whatever the range, charted or not
//   records   its bests, whatever the range (on Free, all this device holds: the last 90 days)
//   repBests  the heaviest set at each rep count, or null
//   all       every exercise this person has logged, by name, for the picker: { exerciseId, exerciseName }
//   next      the one after it in Trends' list for this range, wrapping round; null when it is alone
export function useExerciseProgress(personId, exerciseId, weeks) {
  const stats = useStatsFromHistory(personId);
  const styles = useDistanceStyles();
  const zone = useViewerZone();
  const { digests } = stats;
  const ready = stats.status === 'ready';
  const windowStart = stats.historyWindow?.windowStart ?? null;
  const style = styles.get(exerciseId) ?? null;
  // Stands in for Date.now(): the range only moves with the calendar date.
  const day = new Date().toDateString();

  /* eslint-disable react-hooks/exhaustive-deps */
  const progress = useMemo(
    () =>
      ready ? exerciseProgress(digests, exerciseId, { weeks, zone, now: Date.now(), windowStart, style }) : null,
    [ready, digests, exerciseId, weeks, windowStart, style, zone, day],
  );
  const everything = useMemo(
    () =>
      ready && weeks !== ALL_WEEKS ? exerciseProgress(digests, exerciseId, { weeks: ALL_WEEKS, zone, now: Date.now(), windowStart, style }) : progress,
    [ready, digests, exerciseId, weeks, windowStart, style, zone, day, progress],
  );
  const recent = useMemo(() => (everything?.done ?? []).slice(-RECENT_WORKOUTS).reverse(), [everything]);
  const inPeriod = useMemo(
    () => (ready ? exercisesInPeriod(digests, { weeks, zone, now: Date.now(), windowStart, styles }) : []),
    [ready, digests, weeks, windowStart, styles, zone, day],
  );
  /* eslint-enable react-hooks/exhaustive-deps */
  const records = useMemo(
    () => (ready ? exerciseRecords(digests, exerciseId, { zone }) : null),
    [ready, digests, exerciseId, zone],
  );
  const repBests = useMemo(() => (ready ? bestAtEachRepCount(digests, exerciseId) : null), [ready, digests, exerciseId]);
  const all = useMemo(() => (ready ? exercisesLogged(digests) : []), [ready, digests]);

  const at = inPeriod.findIndex((e) => e.exerciseId === exerciseId);
  const following = inPeriod[(at + 1) % inPeriod.length];
  return {
    progress,
    charted: (everything?.points.length ?? 0) > 0,
    recent,
    records,
    repBests,
    all,
    next: following && following.exerciseId !== exerciseId ? following : null,
    style,
    loading: stats.status === 'loading',
    unavailable: stats.status === 'unavailable',
    isFetching: stats.isFetching,
    updatedAt: stats.updatedAt,
  };
}
