import { useDeferredValue, useMemo, useState } from 'react';
import { detailLine, searchable, searchExercises } from '../../utils/exerciseSearch';
import { sameMuscles } from '../../utils/muscles';
import ExerciseThumb from '../shared/ExerciseThumb';
import SearchInput from '../shared/SearchInput';
import SectionLabel from '../shared/SectionLabel';
import { IconCheck, IconPlus } from '../shared/icons';

// One exercise out of a few, drawn the same everywhere it is asked (utils/stepAlternatives.js#stepOptions):
// the builder, the routine's own page, a shared routine, the timed player, its review and the Log page.
// Each row is its picture, its name, a quiet line under it and the alternative's own note.
//
// Without `onPick` the rows are only to look at (a shared routine, before it is added). `end` draws what
// goes at a row's end (the builder's X), `under` what goes beneath it (the builder's note).
export function ExerciseOptions({ options, value = null, onPick = null, exerciseOf, detailOf = null, label, end = null, under = null }) {
  return (
    <ul className="exercise-options" aria-label={label}>
      {options.map((option) => {
        const on = value != null && String(option.exerciseId) === String(value);
        const detail = detailOf?.(option);
        const body = (
          <>
            {onPick && (
              <span className="exercise-option-mark" aria-hidden="true">
                <IconCheck size={14} />
              </span>
            )}
            <ExerciseThumb exercise={exerciseOf(option.exerciseId) ?? { name: option.exerciseName }} />
            <span className="exercise-option-text">
              <span className="exercise-option-name">{option.exerciseName}</span>
              {detail && <span className="exercise-option-detail">{detail}</span>}
              {!under && option.note && <span className="exercise-option-detail">{option.note}</span>}
            </span>
          </>
        );
        return (
          <li key={option.exerciseId} className={`exercise-option${on ? ' exercise-option--on' : ''}`}>
            <div className="exercise-option-row">
              {onPick ? (
                <button type="button" className="exercise-option-pick pressable" aria-pressed={on} onClick={() => onPick(option)}>
                  {body}
                </button>
              ) : (
                <div className="exercise-option-pick">{body}</div>
              )}
              {end?.(option)}
            </div>
            {under?.(option)}
          </li>
        );
      })}
    </ul>
  );
}

const SAME_SHOWN = 12;

// Any other exercise: the ones for the same muscles, or a search of them all. `leaveOut` are the ids
// already offered above it.
export function OtherExercises({ exercise, catalog, leaveOut = [], onPick, detailOf = null, adding = false }) {
  const [term, setTerm] = useState('');
  const deferredTerm = useDeferredValue(term);
  const searching = deferredTerm.trim().length > 0;
  const same = useMemo(() => (exercise ? sameMuscles(exercise, searchable(catalog)) : []), [exercise, catalog]);
  const found = useMemo(() => (searching ? searchExercises(catalog, deferredTerm) : []), [searching, catalog, deferredTerm]);
  const left = (searching ? found : same).filter((ex) => !leaveOut.some((id) => String(id) === String(ex.id)));
  const shown = left.slice(0, searching ? 40 : SAME_SHOWN);
  return (
    <div className="other-exercises">
      <SearchInput
        value={term}
        onChange={(e) => setTerm(e.target.value)}
        onClear={() => setTerm('')}
        onKeyDown={(e) => {
          if (e.key === 'Enter') e.currentTarget.blur();
        }}
        placeholder="Search all exercises"
        enterKeyHint="search"
        aria-label="Search all exercises"
        autoComplete="off"
        autoCorrect="off"
        spellCheck={false}
      />
      {(searching || shown.length > 0) && <SectionLabel>{searching ? 'Search results' : 'Same muscles'}</SectionLabel>}
      {searching && shown.length === 0 && <p className="exercise-options-hint">{`No other exercises match "${deferredTerm.trim()}".`}</p>}
      {shown.length > 0 && (
        <ul className="exercise-options" aria-label={searching ? 'Search results' : 'Same muscles'}>
          {shown.map((ex) => (
            <li key={ex.id} className="exercise-option">
              <div className="exercise-option-row">
                <button
                  type="button"
                  className="exercise-option-pick pressable"
                  onClick={() => onPick({ exerciseId: ex.id, exerciseName: ex.name, trackingType: ex.trackingType ?? null })}
                >
                  {!adding && <span className="exercise-option-mark" aria-hidden="true" />}
                  <ExerciseThumb exercise={ex} />
                  <span className="exercise-option-text">
                    <span className="exercise-option-name">{ex.name}</span>
                    <span className="exercise-option-detail">{detailOf?.(ex) ?? detailLine(ex, deferredTerm)}</span>
                  </span>
                  {adding && <IconPlus size={20} className="exercise-option-plus" />}
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
