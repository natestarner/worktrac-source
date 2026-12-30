import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { useIsRestoring, useQueries, useQueryClient } from '@tanstack/react-query';
import { useAppState } from '../../context/AppStateContext';
import { useAuth } from '../../context/AuthContext';
import { useTimedPlay } from '../../context/TimedPlayContext';
import { useUI } from '../../context/UIContext';
import { useAccountAccess } from '../../hooks/useAccountAccess';
import { useExercises } from '../../hooks/useExercises';
import { useHistory } from '../../hooks/useHistory';
import { useLiveSession } from '../../hooks/useLiveSession';
import { useOutboxPending } from '../../hooks/useOutboxCount';
import { usePersonExercises } from '../../hooks/usePersonExercises';
import { usePrograms } from '../../hooks/usePrograms';
import { useRoutines } from '../../hooks/useRoutines';
import { useSessionEntries } from '../../hooks/useSessionEntries';
import { queryKeys } from '../../api/queryKeys';
import { listSessionSets } from '../../api/sets';
import { forgetWatchSets, listenForWatch, openOnWatch, publishToWatch } from '../../lib/native';
import { withQueuedChanges } from '../../lib/offlineSetEdits';
import { outboxRestored } from '../../lib/outboxPersistence';
import { finishProgramWorkout, nextWorkoutAs, runSlot } from '../../lib/programEntries';
import { END_ROUTINE_RUN_MUTATION_KEY, dispatchDurableWrite } from '../../lib/queryClient';
import { onHealthSavingChange, readHealthSaving } from '../../lib/healthSaving';
import { isTempExerciseId } from '../../lib/exerciseIdMap';
import { resolveSetId } from '../../lib/setIdMap';
import { isBehind, takeWatchEdits, takeWatchSets, watchTempId, withSavedSets } from '../../lib/watchSets';
import { EARLY_ACCESS, hasEarlyAccess } from '../../utils/earlyAccess';
import { planOf, programWorkoutOf } from '../../utils/programPlan';
import { isRestTimerExpired, resolveRestTargetSeconds } from '../../utils/restTarget';
import { routineForSlot } from '../../utils/programNumbers';
import { routineAsDone } from '../../utils/stepAlternatives';
import { WATCH_PLAN_VERSION, watchExercises, watchPerson } from '../../utils/watchPlan';
import { isTheirsAlone, watchTimedFor } from '../../utils/watchTimed';
import { starterExercises } from '../log/starterExercises';
import { usePlayPeople } from '../timed/playPeople';
import WatchFinish from './WatchFinish';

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
  // Workouts finished on the Watch, each until it has been ended here (WatchFinish.jsx).
  const [finishing, setFinishing] = useState([]);
  const finish = useCallback((ended) => setFinishing((held) => (held.some((f) => f.key === ended.key) ? held : [...held, ended])), []);
  const finished = useCallback((key) => setFinishing((held) => held.filter((f) => f.key !== key)), []);
  useEffect(() => () => setFinishing([]), [login]); // another sign-in's are native's to offer again
  const take = useTakeFromWatch(login, finish);
  const isRestoring = useIsRestoring();

  useEffect(() => {
    if (isRestoring) return undefined; // which program workout a routine was is read from the lists being restored
    let stopped = false;
    const stopListening = listenForWatch((held) => {
      setInstalled(held.installed === true);
      // ⚠️ Never before this page has its own queue back, or the Watch's sets go out ahead of older ones
      // still waiting on this phone (outboxPersistence.js). Native keeps them until then.
      outboxRestored().then(() => {
        if (!stopped) take(held); // signed out while it waited: native keeps them for this login
      });
    });
    return () => {
      stopped = true;
      stopListening();
    };
  }, [take, isRestoring]);

  if (!installed) return null;
  return (
    <>
      {finishing.map((ended) => <WatchFinish key={ended.key} finish={ended} onDone={finished} />)}
      <WatchPlan login={login} people={(people ?? []).filter((p) => canWritePerson(p.id))} account={account} unit={account?.defaultUnit || 'lb'} />
    </>
  );
}

function useTakeFromWatch(login, onFinish) {
  const queryClient = useQueryClient();
  const { people } = useAuth();
  const { applyWatchRoutine, applyWatchRoutineSets, endRoutineFor, forgetRoutineSet, restTimersByPerson, routinePlacesByPerson, setRestTimer, watchRunsByPerson } = useAppState();
  const timedPlay = useTimedPlay();
  const { startRestTimer, clearRestTimer } = useUI();
  const latest = useRef();
  latest.current = { people, applyWatchRoutine, applyWatchRoutineSets, endRoutineFor, forgetRoutineSet, restTimersByPerson, routinePlacesByPerson, setRestTimer, startRestTimer, clearRestTimer, watchRunsByPerson, timedPlay };
  // When each set logged on the Watch was, for as long as one can still be a rest: native forgets a set once this
  // page has it, and an Undo there goes back to the rest of the set before (below). In memory only: after a reload
  // an Undo ends the rest, as it always did.
  const restsFrom = useRef({ login: null, sets: new Map() });

  return useCallback((held) => {
    if (held.login !== login) return; // another sign-in's: native keeps it for them
    const app = latest.current;

    const sets = held.sets ?? [];
    const taken = [...takeWatchSets(queryClient, sets), ...takeWatchEdits(queryClient, held.edits ?? [])];
    // Forgotten a moment later, once this page's queue is on disk (outboxPersistence.js writes it at
    // once, but doesn't say when). Killed in between, native offers them again, which is harmless.
    if (taken.length) setTimeout(() => forgetWatchSets(taken), FORGET_AFTER_MS);

    // Oldest first: what the first one finished decides what is next in their program for the second.
    const inOrder = [...(held.routines ?? [])].sort((a, b) => Date.parse(a.run.startedAt) - Date.parse(b.run.startedAt) || 0);
    const endedRuns = {}; // by person: the routine that ended with sets in it, for the card (WatchFinish.jsx)
    for (const routine of inOrder) {
      const { personId, run, ended, timeZone } = routine;
      const own = app.routinePlacesByPerson?.[personId]?.run;
      const here = own?.key === run.key ? own : app.timedPlay.run?.people?.find((p) => p.runKey === run.key);
      // A run this page has had before and no longer has was ended here.
      const isNew = routine.startedOnWatch && !(app.watchRunsByPerson?.[personId] ?? []).includes(run.key);
      // Started there, it counts in their program as one started here does (useRoutineStart).
      const program = here ? here.program : isNew ? nextWorkoutAs(queryClient, personId, run.routineId) : null;
      const counted = program ? { ...run, program } : run;
      if (!ended) {
        app.applyWatchRoutine(counted === run ? routine : { ...routine, run: counted });
        // Only a new one opens the player.
        if (routine.timed) app.timedPlay.takeFromWatch({ personId, run: counted, state: routine.timed, timeZone, isNew });
        continue;
      }
      // With the time it ended on the Watch. AppStateContext's own watcher queues a second end when the
      // run leaves its slice, and the server keeps the first.
      dispatchDurableWrite(queryClient, END_ROUTINE_RUN_MUTATION_KEY, {
        personId, key: run.key, routineName: run.routineName ?? null, endedAt: new Date(ended).toISOString(),
      });
      const hadSets = sets.some((set) => set.routineRun?.key === run.key && !set.undone);
      if (program && hadSets) {
        finishProgramWorkout(queryClient, personId, { key: run.key, routineName: run.routineName, program }, new Date(ended).toISOString());
      }
      // A timed routine started there began its workout too, before the first set this page heard of.
      const startedBy = run.freshWorkout || (routine.startedOnWatch && routine.timed) ? run.startedAt : null;
      if (hadSets) endedRuns[personId] = { ...counted, startedBy };
      app.endRoutineFor(personId, run.key);
      // Saved or thrown away on the Watch, so there is nothing left to review here.
      if (isTheirsAlone(app.timedPlay.run, personId, run.key)) app.timedPlay.clear({ ended: true });
    }

    // A set taken back, or deleted there: its step may not be done any more.
    const forget = (personId, isIt) => {
      const set = (app.routinePlacesByPerson?.[personId]?.sets ?? []).find(isIt);
      if (set) app.forgetRoutineSet(set.id, stepIndexOf(queryClient, personId, set.stepId), personId);
    };
    for (const set of sets) if (set.undone) forget(set.personId, (s) => s.id === watchTempId(set.key));
    for (const { deleted, personId, setId } of held.edits ?? []) if (deleted) forget(personId, (s) => String(resolveSetId(s.id)) === String(setId));

    // Which step each set was for, once the run it names is here.
    for (const personId of new Set(sets.map((set) => set.personId))) {
      app.applyWatchRoutineSets(personId, sets.filter((set) => set.personId === personId).map((set) => ({
        id: watchTempId(set.key), runKey: set.routineRun?.key ?? null, stepId: set.routineRun?.stepId ?? null, exerciseId: set.exerciseId, undone: set.undone === true,
      })));
    }

    // The rest that is still running, for whoever last logged on the Watch. In a superset a set can start none
    // (utils/routineLoops.js#restsAfter), which the Watch says itself.
    const lastSet = {};
    const noRest = new Set(sets.filter((set) => set.noRest).map((set) => set.loggedAt));
    for (const set of sets) if (!set.undone && !(set.loggedAt <= lastSet[set.personId])) lastSet[set.personId] = set.loggedAt;
    if (restsFrom.current.login !== login) restsFrom.current = { login, sets: new Map() };
    const known = restsFrom.current.sets;
    for (const set of sets) {
      if (set.undone) known.delete(set.key);
      else known.set(set.key, { personId: set.personId, at: set.loggedAt, noRest: set.noRest === true, run: set.routineRun?.key ?? null });
    }
    const finishedAt = (personId) => Math.max(0, ...(held.finished ?? []).filter((f) => f.personId === personId).map((f) => f.endedAt));
    for (const [key, { personId, at }] of known) if (isRestTimerExpired(at) || at <= finishedAt(personId)) known.delete(key);
    // Taken back there, and nothing logged since: the rest it started goes too, and the rest of the set before it is
    // the one they are in again, as on the Watch (WatchWorkout.rest). The iPhone used to show none, or went on
    // counting from the set that was taken back when it had arrived late together with the one before (watchSim).
    // Only a set of the same routine: starting one ends the rest on both.
    for (const { undone, personId, loggedAt, routineRun } of sets) {
      if (!undone || lastSet[personId] > loggedAt || Math.abs((app.restTimersByPerson?.[personId]?.startedAt ?? 0) - loggedAt) >= 1000) continue;
      const before = [...known.values()]
        .filter((set) => set.personId === personId && set.at < loggedAt && set.run === (routineRun?.key ?? null))
        .sort((a, b) => b.at - a.at)[0];
      app.clearRestTimer(personId);
      if (!before || before.noRest) {
        app.setRestTimer({ personId });
        continue;
      }
      const targetSeconds = resolveRestTargetSeconds({ person: app.people?.find((p) => p.id === personId) });
      app.startRestTimer(personId, targetSeconds, before.at);
      app.setRestTimer({ personId, startedAt: before.at, targetSeconds });
    }
    for (const [id, startedAt] of Object.entries(lastSet)) {
      const personId = Number(id);
      if (isRestTimerExpired(startedAt) || (held.finished ?? []).some((f) => f.personId === personId)) continue;
      // A set from before the one they are resting from, which the Watch logged out of reach and sent late.
      if (app.restTimersByPerson?.[personId]?.startedAt > startedAt) continue;
      if (noRest.has(startedAt)) {
        app.clearRestTimer(personId);
        app.setRestTimer({ personId });
        continue;
      }
      const targetSeconds = resolveRestTargetSeconds({ person: app.people?.find((p) => p.id === personId) });
      app.startRestTimer(personId, targetSeconds, startedAt);
      app.setRestTimer({ personId, startedAt, targetSeconds });
    }

    // Ended by WatchFinish, which first reads the card that an End on this iPhone shows. Native keeps each until
    // then, so one offered again meanwhile is the same one.
    const ending = [];
    for (const { key, personId, endedAt } of held.finished ?? []) {
      // They have logged a set since: ending now would end that workout.
      if (lastSet[personId] > endedAt) continue;
      ending.push(key);
      onFinish({ key, personId, endedAt, run: endedRuns[personId] ?? null });
    }
    // A routine still going is forgotten only once this page's plan says where it is (PUBLISH_AFTER_MS): native tells
    // the Watch what it holds at each forget, and without the key the Watch takes the plan before this one as news
    // and jumps back (watchSim). Taking one again meanwhile changes nothing.
    const going = (held.routines ?? []).filter((r) => !r.ended).map((r) => r.key);
    if (going.length) setTimeout(() => forgetWatchSets(going), FORGET_AFTER_MS);
    const others = [...(held.routines ?? []).filter((r) => r.ended), ...(held.finished ?? [])].map((x) => x.key).filter((key) => !ending.includes(key));
    if (others.length) forgetWatchSets(others);
  }, [login, queryClient, onFinish]);
}

function stepIndexOf(client, personId, stepId) {
  const routines = client.getQueryData(queryKeys.routines(personId)) ?? [];
  return routines.map((r) => r.exercises.findIndex((e) => e.id === stepId)).find((i) => i >= 0) ?? -1;
}

function WatchPlan({ login, people, account, unit }) {
  const { activePersonId, routinePlacesByPerson, restTimersByPerson, watchRunsByPerson } = useAppState();
  const queued = useOutboxPending();
  const { exercises } = useExercises();
  const [parts, setParts] = useState({});
  // The person they chose for Apple Health is whose phone and Watch these are. Nobody else's workout, on the
  // same iPhone, belongs on this wrist. Not chosen: not known, and every workout goes there.
  const { personId: healthPerson } = useSyncExternalStore(onHealthSavingChange, () => readHealthSaving(login));
  const wearer = people.some((p) => p.id === healthPerson) ? healthPerson : null;
  const report = useCallback((id, part) => setParts((held) => ({ ...held, [id]: part })), []);

  const plan = {
    v: WATCH_PLAN_VERSION,
    unit,
    activePersonId,
    wearer,
    exercises: watchExercises(exercises ?? []),
    people: people.map((p) => parts[p.id] && { ...parts[p.id], resting: restTimersByPerson?.[p.id]?.startedAt ?? null }).filter(Boolean),
  };
  const sent = JSON.stringify([login, plan, !queued]);
  // What just started here and is to open Huddle on the Watch, until the plan that goes with it has gone.
  const [opening, setOpening] = useState(null);
  const holdsIt = !!opening && opening.every((key) => plan.people.some((p) => p.active?.run?.key === key || (p.workout && `workout-${p.id}` === key)));
  const latest = useRef();
  latest.current = { login, plan, maySend: !queued, sent, opening };
  const published = useRef(null);

  useEffect(() => {
    const publish = () => {
      const { plan: current, sent: now, opening: open, ...rest } = latest.current;
      publishToWatch({ ...rest, plan: { ...current, at: Date.now() } });
      published.current = now;
      // ⚠️ The plan first, then the Watch. Opened before the plan that holds the routine was sent, the Watch came up
      // on its list of routines, with nobody training, and showed the routine a few seconds later (Nate, 2026-12-29).
      // Native takes the two in the order they are called (WatchLink.swift), so neither is waited for.
      if (open) {
        openOnWatch();
        setOpening(null);
      }
    };
    // A start is said at once: the wait below is for changes that come in a burst.
    if (holdsIt) {
      publish();
      return undefined;
    }
    if (published.current === sent && !opening) return undefined; // said already, by the start above
    // Not in the plan (a routine the Watch can't run): it opens with the next plan all the same.
    const timer = setTimeout(publish, PUBLISH_AFTER_MS);
    // The page is about to freeze: say it now, not in a moment.
    const onHidden = () => document.visibilityState === 'hidden' && publish();
    document.addEventListener('visibilitychange', onHidden);
    return () => {
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', onHidden);
    };
  }, [sent, opening, holdsIt]);

  // A workout started here, with a routine or without one, opens Huddle on the Watch. Only a start: not a
  // relaunch in the middle of one, so nothing counts until everyone's part is in.
  const ready = people.every((p) => parts[p.id]);
  const theirs = people.filter((p) => wearer == null || p.id === wearer);
  const running = theirs.flatMap((p) => [routinePlacesByPerson?.[p.id]?.run?.key, parts[p.id]?.workout && `workout-${p.id}`]).filter(Boolean);
  // What the Watch has open already, so it is never opened a second time in the middle of a workout: a routine that
  // was started there, and the workout of anyone in a routine, which begins with the routine's first set long after
  // the routine itself opened the Watch.
  const openThere = theirs.flatMap((p) => {
    const key = routinePlacesByPerson?.[p.id]?.run?.key;
    return key ? [(watchRunsByPerson?.[p.id] ?? []).includes(key) && key, `workout-${p.id}`] : [];
  }).filter(Boolean);
  const seen = useRef(null);
  const runs = running.join();
  const there = openThere.join();
  useEffect(() => {
    if (!ready) return;
    const known = seen.current;
    seen.current = new Set(runs.split(','));
    const started = known && runs ? runs.split(',').filter((key) => !known.has(key) && !there.split(',').includes(key)) : [];
    if (started.length) setOpening(started);
  }, [ready, runs, there]);

  return people.map((person) => (
    <WatchPersonPart key={person.id} person={person} unit={unit} playsTimed={hasEarlyAccess(account, EARLY_ACCESS.TIMED_ROUTINES)} place={routinePlacesByPerson?.[person.id] ?? null} peopleCount={people.length} onPart={report} />
  ));
}

// One person's part, from the same hooks the screens read. Renders nothing.
function WatchPersonPart({ person, unit, playsTimed, place, peopleCount, onPart }) {
  const { people } = useAuth();
  const colorOf = usePlayPeople();
  const { routines: listed, everyRoutine } = useRoutines(person.id);
  // Their program's next workout comes first, as it does on Log. One from a program is on no list, but the Watch
  // still needs it while it is running.
  const { active: program } = usePrograms(person.id);
  const upNext = program && planOf(program).next;
  const next = upNext && everyRoutine.find((r) => String(r.id) === String(upNext.workout.routineId));
  const running = place && everyRoutine.find((r) => r.programId != null && String(r.id) === String(place.run?.routineId));
  // The one of theirs it is a copy of would be the same routine twice.
  const routines = [...new Set([next, ...listed.filter((r) => r.id !== next?.listedRoutineId), running])].filter(Boolean);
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
  const queryClient = useQueryClient();
  // The exercise screen's own query, for each exercise of the workout.
  const rows = useQueries({
    queries: entries.map(({ exerciseId }) => ({
      queryKey: queryKeys.sessionSets(session?.id, exerciseId),
      queryFn: async () => withQueuedChanges(queryClient, await listSessionSets(session.id, exerciseId)),
      enabled: !!session?.id && !isTempExerciseId(exerciseId),
    })),
  });
  const saved = new Map(entries.map((entry, i) => [entry.exerciseId, { rows: rows[i].data, at: rows[i].dataUpdatedAt }]));
  // Logged or changed on another device: read those again, once for each time History was.
  const behind = entries.filter((entry) => isBehind(entry, saved.get(entry.exerciseId), updatedAt)).map((e) => e.exerciseId).join();
  useEffect(() => {
    for (const id of behind ? behind.split(',') : []) queryClient.invalidateQueries({ queryKey: queryKeys.sessionSets(session?.id, Number(id)) });
  }, [queryClient, behind, session?.id, updatedAt]);
  const exerciseOf = (id) => (exercises ?? []).find((e) => String(e.id) === String(id));
  const timed = watchTimedFor(played, place?.run?.key, { personId: person.id, unit, exerciseOf, following, nameOf: (id) => (people ?? []).find((p) => p.id === id)?.name });
  const { programs } = usePrograms(person.id);
  // The routine under way as they do it today: the week's own numbers from a program, and swaps included. Their next
  // workout has its week's numbers too, since starting it there counts as that workout.
  const asDone = routines.map((r) => {
    if (place && String(r.id) === String(place.run?.routineId)) return routineAsDone(routineForSlot(r, place.run?.program, programs), place.swaps);
    return r === next ? routineForSlot(r, runSlot(program.id, upNext), programs) : r;
  });
  const part = JSON.stringify(watchPerson({
    person, unit, color: colorOf(person.id).color, active: place, timed, routines: asDone, history, session,
    entries: withSavedSets(entries, saved, updatedAt),
    notes: Object.fromEntries(theirs.filter((e) => e.note).map((e) => [e.id, e.note])),
    exercises: exercises ?? [], favorites: theirs.filter((e) => e.isFavorite).map((e) => e.id),
    starters: starterExercises(exercises).map((e) => e.id), playsTimed, peopleCount,
    nextIn: next ? { routineId: next.id, name: program.name, ...programWorkoutOf({ program: runSlot(program.id, upNext) }) } : null,
  }));
  useEffect(() => onPart(person.id, JSON.parse(part)), [onPart, person.id, part]);
  return null;
}
