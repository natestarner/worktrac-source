import { useAppState } from '../../context/AppStateContext';
import { useAuth } from '../../context/AuthContext';
import { useTimedPlay } from '../../context/TimedPlayContext';
import { useAccountAccess } from '../../hooks/useAccountAccess';
import { queryClient } from '../../lib/queryClient';
import { queryKeys } from '../../api/queryKeys';
import { isSessionEnded } from '../../lib/endedSessions';
import { deviceTimeZone } from '../../utils/datetime';
import { newId } from '../../utils/id';
import { buildPlaySteps, routinesDoing } from './playSteps';

// Brings somebody into the run on this phone, from the step on screen: back in after dropping out ("Tap to
// rejoin"), or in for the first time ("Add someone").
export function useJoinRun() {
  const play = useTimedPlay();
  const { startRoutine } = useAppState();
  return function join(personId) {
    const { run } = play;
    const existing = run.people.find((p) => String(p.personId) === String(personId));
    const groupKey = run.people[0]?.groupKey ?? null;
    const runKey = existing?.runKey ?? newId();
    // Whether a workout is already under way for them, as useRoutineStart asks it.
    const session = queryClient.getQueryData(queryKeys.liveSession(personId));
    const freshWorkout = existing?.freshWorkout ?? !(session && !isSessionEnded(personId, session.id));
    // Doing it with somebody who is on it in a program counts there for them too, if they are in it.
    const program = existing?.program ?? run.people.find((p) => p.program)?.program;
    let steps = null;
    if (!existing) {
      // Their own run in their own slice, in the same group, as if they had been ticked at Start.
      startRoutine(run.routineId, {
        routineName: run.routineName,
        freshWorkout,
        key: runKey,
        personId,
        startedAt: new Date(run.startedAt).toISOString(),
        groupKey,
      });
      // Their targets and the exercises they do, which the run was started without.
      const routinesOf = routinesDoing(program);
      const theirs = (routinesOf(personId) ?? []).find((r) => r.id === run.routineId);
      steps = theirs ? buildPlaySteps(theirs, [personId], routinesOf) : null;
    }
    play.addPerson({ personId, runKey, groupKey, freshWorkout, timeZone: deviceTimeZone(), ...(program ? { program } : {}) }, steps);
  };
}

// Who could still be added: people this login can log for who were never in the run, and aren't in the
// middle of another routine.
export function useCanJoin() {
  const { run } = useTimedPlay();
  const { people } = useAuth();
  const { canWritePerson } = useAccountAccess();
  const { activeRoutinesByPerson } = useAppState();
  const inRun = new Set(run.people.map((p) => String(p.personId)));
  return (people ?? []).filter((p) => canWritePerson(p.id) && !inRun.has(String(p.id)) && !activeRoutinesByPerson?.[p.id]);
}
