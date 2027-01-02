import { useEffect } from 'react';
import { useIsRestoring, useQueryClient } from '@tanstack/react-query';
import { queryKeys } from '../api/queryKeys';
import { useAppState } from '../context/AppStateContext';
import { useTimedPlay } from '../context/TimedPlayContext';
import { AUTOCLOSE_MS } from '../lib/runUnderWay';

// A routine nobody ended goes from Log once its workout has gone: by the server's own rule, eight hours after the last
// thing done (Nate, 2027-01-01). Left there, the next morning's set got its tick and was saved outside the routine.
// It ends when it was last touched, so its program's workout is done that day. Not one in the player: its review waits.
// This device's own clock and copy, so it is the same with and without a signal.
export function usePutAwayOldRuns() {
  const client = useQueryClient();
  const restoring = useIsRestoring();
  const { routinePlacesByPerson, stampRoutineRunEnded, endRoutineFor } = useAppState();
  const { ready, run: playing } = useTimedPlay();

  useEffect(() => {
    if (restoring || !ready) return undefined;
    function putAway() {
      for (const [personId, { run, movedAt }] of Object.entries(routinePlacesByPerson)) {
        if (playing?.people.some((p) => p.runKey === run.key)) continue;
        const live = client.getQueryData(queryKeys.liveSession(Number(personId)));
        const last = Math.max(...[run.startedAt, movedAt, live?.lastActivityAt].map((at) => new Date(at ?? 0).getTime() || 0));
        if (Date.now() - last <= AUTOCLOSE_MS) continue;
        // The stamp first and the end on the next pass: what ends it reads the run as it stood (AppStateContext).
        if (run.endedAt) endRoutineFor(personId, run.key);
        else stampRoutineRunEnded(personId, run.key, new Date(last).toISOString());
      }
    }
    putAway();
    const onVisible = () => document.visibilityState === 'visible' && putAway();
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [client, restoring, ready, playing, routinePlacesByPerson, stampRoutineRunEnded, endRoutineFor]);
}
