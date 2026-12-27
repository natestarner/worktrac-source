import { useState } from 'react';
import { FIELD_LIMITS } from '../../utils/fieldLimits';
import Button from '../shared/Button';
import IconButton from '../shared/IconButton';
import Input from '../shared/Input';
import Modal from '../shared/Modal';
import { IconClose, IconPlus } from '../shared/icons';
import { ExerciseOptions, OtherExercises } from '../swap/ExerciseOptions';
import { ALTERNATIVES_MAX, checkedExerciseId } from './routineDraft';

// A step's alternatives in the builder (V182). The list is the routine's, and everyone doing it sees it;
// the check is this person's own, and the targets under it are for the exercise checked. On a routine
// somebody else manages only the check can be changed.
export default function StepAlternatives({ row, position, locked, exerciseOf, catalog, stillDoing, onChoose, onAdd, onRemove, onNote }) {
  const [adding, setAdding] = useState(false);
  const [writing, setWriting] = useState(null);
  const nameOf = (id) => exerciseOf(id)?.name ?? 'Exercise';
  const others = row.alternatives ?? [];
  const checked = checkedExerciseId(row);
  const options = [{ exerciseId: row.exerciseId }, ...others];
  // Theirs, but not the routine's: picked from all exercises, or taken off the routine since.
  if (!options.some((o) => o.exerciseId === checked)) options.push({ exerciseId: checked, theirs: true });
  const isAlternative = (id) => others.some((o) => o.exerciseId === id);

  const addSheet = adding && (
    <Modal align="bottom" width={480} title="Add an alternative" onClose={() => setAdding(false)} initialFocus="dialog">
      <p className="exercise-options-hint">In place of {nameOf(row.exerciseId)}</p>
      <OtherExercises
        adding
        exercise={exerciseOf(row.exerciseId)}
        catalog={catalog}
        leaveOut={[row.exerciseId, ...others.map((o) => o.exerciseId)]}
        onPick={({ exerciseId }) => {
          onAdd(row.key, exerciseId);
          setAdding(false);
        }}
      />
    </Modal>
  );

  if (options.length === 1) {
    if (locked) return null;
    return (
      <>
        <button
          type="button"
          className="routine-step-setting routine-targets-add pressable"
          aria-label={`Add an alternative: ${position}`}
          onClick={() => setAdding(true)}
        >
          <span>Alternatives</span>
          <span className="routine-step-setting-value">Add</span>
        </button>
        {addSheet}
      </>
    );
  }

  return (
    <div className="step-alternatives" role="group" aria-label={`${locked ? 'Your exercise' : 'Alternatives'}: ${position}`}>
      <span className="routine-builder-label">{locked ? 'Your exercise' : 'Alternatives'}</span>
      <p className="exercise-options-hint">
        {locked ? "Pick the one you do. It's used every time." : 'People choose the one they do. The check is only yours.'}
      </p>
      <ExerciseOptions
        label={locked ? 'Your exercise' : 'Alternatives'}
        options={options.map((o) => ({ ...o, exerciseName: nameOf(o.exerciseId) }))}
        value={checked}
        onPick={({ exerciseId }) => onChoose(row.key, exerciseId)}
        exerciseOf={exerciseOf}
        end={({ exerciseId }) =>
          !locked &&
          isAlternative(exerciseId) && (
            <IconButton icon={IconClose} label={`Remove ${nameOf(exerciseId)}`} onClick={() => onRemove(row.key, exerciseId, nameOf(exerciseId))} />
          )
        }
        under={
          locked
            ? null
            : ({ exerciseId, note }) =>
                isAlternative(exerciseId) && (
                  <AlternativeNote
                    name={nameOf(exerciseId)}
                    note={note}
                    writing={writing === exerciseId}
                    onWrite={() => setWriting(exerciseId)}
                    onChange={(text) => onNote(row.key, exerciseId, text)}
                    onDone={() => setWriting(null)}
                  />
                )
        }
      />
      {stillDoing && (
        <p className="exercise-options-hint swap-stay" role="status">
          {stillDoing}
        </p>
      )}
      {!locked && others.length < ALTERNATIVES_MAX && (
        <Button variant="ghost" size="sm" className="step-alternatives-add" onClick={() => setAdding(true)}>
          <IconPlus size={16} />
          Add an alternative
        </Button>
      )}
      {addSheet}
    </div>
  );
}

// The alternative's own note, written on its own row: why somebody would choose it, or how to do it. In
// the draft as it is typed, like every field here; OK only puts the box away.
function AlternativeNote({ name, note, writing, onWrite, onChange, onDone }) {
  if (writing) {
    return (
      <div className="alternative-note-field">
        <Input
          autoFocus
          value={note ?? ''}
          aria-label={`Note for ${name}`}
          placeholder="Why or how, e.g. No bar needed"
          maxLength={FIELD_LIMITS.alternativeNote}
          autoComplete="off"
          enterKeyHint="done"
          onChange={(e) => onChange(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') onDone();
          }}
        />
        <Button variant="ghost" size="sm" onClick={onDone}>
          OK
        </Button>
      </div>
    );
  }
  const text = note?.trim();
  return (
    <button
      type="button"
      className={`alternative-note pressable${text ? ' alternative-note--written' : ''}`}
      aria-label={text ? `Edit the note for ${name}: ${text}` : `Add a note for ${name}`}
      onClick={onWrite}
    >
      {text || 'Add a note'}
    </button>
  );
}
