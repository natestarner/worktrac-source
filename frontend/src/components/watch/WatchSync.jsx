import { useCallback, useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useAppState } from '../../context/AppStateContext';
import { useAuth } from '../../context/AuthContext';
import { useTimedPlay } from '../../context/TimedPlayContext';
import { useUI } from '../../context/UIContext';
import { asksWhoIsDoingIt } from '../routines/asksWho';
import { useAccountAccess } from '../../hooks/useAccountAccess';
import { useExercises } from '../../hooks/useExercises';
import { useHistory } from '../../hooks/useHistory';
import { useLiveSession } from '../../hooks/useLiveSession';
import { useOutboxPending } from '../../hooks/useOutboxCount';
import { usePersonExercises } from '../../hooks/usePersonExercises';
import { useRoutines } from '../../hooks/useRoutines';
import { useSessionEntries } from '../../hooks/useSessionEntries';
import { endWorkoutNow } from '../../lib/endWorkout';
import { forgetWatchSets, listenForWatch, openOnWatch, publishToWatch } from '../../lib/native';
import { END_ROUTINE_RUN_MUTATION_KEY, dispatchDurableWrite } from '../../lib/queryClient';
import { setWatchRunsWorkout } from '../../lib/watchRunning';
import { takeWatchSets, watchTempId } from '../../lib/watchSets';
import { EARLY_ACCESS, hasEarlyAccess } from '../../utils/earlyAccess';
import { isRestTimerExpired, resolveRestTargetSeconds } from '../../utils/restTarget';
import { routineAsDone } from '../../utils/stepAlternatives';
import { WATCH_PLAN_VERSION, watchExercises, watchPerson } from '../../utils/watchPlan';
import { isTheirsAlone, watchTimed } from '../../utils/watchTimed';
import { starterExercises } from '../log/starterExercises';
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
  const { applyWatchRoutine, applyWatchRoutineSets, endRoutineFor, setRestTimer, watchRunsByPerson } = useAppState();
  const timedPlay = useTimedPlay();
  const { startRestTimer, clearRestTimer } = useUI();
  const latest = useRef();
  latest.current = { people, applyWatchRoutine, applyWatchRoutineSets, endRoutineFor, setRestTimer, startRestTimer, clearRestTimer, watchRunsByPerson, timedPlay };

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
        // A run this page has had before and no longer has was ended here: only a new one opens the player.
        const isNew = routine.startedOnWatch && !(app.watchRunsByPerson?.[personId] ?? []).includes(run.key);
        app.applyWatchRoutine(routine);
        if (routine.timed) app.timedPlay.takeFromWatch({ personId, run, state: routine.timed, isNew });
        continue;
      }
      // With the time it ended on the Watch. AppStateContext's own watcher queues a second end when the
      // run leaves its slice, and the server keeps the first.
      dispatchDurableWrite(queryClient, END_ROUTINE_RUN_MUTATION_KEY, {
        personId, key: run.key, routineName: run.routineName ?? null, endedAt: new Date(ended).toISOString(),
      });
      app.endRoutineFor(personId, run.key);
      // Saved or thrown away on the Watch, so there is nothing left to review here.
      if (isTheirsAlone(app.timedPlay.run, personId, run.key)) app.timedPlay.clear({ ended: true });
    }

    // Which step each set was for, once the run it names is here.
    for (const personId of new Set(sets.map((set) => set.personId))) {
      app.applyWatchRoutineSets(personId, sets.filter((set) => set.personId === personId).map((set) => ({
        id: watchTempId(set.key), runKey: set.routineRun?.key ?? null, stepId: set.routineRun?.stepId ?? null, undone: set.undone === true,
      })));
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
  const { exercises } = useExercises();
  const asksWho = people.length > 1 && asksWhoIsDoingIt(account);
  const [parts, setParts] = useState({});
  const report = useCallback((id, part) => setParts((held) => ({ ...held, [id]: part })), []);

  const plan = {
    v: WATCH_PLAN_VERSION,
    unit,
    activePersonId,
    exercises: watchExercises(exercises ?? []),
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

  // A workout started here, with a routine or without one, opens Huddle on the Watch. Only a start: not a
  // relaunch in the middle of one, so nothing counts until everyone's part is in.
  const ready = people.every((p) => parts[p.id]);
  const running = people.flatMap((p) => [routinePlacesByPerson?.[p.id]?.run?.key, parts[p.id]?.workout && `workout-${p.id}`]).filter(Boolean);
  const seen = useRef(null);
  const runs = running.join();
  useEffect(() => {
    if (!ready) return;
    const known = seen.current;
    seen.current = new Set(runs.split(','));
    if (known && runs && runs.split(',').some((key) => !known.has(key))) openOnWatch();
  }, [ready, runs]);

  return people.map((person) => (
    <WatchPersonPart key={person.id} person={person} unit={unit} asksWho={asksWho} playsTimed={hasEarlyAccess(account, EARLY_ACCESS.TIMED_ROUTINES)} place={routinePlacesByPerson?.[person.id] ?? null} onPart={report} />
  ));
}

// One person's part, from the same hooks the screens read. Renders nothing.
function WatchPersonPart({ person, unit, asksWho, playsTimed, place, onPart }) {
  const colorOf = usePlayPeople();
  const { routines } = useRoutines(person.id);
  const { exercises } = useExercises();
  const { exercises: theirs } = usePersonExercises(person.id);
  const { run: played, following } = useTimedPlay();
  const { history, updatedAt } = useHistory(person.id, { fetch: false });
  const { session } = useLiveSession(person.id);
  const entries = useSessionEntries({
    personId: person.id,
    serverEntries: session?.id ? (history.find((s) => s.id === session.id)?.entries ?? []) : [],
    exercises: exercises ?? [],
    liveOnly: true,
    confirmedAfter: updatedAt ?? 0,
  });
  const exerciseOf = (id) => (exercises ?? []).find((e) => String(e.id) === String(id));
  const timed = !following && isTheirsAlone(played, person.id, place?.run?.key) ? watchTimed(played, { personId: person.id, unit, exerciseOf }) : null;
  // The routine under way as they do it today, swaps included.
  const asDone = place ? routines.map((r) => (String(r.id) === String(place.run?.routineId) ? routineAsDone(r, place.swaps) : r)) : routines;
  const part = JSON.stringify(watchPerson({
    person, unit, color: colorOf(person.id).color, active: place, timed, routines: asDone, history, session, entries,
    exercises: exercises ?? [], favorites: theirs.filter((e) => e.isFavorite).map((e) => e.id),
    starters: starterExercises(exercises).map((e) => e.id), asksWho, playsTimed,
  }));
  useEffect(() => onPart(person.id, JSON.parse(part)), [onPart, person.id, part]);
  return null;
}
