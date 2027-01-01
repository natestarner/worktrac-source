import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { dismissProgramUpdate, getProgramUpdate, takeProgramUpdate } from '../../api/shared';
import { queryKeys } from '../../api/queryKeys';
import { refreshExerciseLists } from '../../hooks/useExercises';
import { refreshProgramLists } from '../../hooks/usePrograms';
import { ENTRY } from '../../utils/programPlan';
import { programUpdateGroups } from '../../utils/programUpdate';
import { useDoingIt } from '../routines/useDoingIt';
import { UpdateLine, UpdateSheet } from '../routines/UpdateSheet';

// "Huddle updated this program", on the page of a copy whose original has changed since
// (ProgramDto.updateAvailable), and what changed, in a routine update's own sheet.
export default function ProgramUpdateLine({ program, personId }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      {program.updateAvailable === true && (
        <UpdateLine sourceName={program.sourceName} name={program.name} thing="program" onOpen={() => setOpen(true)} />
      )}
      {open && <ProgramUpdateSheet program={program} personId={personId} onClose={() => setOpen(false)} />}
    </>
  );
}

export function ProgramUpdateSheet({ program, personId, onClose }) {
  const queryClient = useQueryClient();
  const doingIt = useDoingIt();
  return (
    <UpdateSheet
      name={program.name}
      sourceName={program.sourceName}
      thing="program"
      personId={personId}
      queryKey={queryKeys.programUpdate(personId, program.id)}
      read={() => getProgramUpdate(personId, program.id)}
      groupsOf={programUpdateGroups}
      warning={() => null}
      kept={
        // Somebody who went to a week is kept at its number, and the weeks can move (Duet, 2027-01-01, R12).
        program.mine?.entries.some((e) => e.kind === ENTRY.GO_TO)
          ? 'What you’ve done stays done, and so do your weights and reps. If the weeks move, what’s next may change: pick the right week with “Go to another week”.'
          : program.mine
          ? 'What you’ve done stays done, and a workout added to an earlier week comes next. Your weights and reps stay too.'
          : 'Workouts you put in yourself stay, and so do your weights and reps.'
      }
      inUse={doingIt(program.workouts.filter((w) => w.own).map((w) => w.routineId), 'update the program')}
      onTake={async (version) => {
        await takeProgramUpdate(personId, program.id, version);
        await refreshExerciseLists(queryClient, personId);
      }}
      onKeep={(version) => dismissProgramUpdate(personId, program.id, version)}
      onSaved={() => refreshProgramLists(queryClient)}
      onClose={onClose}
    />
  );
}
