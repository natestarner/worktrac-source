import { useMemo } from 'react';
import { useStatsFromHistory } from './useStatsFromHistory';
import { useViewerZone } from './useViewerZone';
import { useDistanceStyles } from './useDistanceStyles';
import { useExercises } from './useExercises';
import { useRoutines } from './useRoutines';
import { exercisesInPeriod } from '../utils/exerciseProgress';
import { muscleSets as countMuscleSets } from '../utils/muscleSets';
import { routinesDone, routinesInPeriod, withProgramCopies } from '../utils/routineTrends';
import { trendsOverview } from '../utils/statsFromHistory';
import { trendsPeriod } from '../utils/trendsPeriod';
import { worthALook } from '../utils/worthALook';

// Everything on Trends, derived from the History this device holds (useStatsFromHistory), in the viewer's zone.
// Recomputed per range and per calendar day (today, the current week and the ranges move at midnight), never
// fetched.
//
//   overview    the same answer GET /trends/overview gives: the streak, the calendar, whether anything is logged
//   period      the range picked, its totals, the time before it and the bars (utils/trendsPeriod.js)
//   exercises   each exercise done in the range, with its line (utils/exerciseProgress.js)
//   routines    each routine done in the range (utils/routineTrends.js)
//   muscleSets  the muscle map, with each exercise's muscles from the catalog -- null when either is missing,
//               never "no muscles worked"
//   notices     "Worth a look" (utils/worthALook.js), which ignores the range
//
// All are null until History is on this device. isPaused / isError are History's, so a device that has never
// held it, offline, is told so rather than shown a skeleton forever (TrendsTab).
export function useTrendsOverview(personId, weeks) {
  const stats = useStatsFromHistory(personId);
  const { exercises: catalog } = useExercises();
  const styles = useDistanceStyles();
  const { everyRoutine: mine } = useRoutines(personId);
  const zone = useViewerZone();
  const { digests, history, live } = stats;
  const ready = stats.status === 'ready';
  const hiddenSessions = stats.historyWindow?.hiddenSessions ?? 0;
  const windowStart = stats.historyWindow?.windowStart ?? null;
  // Stands in for Date.now() below: every one of these only changes with the calendar date.
  const day = new Date().toDateString();

  /* eslint-disable react-hooks/exhaustive-deps */
  const inRange = useMemo(() => {
    if (!ready) return { overview: null, period: null, exercises: null };
    const range = { weeks, zone, now: Date.now(), windowStart };
    return {
      overview: trendsOverview(digests, { ...range, hiddenSessions }),
      period: trendsPeriod(digests, range),
      exercises: exercisesInPeriod(digests, { ...range, styles }),
    };
  }, [ready, digests, weeks, hiddenSessions, windowStart, styles, zone, day]);
  const done = useMemo(() => (ready ? withProgramCopies(routinesDone(history, { live, routines: mine }), mine) : null), [ready, history, live, mine]);
  const { period } = inRange;
  const routines = useMemo(
    () => (done && period ? routinesInPeriod(done, period, { weeks, zone, now: Date.now() }) : null),
    [done, period, weeks, zone, day],
  );
  const muscleSets = useMemo(
    () => (ready ? countMuscleSets(digests, catalog, { weeks, zone, now: Date.now() }) : null),
    [ready, digests, catalog, weeks, zone, day],
  );
  const notices = useMemo(
    () => (ready ? worthALook(digests, catalog, { zone, now: Date.now(), windowStart }) : null),
    [ready, digests, catalog, windowStart, zone, day],
  );
  /* eslint-enable react-hooks/exhaustive-deps */

  return {
    ...inRange,
    routines,
    muscleSets,
    notices,
    digests,
    loading: stats.status === 'loading',
    isFetching: stats.isFetching,
    isPaused: stats.isPaused,
    isError: stats.isError,
    updatedAt: stats.updatedAt,
    refetch: stats.refetch,
  };
}
