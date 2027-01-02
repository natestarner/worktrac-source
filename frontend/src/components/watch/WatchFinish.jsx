import { useEffect, useRef } from 'react';
import { useIsFetching, useQueryClient } from '@tanstack/react-query';
import { queryKeys } from '../../api/queryKeys';
import { useAppState } from '../../context/AppStateContext';
import { useUI } from '../../context/UIContext';
import { useLiveSession } from '../../hooks/useLiveSession';
import { useWorkoutCard } from '../../hooks/useWorkoutCard';
import { endWorkoutNow } from '../../lib/endWorkout';
import { forgetWatchSets } from '../../lib/native';
import { noteWorkoutEnded } from '../../lib/reviewPrompt';
import { useExerciseScreen } from '../log/useExerciseScreen';
import { useProgramAfter } from '../programs/useProgramAfter';

// A workout finished on the Apple Watch ends here, and the iPhone shows the card an End on the iPhone shows:
// "It shouldn't matter where that finish or done tap came from" (Nate, 2026-12-29). No exceptions and no words
// of its own. With the iPhone locked this runs when Huddle is next opened, so that is when the card shows.
//
// ## The card is read first, then the workout ends
//
// The card's numbers come from the workout while it is live (useWorkoutCard, as the end sheet reads them): after
// the End a recount finds an empty workout. So this reads, captures, and only then ends, with the time it ended
// on the Watch.
//
// What the page knows may be behind. Locked, the iPhone's native half saved the Watch's sets itself, and the page
// hears of them only as caches to read again (lib/watchSets.js). So the reading waits until the workout and
// History are no longer being read (QUIET_MS of nothing), and never longer than WAIT_AT_MOST_MS: then it ends
// with what is here. Offline nothing is being read, the sets are in this page's own queue, and the card counts
// those. Not a connectivity branch: it asks whether a read is under way, never whether there is a connection.
//
// ## Nothing is lost while it waits
//
// Native keeps the finish until `forgetWatchSets` names it, which happens here, after the End is queued. Closed
// in between, Huddle is offered it again at the next opening (WatchSync.jsx).
//
// `finish`: { key, personId, endedAt (ms), run }. `run` is the routine that ended with it, when it had sets.
const QUIET_MS = 400;
const WAIT_AT_MOST_MS = 4000;

export default function WatchFinish({ finish, onDone }) {
  const { key, personId, endedAt, run = null } = finish;
  const queryClient = useQueryClient();
  const { clearRestTimer, endSheet, setEndSheet } = useUI();
  const { activePersonId, setRestTimer, forgetDraft } = useAppState();
  const { closeExercise } = useExerciseScreen();
  const { session } = useLiveSession(personId);
  const card = useWorkoutCard(personId, { sessionId: session?.id ?? null, now: endedAt, endedAt, startedBy: run?.startedBy ?? null });
  // The program this workout is one of, for its card, as in the end sheet.
  const program = useProgramAfter(personId, run?.program && card.hasSets ? run : null, card.stats);
  const reading = useIsFetching({ queryKey: queryKeys.liveSession(personId) }) + useIsFetching({ queryKey: queryKeys.history(personId) });

  const latest = useRef();
  latest.current = { card, program, endSheet, activePersonId, clearRestTimer, setRestTimer, forgetDraft, setEndSheet, closeExercise, onDone };
  const ended = useRef(false);
  const end = useRef();
  end.current = () => {
    if (ended.current) return;
    ended.current = true;
    const now = latest.current;
    // Captured first, while the workout is still live in every cache it is read from.
    const { tiles, headline, toBeat, recap } = now.card;
    endWorkoutNow(personId, {
      clearRestTimer: now.clearRestTimer,
      clearAppRestTimer: () => now.setRestTimer({ personId }),
      endedAt: new Date(endedAt).toISOString(),
    }, queryClient);
    now.forgetDraft(personId);
    forgetWatchSets([key]);
    // Counted as an End here is (EndWorkoutSheet): the rating ask waits for the card to close (SessionBar).
    const reviewDue = noteWorkoutEnded({ setCount: recap.setCount });
    // Ending a workout returns this person to their Log page, as an End here does.
    if (personId === now.activePersonId) now.closeExercise();
    // An empty workout has no card, and nothing is said. A sheet already showing what somebody else ended stays.
    const free = !now.endSheet || (!now.endSheet.ended && now.endSheet.personId === personId);
    if (tiles && free) now.setEndSheet({ personId, ended: true, done: { tiles, headline, toBeat, program: now.program, reviewDue, at: endedAt } });
    now.onDone(key);
  };

  useEffect(() => {
    const longest = setTimeout(() => end.current(), WAIT_AT_MOST_MS);
    return () => clearTimeout(longest);
  }, []);
  useEffect(() => {
    if (reading) return undefined;
    const quiet = setTimeout(() => end.current(), QUIET_MS);
    return () => clearTimeout(quiet);
  }, [reading]);

  return null;
}
