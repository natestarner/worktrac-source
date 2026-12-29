import { useMemo } from 'react';
import { useStatsFromHistory } from './useStatsFromHistory';
import { useViewerZone } from './useViewerZone';
import { useDistanceStyles } from './useDistanceStyles';
import { useRoutines } from './useRoutines';
import { routineExercises, routinesDone, routinesInPeriod } from '../utils/routineTrends';
import { trendsPeriod } from '../utils/trendsPeriod';

// One routine's page on Trends, derived from the History this device holds, as useExerciseProgress derives an exercise's:
//
//   routine    as it is now, null when it isn't on this person's list; `listed` says whether that list is here at all
//   done       the routine and every time it was done (utils/routineTrends.js), null when History has none
//   inPeriod   its times in the range, newest first
//   period     its own totals and bars for the range (utils/trendsPeriod.js)
//   exercises  how each exercise went in it, in the range
//   others     every routine done in the range, to change to another
export function useRoutineTrends(personId, routineId, weeks) {
  const stats = useStatsFromHistory(personId);
  const styles = useDistanceStyles();
  const { everyRoutine: mine, loading: listing, unavailable: unlisted } = useRoutines(personId);
  const zone = useViewerZone();
  const { digests, history, live } = stats;
  const ready = stats.status === 'ready';
  const windowStart = stats.historyWindow?.windowStart ?? null;
  // Stands in for Date.now(): the range only moves with the calendar date.
  const day = new Date().toDateString();

  const all = useMemo(() => (ready ? routinesDone(history, { live, routines: mine }) : null), [ready, history, live, mine]);
  const done = all?.get(routineId) ?? null;
  /* eslint-disable react-hooks/exhaustive-deps */
  const derived = useMemo(() => {
    if (!all) return { period: null, exercises: [], others: [] };
    const range = { weeks, zone, now: Date.now(), windowStart };
    return {
      period: done && trendsPeriod(done.digests, range),
      exercises: done ? routineExercises(done, { ...range, styles }) : [],
      others: routinesInPeriod(all, trendsPeriod(digests, range), range),
    };
  }, [all, done, digests, weeks, windowStart, styles, zone, day]);
  /* eslint-enable react-hooks/exhaustive-deps */

  return {
    ...derived,
    routine: mine.find((r) => r.id === routineId) ?? null,
    listed: !listing && !unlisted,
    done,
    inPeriod: derived.others.find((r) => r.routineId === routineId)?.inPeriod ?? [],
    styles,
    loading: stats.status === 'loading' || (listing && !done),
    unavailable: stats.status === 'unavailable',
    isFetching: stats.isFetching,
    updatedAt: stats.updatedAt,
  };
}
