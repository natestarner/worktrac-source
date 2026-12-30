import { useState } from 'react';
import { useExercises } from '../../hooks/useExercises';
import { routineFacts } from '../../utils/routineCard';
import { pictureStep } from '../../utils/programWords';
import ExerciseThumb from '../shared/ExerciseThumb';
import SearchInput from '../shared/SearchInput';
import SectionLabel from '../shared/SectionLabel';

// The routines to pick from, for a program: a search, then what the program has already and the person's others
// (routineChoices.js), one row each. The rows are the exercise search's (ExerciseSearchResults), numbered in the
// order they are ticked when `selected` is given, which is the order they join the week. Without it, tapping one
// picks it. `copies`: picking one of theirs gives the program a copy, and the list says so.
export default function RoutinePickList({ choices, copies = false, selected = null, onSelect, children }) {
  const [term, setTerm] = useState('');
  const { exercises } = useExercises();
  const exerciseById = new Map((exercises ?? []).map((e) => [e.id, e]));
  const words = term.trim().toLowerCase();
  const matching = (list) => (words ? list.filter((r) => r.name.toLowerCase().includes(words)) : list);
  const groups = [
    { key: 'own', label: 'In this program', routines: matching(choices.own) },
    { key: 'yours', label: 'Your routines', note: copies ? 'The program gets its own copy of each one.' : null, routines: matching(choices.yours) },
  ].filter((group) => group.routines.length > 0);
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
      {groups.length === 0 && <p className="program-pick-none">{words ? 'No routines match.' : 'No routines yet.'}</p>}
      {groups.map((group) => (
        <section key={group.key} className="program-pick-group" aria-label={group.label}>
          <SectionLabel className="program-pick-label">{group.label}</SectionLabel>
          {group.note && <p className="program-pick-note">{group.note}</p>}
          <div className="routine-list">
            {group.routines.map((r) => {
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
        </section>
      ))}
    </>
  );
}
