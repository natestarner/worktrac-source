import { useEffect, useMemo, useRef } from 'react';
import { useAppState } from '../context/AppStateContext';
import { useAuth } from '../context/AuthContext';
import { useTimedPlay } from '../context/TimedPlayContext';
import { useUI } from '../context/UIContext';
import { LOG_PATH } from '../components/log/searchRoute';
import { restContent, routineCards, routineCardsAhead, routineContent } from '../components/timed/liveActivityContent';
import { usePlayPeople } from '../components/timed/playPeople';
import { endLiveActivity, setLiveActivityCards, showLiveActivity } from '../lib/native';
import { isRestTimerExpired } from '../utils/restTarget';

// Keeps the Lock Screen card (lib/native/liveActivity.js) saying what the app's bottom bar says.
// Mounted once, in AppShell, so signing out takes the card down with it. A no-op on the web.
//
// One card at a time, chosen as SessionBar chooses its bar: a routine playing or waiting for its review
// comes first, since the player is the one clock while it plays; otherwise whoever is resting.
//
// It sends on every CHANGE, hidden or not. iOS usually freezes the page when the phone locks, so what
// was sent last has to stay right by itself (`staleAt`), and a routine's coming steps go along with it
// for the native side to apply. Whenever the page does run, the card follows it.
// Not a connectivity branch: a Live Activity is local to the phone and needs no network.
export function useLiveActivity() {
  const { restTimers } = useUI();
  const { people } = useAuth();
  const { lastLogPath, restTimersByPerson } = useAppState();
  const { run, ready, following } = useTimedPlay();
  const personOf = usePlayPeople();

  const options = { nameOf: (id) => personOf(id).name, following };
  const content = run
    ? routineContent(run, options)
    : restContent(restTimers, {
        personOf,
        now: Date.now(),
        path: lastLogPath || LOG_PATH,
        enabled: (id) => (people ?? []).find((p) => String(p.id) === String(id))?.restTimerEnabled !== false,
        restingAlone: (people ?? []).length < 2,
      });
  const ahead = run ? routineCardsAhead(run, options) : [];
  const sent = content ? JSON.stringify([content, ahead]) : null;
  const latest = useRef([]);
  latest.current = [content, ahead];

  // A relaunch mid-rest: AppShell puts the saved timers back just after this first runs. Ending the card
  // in between would take it off the Lock Screen and put a new one up.
  const resuming = Object.entries(restTimersByPerson ?? {}).some(
    ([id, saved]) => !restTimers?.[id] && !isRestTimerExpired(saved?.startedAt),
  );
  const settled = useRef(false);

  useEffect(() => {
    if (!ready) return;
    const first = !settled.current;
    settled.current = true;
    if (sent) showLiveActivity(...latest.current);
    else if (!(first && resuming)) endLiveActivity();
    // `resuming` only matters on the first pass, and is read, not watched.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, sent]);

  useEffect(() => () => void endLiveActivity(), []);

  // The card of every part of the routine, for a tap on the Apple Watch that comes while this page is frozen.
  // The same text until the routine or this phone's last tap changes, so it crosses over that often.
  const cards = useMemo(() => {
    const all = routineCards(run, { following });
    return all ? JSON.stringify(all) : null;
  }, [run, following]);
  useEffect(() => {
    if (ready) setLiveActivityCards(cards);
  }, [ready, cards]);
}
