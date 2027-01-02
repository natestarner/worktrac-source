import { useState } from 'react';
import { usePrograms } from '../../hooks/usePrograms';
import { planOf } from '../../utils/programPlan';
import { placeText } from '../../utils/programWords';
import Modal from '../shared/Modal';
import MenuRow from './MenuRow';
import { addRoutine, asWeeks, draftFromProgram, isUsableProgramDraft } from './programDraft';
import { useOpenProgramBuilder } from './useOpenProgramBuilder';
import { useAppState } from '../../context/AppStateContext';
import { useRoutines } from '../../hooks/useRoutines';

// A routine's "Add to a program" (Nate, 2027-01-01): which program, then which week, and the builder opens with it in
// that week. Nothing is saved until Save there, and the builder is where it goes into more weeks.
export default function AddToProgramSheet({ routine, personId, onClose }) {
  const { programs, active } = usePrograms(personId);
  const { routines, everyRoutine } = useRoutines(personId);
  const { programDraft } = useAppState();
  const { openProgramBuilder } = useOpenProgramBuilder(programs);
  const [chosen, setChosen] = useState(null); // the program whose week is being picked

  // With the changes already waiting in it, if it has any.
  const draftOf = (program) =>
    isUsableProgramDraft(programDraft) && programDraft.programId === program.id ? asWeeks(programDraft) : draftFromProgram(program);

  function addTo(program, weekIndex) {
    onClose();
    const draft = program ? draftOf(program) : draftFromProgram(null);
    openProgramBuilder(program?.id ?? null, () => addRoutine(draft, draft.weeks[weekIndex].key, routine, { routines, everyRoutine }), weekIndex);
  }

  if (chosen) {
    return (
      <Modal title={`Add to ${chosen.name}`} onClose={onClose} align="bottom" width={480}>
        <p className="program-sheet-sub">Which week? You can copy it to others after.</p>
        <div className="routine-menu" role="group" aria-label={`Weeks of ${chosen.name}`}>
          {draftOf(chosen).weeks.map((week, i) => (
            <MenuRow key={week.key} label={week.name || `Week ${i + 1}`} hint={week.rows.map((r) => r.name).join(', ') || 'Empty'} onClick={() => addTo(chosen, i)} />
          ))}
        </div>
      </Modal>
    );
  }
  return (
    <Modal title={`Add ${routine.name} to a program`} onClose={onClose} align="bottom" width={480}>
      <div className="routine-menu" role="group" aria-label="Programs">
        {programs.filter((p) => p.editable).map((program) => (
          <MenuRow
            key={program.id}
            label={program.name}
            hint={placeText(program, planOf(program), program === active)}
            opens
            onClick={() => (draftOf(program).weeks.length === 1 ? addTo(program, 0) : setChosen(program))}
          />
        ))}
        <MenuRow label="New program" hint="Starts with it in week 1." onClick={() => addTo(null, 0)} />
      </div>
    </Modal>
  );
}
