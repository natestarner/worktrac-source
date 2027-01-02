import { useMemo } from 'react';
import { historyDigests } from '../utils/statsFromHistory';
import { useHistoryWithSavedSets } from './useHistoryWithSavedSets';
import { usePrograms } from './usePrograms';
import { useRoutines } from './useRoutines';
import { useSessionRecap } from './useSessionRecap';
import { LIVE_WORKOUT_ID, useStatsFromHistory } from './useStatsFromHistory';
import { useViewerZone } from './useViewerZone';
import { sessionElapsedMs, sessionRecapTiles } from '../utils/sessionRecap';
import { workoutHeadline } from '../utils/workoutHeadline';
import { numbersToBeat } from '../utils/numbersToBeat';
import { plannedExercises } from '../utils/programNumbers';
import { flattenHistory } from '../lib/historySync';
import { useStepperIncrements } from './useStepperIncrements';

// The workout's card, read from the workout while it is still live: its numbers (useSessionRecap) and the one
// true thing worth saying about it (workoutHeadline, over the PRs board's and Trends' own fold). The end sheet
// reads it while it asks and captures it at the End tap; an End that came from the Apple Watch captures the
// same card the moment before it ends the workout here (components/watch/WatchFinish.jsx). One reading, so the
// card is the same wherever the End came from (Nate, 2026-12-29).
//
// `sessionId`: the workout's id, null while it has none. `now`: the moment the headline is judged against.
// `endedAt`: when it ended somewhere else (ms), so its length isn't counted to the moment this phone heard.
// `startedBy`: a start earlier than the workout's own that is known here, such as a timed routine's on the Watch,
// whose workout this page first hears of at its first saved set.
// `unsaved`: sets a timed routine's finish is about to save (useSessionEntries.js).
export function useWorkoutCard(personId, { sessionId = null, now, endedAt = null, startedBy = null, unsaved } = {}) {
  const recap = useSessionRecap(personId, { unsaved });
  // The PRs board's and Trends' own fold, with this workout still live in it.
  const held = useStatsFromHistory(personId, { unsaved });
  // And the workouts finished before it that still wait on this phone, which History, PRs and Trends leave out until
  // they are saved: without them a lighter workout was "A new best", and each one "Your first workout".
  const { history: saved, historyWithSaved } = useHistoryWithSavedSets(personId, null, sessionId);
  const stats = useMemo(
    () => (historyWithSaved === saved ? held : { ...held, history: historyWithSaved, digests: historyDigests(historyWithSaved, { live: held.live }) }),
    // `held` is new on every render; these are what it is made of.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [held.digests, held.live, held.status, held.historyWindow, saved, historyWithSaved],
  );
  const { weightIncrement } = useStepperIncrements(personId);
  const zone = useViewerZone();
  const { exerciseCount, setCount } = recap;
  const startedAt = earlier(recap.startedAt, startedBy);
  // Null whenever there is nothing worth reporting: then there is no card at all.
  const tiles = sessionRecapTiles({ exerciseCount, setCount, elapsedMs: sessionElapsedMs(startedAt, endedAt ?? undefined) });
  // The workout's trend points carry its id, or LIVE_WORKOUT_ID while it has none -- the same id
  // the fold gave it.
  const workoutId = sessionId ?? LIVE_WORKOUT_ID;
  const hasSets = tiles != null;
  const headline = useMemo(
    () =>
      hasSets
        ? workoutHeadline(stats.digests, {
            workoutId,
            ready: stats.status === 'ready',
            zone,
            now,
            windowStart: stats.historyWindow?.windowStart ?? null,
            hiddenSessions: stats.historyWindow?.hiddenSessions ?? 0,
          })
        : null,
    [hasSets, stats.digests, stats.status, stats.historyWindow, workoutId, zone, now],
  );
  const { active } = usePrograms(personId);
  const { everyRoutine } = useRoutines(personId);
  const planned = useMemo(() => plannedExercises(active, everyRoutine), [active, everyRoutine]);
  const toBeat = useMemo(
    () => (hasSets && stats.status === 'ready' ? numbersToBeat(flattenHistory(stats.history), { live: stats.live, workoutId, weightIncrement, planned, hiddenSessions: stats.historyWindow?.hiddenSessions ?? 0 }) : null),
    [hasSets, planned, stats.history, stats.live, stats.status, stats.historyWindow, workoutId, weightIncrement],
  );
  return { recap, stats, tiles, headline, toBeat, workoutId, hasSets };
}

function earlier(startedAt, other) {
  if (!startedAt || !other) return startedAt ?? null;
  return Date.parse(other) < Date.parse(startedAt) ? other : startedAt;
}
