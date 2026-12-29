import { useState } from 'react';
import Button from '../shared/Button';
import OfflineDisabledWrap from '../shared/OfflineDisabledWrap';
import SectionLabel from '../shared/SectionLabel';
import { IconPlus } from '../shared/icons';
import RoutinePickList from './RoutinePickList';

// The program builder's second screen: tick routines, and "Add 2" puts them in the week in the order they were
// ticked. The ticks are this screen's own; Cancel means "never mind". `room`: how many more the program holds.
export default function AddWorkouts({ weekNumber, routines, room, onFull, onAdd, onMakeNew, onCancel }) {
  const [picked, setPicked] = useState([]); // routines, in order

  function toggle(routine) {
    if (picked.some((r) => r.id === routine.id)) setPicked((list) => list.filter((r) => r.id !== routine.id));
    else if (picked.length >= room) onFull();
    else setPicked((list) => [...list, routine]);
  }

  return (
    <section className="routine-builder" aria-label="Add workouts">
      <div className="routine-builder-topbar">
        <button type="button" className="routine-builder-cancel pressable" onClick={onCancel}>
          Cancel
        </button>
        <h2 className="routine-builder-title">Add to week {weekNumber}</h2>
        <Button variant="primary" size="sm" className="routine-builder-save" disabled={picked.length === 0} onClick={() => onAdd(picked)}>
          {picked.length > 0 ? `Add ${picked.length}` : 'Add'}
        </Button>
      </div>
      <RoutinePickList routines={routines} selected={picked.map((r) => r.id)} onSelect={toggle}>
        <OfflineDisabledWrap message="Creating a routine needs a connection.">
          <Button variant="ghost" className="program-pick-new" onClick={() => onMakeNew(picked)}>
            <IconPlus size={16} />
            Make a new routine
          </Button>
        </OfflineDisabledWrap>
        {routines.length > 0 && <SectionLabel className="program-pick-label">Your routines</SectionLabel>}
      </RoutinePickList>
    </section>
  );
}
