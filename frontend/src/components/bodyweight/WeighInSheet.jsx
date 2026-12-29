import { useState } from 'react';
import { inUnit, WEIGH_STEP } from '../../utils/bodyWeight';
import { FIELD_LIMITS } from '../../utils/fieldLimits';
import { leaveNumberBox } from '../../utils/typedNumber';
import WeightRepsStepper from '../log/WeightRepsStepper';
import WorkoutWhen from '../log/WorkoutWhen';
import Button from '../shared/Button';
import Modal from '../shared/Modal';

// One day's weight: added, changed or removed. It opens at that day's, or at the last one before it, so most days are a
// tap or two on − and +.
export default function WeighInSheet({ entries, date: openedOn, unit, onSave, onRemove, onClose }) {
  const [date, setDate] = useState(openedOn);
  const [weight, setWeight] = useState(() => startingAt(entries, openedOn, unit));
  const [typing, setTyping] = useState(null);
  // With no weight to start from there is nothing to do but type one, and the box already looks chosen. With
  // one, the keyboard stays away: most days are a tap or two on − and +.
  const [toType] = useState(() => !(weight > 0));
  const existing = entries.find((entry) => entry.date === date);
  const missing = typing === 'empty' || (typing == null && !(weight > 0));
  const step = WEIGH_STEP[unit];
  const moved = (by) => (now) => Math.min(FIELD_LIMITS.maxWeight, Math.max(0, Math.round(((now ?? 0) + by) * 100) / 100));

  function changeDay(day) {
    setDate(day);
    // A day that has one shows it. Otherwise what was typed is for the day just picked.
    if (entries.some((entry) => entry.date === day)) setWeight(startingAt(entries, day, unit));
  }

  function save() {
    if (leaveNumberBox()) return;
    onSave(date, weight);
  }

  return (
    <Modal width={360} title={existing ? 'Change weight' : 'Add weight'} onClose={onClose} initialFocus={toType ? 'first' : 'dialog'}>
      <div className="weigh-in-value">
        <WeightRepsStepper
          label={`Body weight (${unit})`}
          unit={unit}
          hideLabel
          startHere={toType}
          value={weight}
          max={FIELD_LIMITS.maxWeight}
          atMin={!(weight > 0)}
          highlight={missing}
          onDec={() => setWeight(moved(-step))}
          onInc={() => setWeight(moved(step))}
          onChange={setWeight}
          onTypingChange={setTyping}
        />
      </div>
      <WorkoutWhen date={date} onDateChange={changeDay} />
      <div className="when-foot">
        <Button variant="primary" fullWidth disabled={missing} onClick={save}>
          {missing ? 'Enter a weight' : 'Save'}
        </Button>
        {existing && (
          <Button variant="ghost" fullWidth onClick={() => onRemove(date)}>
            Remove this weight
          </Button>
        )}
      </div>
    </Modal>
  );
}

function startingAt(entries, date, unit) {
  const from = entries.find((entry) => entry.date <= date) ?? entries[entries.length - 1];
  return from ? inUnit(from, unit) : null;
}
