import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { dismissRoutineUpdate, getRoutineUpdate, takeRoutineUpdate } from '../../api/shared';
import { queryKeys } from '../../api/queryKeys';
import { useAppState } from '../../context/AppStateContext';
import { useTimedPlay } from '../../context/TimedPlayContext';
import { refreshExerciseLists } from '../../hooks/useExercises';
import { refreshRoutineLists } from '../../hooks/useRoutines';
import { possessive, updateGroups } from '../../utils/routineUpdate';
import { isTimedRoutine } from '../../utils/timedSteps';
import { UpdateLine, UpdateSheet } from './UpdateSheet';

// The line on the card and the page of a copy whose original has changed since (RoutineDto.updateAvailable: the
// server's answer, true only for whoever may change the copy and only while the original is still shared). A
// list cached before the field existed has none, which is no line.
export default function RoutineUpdateLine({ routine, personId }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      {routine.updateAvailable === true && (
        <UpdateLine sourceName={routine.sourceName} name={routine.name} thing="routine" onOpen={() => setOpen(true)} />
      )}
      {open && <RoutineUpdateSheet routine={routine} personId={personId} onClose={() => setOpen(false)} />}
    </>
  );
}

export function RoutineUpdateSheet({ routine, personId, onClose }) {
  const queryClient = useQueryClient();
  const { activeRoutinesByPerson } = useAppState();
  const { run: playing } = useTimedPlay();
  const inUse =
    String(playing?.routineId) === String(routine.id) ||
    Object.values(activeRoutinesByPerson ?? {}).some((r) => String(r.routineId) === String(routine.id));
  return (
    <UpdateSheet
      name={routine.name}
      sourceName={routine.sourceName}
      thing="routine"
      personId={personId}
      queryKey={queryKeys.routineUpdate(personId, routine.id)}
      read={() => getRoutineUpdate(personId, routine.id)}
      groupsOf={(update) => updateGroups(update, isTimedRoutine(routine))}
      warning={(update, who) =>
        update.edited &&
        `You’ve changed this copy. Updating replaces your changes with ${possessive(who)} version. The name you gave it stays.`
      }
      kept="Your exercises, weights and reps stay on the steps you keep, and your past workouts don’t change."
      inUse={inUse}
      onTake={async (version) => {
        await takeRoutineUpdate(personId, routine.id, version);
        await refreshExerciseLists(queryClient, personId);
      }}
      onKeep={(version) => dismissRoutineUpdate(personId, routine.id, version)}
      onSaved={() => refreshRoutineLists(queryClient)}
      onClose={onClose}
    />
  );
}
