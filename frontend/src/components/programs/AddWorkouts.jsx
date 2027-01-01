import { useState } from 'react';
import Button from '../shared/Button';
import OfflineDisabledWrap from '../shared/OfflineDisabledWrap';
import { IconPlus } from '../shared/icons';
import { useAppState } from '../../context/AppStateContext';
import { useSomebodyElse } from '../../hooks/useSomebodyElse';
import RoutinePickList from './RoutinePickList';

// The program builder's second screen: tick routines, and "Add 2" puts them in the week in the order they were
// ticked. The ticks are this screen's own; Cancel means "never mind". `room`: how many more the program holds.
// `choices`: routineChoices.js.
export default function AddWorkouts({ weekNumber, choices, room, onFull, onAdd, onMakeNew, onCancel }) {
  const { activePersonId } = useAppState();
  const somebodyElse = useSomebodyElse(activePersonId);
  const [picked, setPicked] = useState([]); // routines, in order

  function toggle(routine) {
    if (picked.some((r) => r.choice === routine.choice)) setPicked((list) => list.filter((r) => r.choice !== routine.choice));
    else if (picked.length >= room) onFull();
    else setPicked((list) => [...list, routine]);
  }

  return (
    <section className="routine-builder" aria-label="Add routines">
      <div className="routine-builder-topbar">
        <button type="button" className="routine-builder-cancel pressable" onClick={onCancel}>
          Cancel
        </button>
        <h2 className="routine-builder-title">Add to week {weekNumber}</h2>
        <Button variant="primary" size="sm" className="routine-builder-save" disabled={picked.length === 0} onClick={() => onAdd(picked)}>
          {picked.length > 0 ? `Add ${picked.length}` : 'Add'}
        </Button>
      </div>
      <RoutinePickList choices={choices} copies selected={picked.map((r) => r.choice)} onSelect={toggle}>
        <OfflineDisabledWrap message="Creating a routine needs a connection.">
          <Button variant="ghost" className="program-pick-new" onClick={() => onMakeNew(picked)}>
            <IconPlus size={16} />
            Make a new routine
          </Button>
        </OfflineDisabledWrap>
        {/* It doesn't wait for the program's Save, which a trainer can't guess (Nate, 2027-01-01). */}
        <p className="program-pick-note">It goes on {somebodyElse ? `${somebodyElse}’s` : 'your'} Routines tab right away.</p>
      </RoutinePickList>
    </section>
  );
}
