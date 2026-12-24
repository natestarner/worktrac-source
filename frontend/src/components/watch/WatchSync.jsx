import { useCallback, useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useAppState } from '../../context/AppStateContext';
import { useAuth } from '../../context/AuthContext';
import { useUI } from '../../context/UIContext';
import { asksWhoIsDoingIt } from '../routines/asksWho';
import { useAccountAccess } from '../../hooks/useAccountAccess';
import { useExercises } from '../../hooks/useExercises';
import { useHistory } from '../../hooks/useHistory';
import { useLiveSession } from '../../hooks/useLiveSession';
import { useOutboxPending } from '../../hooks/useOutboxCount';
import { useRoutines } from '../../hooks/useRoutines';
import { useSessionEntries } from '../../hooks/useSessionEntries';
import { endWorkoutNow } from '../../lib/endWorkout';
import { forgetWatchSets, listenForWatch, openOnWatch, publishToWatch } from '../../lib/native';
import { END_ROUTINE_RUN_MUTATION_KEY, dispatchDurableWrite } from '../../lib/queryClient';
import { setWatchRunsWorkout } from '../../lib/watchRunning';
import { takeWatchSets } from '../../lib/watchSets';
import { isRestTimerExpired, resolveRestTargetSeconds } from '../../utils/restTarget';
import { WATCH_PLAN_VERSION, watchPerson } from '../../utils/watchPlan';
import { usePlayPeople } from '../timed/playPeople';

// Keeps the Apple Watch and this page in step (lib/native/watch.js). Mounted once, in AppShell, so only
// for someone signed in. On the web and on an iPad it renders nothing and reads nothing.
//
// Two directions: what the Watch did comes in as soon as the page runs, and the plan goes out whenever
// something in it changes. Not a connectivity branch: both are between this phone and its Watch, and a
// set taken here joins the same queue as one logged on this screen.
const FORGET_AFTER_MS = 2000;
const PUBLISH_AFTER_MS = 400;

export default function WatchSync() {
  const { account, user, people } = useAuth();
  const { canWritePerson } = useAccountAccess();
  const [installed, setInstalled] = useState(false);
  const login = `${account?.id}:${user?.id}`;
  const take = useTakeFromWatch(login);

  useEffect(() => listenForWatch((held) => {
    setInstalled(held.installed === true);
    setWatchRunsWorkout(held.running === true);
    take(held);
  }), [take]);

  if (!installed) return null;
  return <WatchPlan login={login} people={(people ?? []).filter((p) => canWritePerson(p.id))} account={account} unit={account?.defaultUnit || 'lb'} />;
}

function useTakeFromWatch(login) {
  const queryClient = useQueryClient();
  const { people } = useAuth();
  const { applyWatchRoutine, endRoutineFor, setRestTimer } = useAppState();
  const { startRestTimer, clearRestTimer } = useUI();
  const latest = useRef();
  latest.current = { people, applyWatchRoutine, endRoutineFor, setRestTimer, startRestTimer, clearRestTimer };

  return useCallback((held) => {
    if (held.login !== login) return; // another sign-in's: native keeps it for them
    const app = latest.current;

    const sets = held.sets ?? [];
    const taken = takeWatchSets(queryClient, sets);
    // Forgotten a moment later, once this page's queue is on disk (outboxPersistence.js writes it at
    // once, but doesn't say when). Killed in between, native offers them again, which is harmless.
    if (taken.length) setTimeout(() => forgetWatchSets(taken), FORGET_AFTER_MS);

    for (const routine of held.routines ?? []) {
      const { personId, run, ended } = routine;
      if (!ended) {
        app.applyWatchRoutine(routine);
        continue;
      }
      // With the time it ended on the Watch. AppStateContext's own watcher queues a second end when the
      // run leaves its slice, and the server keeps the first.
      dispatchDurableWrite(queryClient, END_ROUTINE_RUN_MUTATION_KEY, {
        personId, key: run.key, routineName: run.routineName ?? null, endedAt: new Date(ended).toISOString(),
      });
      app.endRoutineFor(personId, run.key);
    }

    // The rest that is still running, for whoever last logged on the Watch.
    const lastSet = {};
    for (const set of sets) if (!set.undone && !(set.loggedAt <= lastSet[set.personId])) lastSet[set.personId] = set.loggedAt;
    for (const [id, startedAt] of Object.entries(lastSet)) {
      const personId = Number(id);
      if (isRestTimerExpired(startedAt) || (held.finished ?? []).some((f) => f.personId === personId)) continue;
      const targetSeconds = resolveRestTargetSeconds({ person: app.people?.find((p) => p.id === personId) });
      app.startRestTimer(personId, targetSeconds, startedAt);
      app.setRestTimer({ personId, startedAt, targetSeconds });
    }

    for (const { personId, endedAt } of held.finished ?? []) {
      // They have logged a set since: ending now would end that workout.
      if (lastSet[personId] > endedAt) continue;
      endWorkoutNow(personId, {
        clearRestTimer: app.clearRestTimer,
        clearAppRestTimer: () => app.setRestTimer({ personId }),
        endedAt: new Date(endedAt).toISOString(),
      }, queryClient);
    }
    const others = [...(held.routines ?? []), ...(held.finished ?? [])].map((x) => x.key);
    if (others.length) forgetWatchSets(others);
  }, [login, queryClient]);
}

function WatchPlan({ login, people, account, unit }) {
  const { activePersonId, routinePlacesByPerson, restTimersByPerson } = useAppState();
  const queued = useOutboxPending();
  const asksWho = people.length > 1 && asksWhoIsDoingIt(account);
  const [parts, setParts] = useState({});
  const report = useCallback((id, part) => setParts((held) => ({ ...held, [id]: part })), []);

  const plan = {
    v: WATCH_PLAN_VERSION,
    unit,
    activePersonId,
    people: people.map((p) => parts[p.id] && { ...parts[p.id], resting: restTimersByPerson?.[p.id]?.startedAt ?? null }).filter(Boolean),
  };
  const sent = JSON.stringify([login, plan, !queued]);
  const latest = useRef();
  latest.current = { login, plan, maySend: !queued };

  useEffect(() => {
    const publish = () => {
      const { plan: current, ...rest } = latest.current;
      publishToWatch({ ...rest, plan: { ...current, at: Date.now() } });
    };
    const timer = setTimeout(publish, PUBLISH_AFTER_MS);
    // The page is about to freeze: say it now, not in a moment.
    const onHidden = () => document.visibilityState === 'hidden' && publish();
    document.addEventListener('visibilitychange', onHidden);
    return () => {
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', onHidden);
    };
  }, [sent]);

  // A routine started here opens Huddle on the Watch. Only a start: not a relaunch in the middle of one.
  const running = people.map((p) => routinePlacesByPerson?.[p.id]?.run?.key).filter(Boolean);
  const seen = useRef(null);
  const runs = running.join();
  useEffect(() => {
    const known = seen.current;
    seen.current = new Set(runs.split(','));
    if (known && runs && runs.split(',').some((key) => !known.has(key))) openOnWatch();
  }, [runs]);

  return people.map((person) => (
    <WatchPersonPart key={person.id} person={person} unit={unit} asksWho={asksWho} place={routinePlacesByPerson?.[person.id] ?? null} onPart={report} />
  ));
}

// One person's part, from the same hooks the screens read. Renders nothing.
function WatchPersonPart({ person, unit, asksWho, place, onPart }) {
  const colorOf = usePlayPeople();
  const { routines } = useRoutines(person.id);
  const { exercises } = useExercises();
  const { history, updatedAt } = useHistory(person.id, { fetch: false });
  const { session } = useLiveSession(person.id);
  const entries = useSessionEntries({
    personId: person.id,
    serverEntries: session?.id ? (history.find((s) => s.id === session.id)?.entries ?? []) : [],
    exercises: exercises ?? [],
    liveOnly: true,
    confirmedAfter: updatedAt ?? 0,
  });
  const part = JSON.stringify(watchPerson({
    person, unit, color: colorOf(person.id).color, active: place, routines, history, liveSessionId: session?.id ?? null,
    entries, exercises: exercises ?? [], asksWho,
  }));
  useEffect(() => onPart(person.id, JSON.parse(part)), [onPart, person.id, part]);
  return null;
}
