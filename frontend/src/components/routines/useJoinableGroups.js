import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { listLiveRoutineGroups } from '../../api/routineGroups';
import { queryKeys } from '../../api/queryKeys';
import { useTimedPlay } from '../../context/TimedPlayContext';

// Family routines running right now on someone else's phone, which this login could join on this one
// (phase 6), by routine id. The one reader of the live list: the Routines tab puts Join on the
// routine's row, and the Log page puts it above "Start a routine" (Duet, 2026-12-18, F4: an invited
// Max opening his Log page saw only Start on the routine his dad was running).
//
// Asked while a screen that shows it is up, every 15s. A live read only: offline, or before it
// answers, there is nothing to join and no button, because following needs the starter's phone to be
// reachable anyway (resilience.md's register, "Following a family routine"). A routine already in this
// phone's player for the person on screen is left out: the way back to it is the player.
export function useJoinableGroups({ enabled, personId }) {
  const liveGroups = useQuery({
    queryKey: queryKeys.liveRoutineGroups(),
    queryFn: listLiveRoutineGroups,
    enabled,
    refetchInterval: 15_000,
    staleTime: 0,
    gcTime: 0,
    retry: false,
  });
  const timedPlay = useTimedPlay();
  const playingRoutineId = timedPlay.run != null && timedPlay.includes(personId) ? String(timedPlay.run.routineId) : null;
  return useMemo(() => {
    const map = new Map();
    const left = new Set();
    // Only while the list is answering: a paused read (offline, or Offline mode) keeps its last answer,
    // which showed Join for a run that had since ended (Duet, Dec 17).
    if (!enabled || liveGroups.fetchStatus === 'paused' || liveGroups.isError) return map;
    for (const g of liveGroups.data ?? []) {
      const id = String(g.routineId);
      // One run for each routine, the newest, which the server lists first: an older one can be a phone closed mid-routine.
      if (g.startedByYou || id === playingRoutineId || map.has(id) || left.has(id)) continue;
      // They were in it and left: joining again saved what they had just saved a second time (Duet, 2027-01-02, D4).
      // Nor is an older run of it offered in its place. An older server doesn't say who left.
      if (g.leftPersonIds?.some((p) => String(p) === String(personId))) left.add(id);
      else map.set(id, g);
    }
    return map;
  }, [enabled, liveGroups.data, liveGroups.fetchStatus, liveGroups.isError, playingRoutineId, personId]);
}
