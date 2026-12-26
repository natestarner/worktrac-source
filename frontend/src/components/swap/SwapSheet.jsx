import { useState } from 'react';
import Button from '../shared/Button';
import Modal from '../shared/Modal';
import Switch from '../shared/Switch';
import { IconChevronRight, IconSearch } from '../shared/icons';
import { ExerciseOptions, OtherExercises } from './ExerciseOptions';

// The rows of a swap: the step's options, then "Something else", which opens every other exercise in
// place. Picking one of those makes it an option (its caller lists it), and closes the list again.
export function SwapChoices({ options, value, onPick, exerciseOf, catalog, detailOf, otherDetailOf, label }) {
  const [more, setMore] = useState(false);
  return (
    <>
      <ExerciseOptions options={options} value={value} onPick={onPick} exerciseOf={exerciseOf} detailOf={detailOf} label={label} />
      {more ? (
        <OtherExercises
          exercise={exerciseOf(options[0]?.exerciseId)}
          catalog={catalog}
          leaveOut={options.map((o) => o.exerciseId)}
          detailOf={otherDetailOf}
          onPick={(exercise) => {
            setMore(false);
            onPick(exercise);
          }}
        />
      ) : (
        <button type="button" className="swap-more pressable" onClick={() => setMore(true)}>
          <IconSearch size={18} />
          <span>Something else</span>
          <IconChevronRight size={18} />
        </button>
      )}
    </>
  );
}

// Swap for today, on the Log page and in a timed routine's review. Its caller holds the pick until Done; the
// X changes nothing. `keep` ({ on, onChange, usual }) offers to make it the exercise used every time; `usual` is what
// next time starts with otherwise.
export default function SwapSheet({ title, onClose, onDone, stay = null, keep = null, children, ...choices }) {
  const doing = choices.options.find((o) => String(o.exerciseId) === String(choices.value));
  return (
    <Modal align="bottom" width={480} title={title} onClose={onClose} initialFocus="dialog">
      <SwapChoices {...choices} label={title} />
      {stay && <p className="exercise-options-hint swap-stay">{stay}</p>}
      {children}
      {keep && (
        <div className="swap-keep">
          <span>
            <strong>Keep for next time</strong>
            <span className="swap-keep-hint">
              {keep.on ? `Next time, this routine starts with ${doing?.exerciseName ?? 'this one'}.` : `Just today. Next time, this routine starts with ${keep.usual}.`}
            </span>
          </span>
          <Switch checked={keep.on} onChange={keep.onChange} label="Keep for next time" />
        </div>
      )}
      <Button variant="primary" fullWidth onClick={onDone} className="swap-done">
        Done
      </Button>
    </Modal>
  );
}
