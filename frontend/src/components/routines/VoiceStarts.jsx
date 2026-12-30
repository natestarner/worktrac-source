import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { useNavigate } from 'react-router-dom';
import { useMutationState, useQueryClient } from '@tanstack/react-query';
import { queryKeys } from '../../api/queryKeys';
import { useAppState } from '../../context/AppStateContext';
import { useAuth } from '../../context/AuthContext';
import { useTimedPlay } from '../../context/TimedPlayContext';
import { useUI } from '../../context/UIContext';
import { useAccountAccess } from '../../hooks/useAccountAccess';
import { useRoutines } from '../../hooks/useRoutines';
import { listenForVoiceStarts, setVoiceRoutines } from '../../lib/native';
import { queuedEntriesOf, withQueued } from '../../lib/programEntries';
import { activeProgram, planOf } from '../../utils/programPlan';
import { fold } from '../../utils/routineCard';
import { routineAsDone } from '../../utils/stepAlternatives';
import { isTimedRoutine } from '../../utils/timedSteps';
import { useExerciseScreen } from '../log/useExerciseScreen';
import { ROUTINES_PATH, routinePagePath } from './routineRoutes';
import { useRoutineStart } from './useRoutineStart';

// "Hey Siri, start Upper Push in Huddle" (lib/native/shortcuts.js). Mounted once in AppShell, so it
// works whatever screen the app opens on, and only for someone signed in with a person on screen.
// Two jobs: give Siri the names of the routines the person on screen can start, and start the one it
// asks for. On the web neither ever happens and it renders nothing.
//
// Not a connectivity branch: the names come from the list this device holds, and starting a routine
// writes nothing to the server, so a Siri start works with no signal exactly as a tap does.
export default function VoiceStarts() {
  const { activePersonId } = useAppState();
  const { canWritePerson } = useAccountAccess();
  const canStart = canWritePerson(activePersonId);
  const routines = useHeld(queryKeys.routines(activePersonId));
  const programs = usePlannedPrograms(activePersonId);
  const [request, setRequest] = useState(null); // { routineId, n }: the latest start asked for

  // Only what this login could start by tapping: someone looking at a routine they can't start sees
  // no Start button, so Siri isn't given it either. While a list has not loaded yet Siri keeps the
  // names it has, unless they are another person's.
  const taughtForRef = useRef(null);
  useEffect(() => {
    if (activePersonId == null) return;
    if (canStart && !routines) {
      if (taughtForRef.current != null && taughtForRef.current !== activePersonId) setVoiceRoutines([]);
      return;
    }
    taughtForRef.current = activePersonId;
    setVoiceRoutines(
      canStart
        ? named(routines, programs).map((r) => ({ id: r.id, name: r.name, detail: isTimedRoutine(r) ? 'Timed' : 'Self-paced' }))
        : [],
    );
  }, [activePersonId, canStart, routines, programs]);

  useEffect(
    () => listenForVoiceStarts((routineId) => setRequest((last) => ({ routineId, n: (last?.n ?? 0) + 1 }))),
    [],
  );

  // Its own component, keyed by the request: the hooks a start needs are only mounted once somebody
  // has asked, and a second request replaces the first one's "Who's doing this?".
  return request ? <VoiceStart key={request.n} routineId={request.routineId} /> : null;
}

// Their list, and first their program's next workout (Nate, 2026-12-30), as the Watch has it. A program's other
// routines are on no list (useRoutines), and one started by name would move no program on. Siri needs one routine for
// a name, so the program's stands in for one of theirs that is called the same: started, it counts in the program.
function named(routines, programs) {
  const program = activeProgram(programs ?? []);
  const next = program && routines.find((r) => r.id === planOf(program).next?.workout.routineId);
  const listed = routines.filter((r) => r.programId == null && r !== next);
  return next ? [next, ...listed.filter((r) => r.id !== next.listedRoutineId && fold(r.name) !== fold(next.name))] : listed;
}

// A list as this device holds it, WITHOUT observing the query. An observer here would be on every screen: it would
// refetch the list wherever the person is, on the web too, where nothing uses it. The lists are already kept warm
// (offlineCacheWarm.js) and refreshed after every change (useRoutines.js#refreshRoutineLists).
function useHeld(queryKey) {
  const queryClient = useQueryClient();
  const subscribe = useCallback((onChange) => queryClient.getQueryCache().subscribe(onChange), [queryClient]);
  return useSyncExternalStore(subscribe, () => queryClient.getQueryData(queryKey));
}

// Their programs with what they did in them and hasn't been sent yet, so the next workout is the next one offline too.
function usePlannedPrograms(personId) {
  const held = useHeld(queryKeys.programs(personId));
  const queued = useMutationState({ filters: queuedEntriesOf(personId), select: (mutation) => mutation });
  return useMemo(() => held && withQueued(held, queued), [held, queued]);
}

function VoiceStart({ routineId }) {
  const navigate = useNavigate();
  const { activePersonId, activeRoutineId, routineIndex, routineLoggedSteps, routineSwaps, activeRoutinesByPerson } = useAppState();
  const { people } = useAuth();
  const { canWritePerson } = useAccountAccess();
  const { openConfirm, showToast } = useUI();
  const { openExercise } = useExerciseScreen();
  const timedPlay = useTimedPlay();
  const { everyRoutine: routines, unavailable, isFetching, updatedAt } = useRoutines(activePersonId);
  const { startRoutine, whoSheet } = useRoutineStart({ goToLogWhenEmpty: true });
  const doneRef = useRef(false);

  const routine = routines.find((r) => String(r.id) === String(routineId)) ?? null;
  // "Not on the list" is only believed from a list that has loaded and isn't being refreshed.
  const missing = !routine && (unavailable || (updatedAt > 0 && !isFetching));

  function start() {
    // Siri was asked for a routine since deleted, or the phone has changed hands. The Routines page
    // is where to pick another, and it says so itself when the list has never loaded here.
    if (!routine) {
      navigate(ROUTINES_PATH);
      if (!unavailable) {
        const name = (people ?? []).find((p) => String(p.id) === String(activePersonId))?.name;
        showToast(name ? `That routine isn't on ${name}'s list.` : "That routine isn't on this list.", { tone: 'info' });
      }
      return;
    }
    // Its own page says whose it is and why there is no Start.
    if (!canWritePerson(activePersonId)) {
      navigate(routinePagePath(routine.id));
      return;
    }
    // Already doing it: go back to where they are, as its card's Open does. Starting it over would
    // lose the place, and nobody at a bar can take that back by voice.
    const inPlayer = timedPlay.run != null && String(timedPlay.run.routineId) === String(routine.id);
    if (inPlayer && timedPlay.includes(activePersonId)) {
      timedPlay.openPlayer();
      return;
    }
    const underWay = activeRoutineId != null && (routineLoggedSteps ?? []).length > 0;
    if (underWay && String(activeRoutineId) === String(routine.id)) {
      const { exercises } = routineAsDone(routine, routineSwaps);
      const step = exercises?.[routineIndex] ?? exercises?.[0];
      if (step) openExercise(step.exerciseId);
      return;
    }
    // Partway through another one: ask. Siri can mishear "Upper Pull" as "Upper Push", which a tap
    // on a card can't. While the player is playing, the start below already asks its own question.
    if (underWay && !timedPlay.isPlaying) {
      const current = activeRoutinesByPerson?.[activePersonId]?.routineName;
      openConfirm(`${routine.name} will take its place. The sets you logged are kept.`, () => startRoutine(routine), {
        title: current ? `End ${current}?` : 'End the routine you’re doing?',
        confirmLabel: `Start ${routine.name}`,
        destructive: false,
      });
      return;
    }
    startRoutine(routine);
  }

  const ready = routine != null || missing;
  useEffect(() => {
    if (!ready || doneRef.current) return;
    doneRef.current = true;
    start();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, as soon as the list can answer
  }, [ready]);

  return whoSheet;
}
