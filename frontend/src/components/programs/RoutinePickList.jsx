import { useState } from 'react';
import { useExercises } from '../../hooks/useExercises';
import { routineFacts } from '../../utils/routineCard';
import { pictureStep } from '../../utils/programWords';
import ExerciseThumb from '../shared/ExerciseThumb';
import SearchInput from '../shared/SearchInput';

// The person's routines to pick from, for a program: a search, then one row each in their own order. The rows are
// the exercise search's (ExerciseSearchResults), numbered in the order they are ticked when `selected` is given,
// which is the order they join the week. Without it, tapping one picks it.
export default function RoutinePickList({ routines, selected = null, onSelect, children }) {
  const [term, setTerm] = useState('');
  const { exercises } = useExercises();
  const exerciseById = new Map((exercises ?? []).map((e) => [e.id, e]));
  const words = term.trim().toLowerCase();
  const shown = words ? routines.filter((r) => r.name.toLowerCase().includes(words)) : routines;
  return (
    <>
      <SearchInput
        type="search"
        value={term}
        onChange={(e) => setTerm(e.target.value)}
        onClear={() => setTerm('')}
        placeholder="Search your routines"
        aria-label="Search your routines"
        enterKeyHint="search"
        autoComplete="off"
      />
      {children}
      {shown.length === 0 ? (
        <p className="program-pick-none">{words ? 'No routines match.' : 'No routines yet.'}</p>
      ) : (
        <div className="routine-list">
          {shown.map((r) => {
            const place = selected ? selected.indexOf(r.id) + 1 : 0;
            const step = pictureStep(r);
            const facts = routineFacts(r, exerciseById);
            return (
              <div key={r.id} className={`exercise-result${place ? ' exercise-result--selected' : ''}`}>
                <button
                  type="button"
                  className="exercise-result-button"
                  aria-label={r.name}
                  aria-pressed={selected ? place > 0 : undefined}
                  onClick={() => onSelect(r)}
                >
                  <ExerciseThumb exercise={step ? (exerciseById.get(step.exerciseId) ?? { name: step.exerciseName }) : null} />
                  <span className="exercise-result-text">
                    <span className="exercise-result-name">{r.name}</span>
                    <span className="exercise-result-detail">{`${facts.lead} · ${facts.rest[0]}`}</span>
                  </span>
                  {selected && (
                    <span className={`exercise-result-pick${place ? ' exercise-result-pick--on' : ''}`} aria-hidden="true">
                      {place || ''}
                    </span>
                  )}
                </button>
              </div>
            );
          })}
        </div>
      )}
    </>
  );
}
