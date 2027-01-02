import { useState } from 'react';
import { useAppState } from '../../context/AppStateContext';
import { useExercises } from '../../hooks/useExercises';
import { useSomebodyElse } from '../../hooks/useSomebodyElse';
import { routineFacts } from '../../utils/routineCard';
import { pictureStep } from '../../utils/programWords';
import ExerciseThumb from '../shared/ExerciseThumb';
import Modal from '../shared/Modal';
import SearchInput from '../shared/SearchInput';
import SectionLabel from '../shared/SectionLabel';
import MenuRow from './MenuRow';

// The routines to pick from, for a program: a search, then what only this program has and every one of the person's
// own (routineChoices.js), one row each. The rows are the exercise search's (ExerciseSearchResults), numbered in the
// order they are ticked when `selected` is given, which is the order they join the week. Without it, tapping one
// picks it. `copies`: picking one of theirs gives the program a copy, and the list says so. A routine edited since the
// program got it has two versions, and picking it asks which: "clear to someone that isn't familiar with the app ...
// why is there two routines, why is one different" (Nate, 2026-12-31).
export default function RoutinePickList({ choices, copies = false, selected = null, onSelect, children }) {
  const { activePersonId } = useAppState();
  const somebodyElse = useSomebodyElse(activePersonId);
  const [term, setTerm] = useState('');
  const [asking, setAsking] = useState(null);
  const { exercises } = useExercises();
  const exerciseById = new Map((exercises ?? []).map((e) => [e.id, e]));
  const words = term.trim().toLowerCase();
  const matching = (list) => (words ? list.filter((r) => r.name.toLowerCase().includes(words)) : list);
  const groups = [
    { key: 'own', label: 'Only in this program', routines: matching(choices.own) },
    { key: 'yours', label: somebodyElse ? `${somebodyElse}’s routines` : 'Your routines', note: copies ? `Changing a program never changes ${somebodyElse ? 'these' : 'your own'} routines.` : null, routines: matching(choices.yours) },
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
              const place = selected ? selected.findIndex((choice) => r.versions.some((v) => v.choice === choice)) + 1 : 0;
              const only = place > 0 ? r.versions.find((v) => v.choice === selected[place - 1]) : r.versions.length === 1 ? r.versions[0] : null;
              const shown = only ?? r;
              const step = pictureStep(shown);
              const facts = routineFacts(shown, exerciseById);
              return (
                <div key={r.id} className={`exercise-result${place ? ' exercise-result--selected' : ''}`}>
                  <button
                    type="button"
                    className="exercise-result-button"
                    aria-label={r.name}
                    aria-pressed={selected ? place > 0 : undefined}
                    onClick={() => (only ? onSelect(only) : setAsking(r))}
                  >
                    <ExerciseThumb exercise={step ? (exerciseById.get(step.exerciseId) ?? { name: step.exerciseName }) : null} />
                    <span className="exercise-result-text">
                      <span className="exercise-result-name">{r.name}</span>
                      <span className="exercise-result-detail">{!only ? `${r.versions.length} versions` : `${facts.lead} · ${only.says ? `${only.here ? 'in' : 'from'} ${placeOf(only)}` : facts.rest[0]}`}</span>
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
      {asking && (
        <WhichVersion
          routine={asking}
          onPick={(version) => {
            setAsking(null);
            onSelect(version);
          }}
          onClose={() => setAsking(null)}
        />
      )}
    </>
  );
}

// "Week 1", "this program" where it is in no week or in too many to name.
function placeOf({ here, weeks }) {
  if (!here) return 'Routines tab';
  if (weeks.length === 0 || weeks.length > 3) return 'this program';
  return `week${weeks.length > 1 ? 's' : ''} ${weeks.join(', ').replace(/, (?=\d+$)/, ' and ')}`;
}

function WhichVersion({ routine: { name, versions }, onPick, onClose }) {
  const why = versions.every((v) => v.onlyTargets)
    ? `The targets for ${name} are different in this program.`
    : versions.some((v) => v.editedInProgram)
    ? `${name} was edited in this program, which doesn’t change your own.`
    : `${name} was edited after it was added to this program.`;
  return (
    <Modal title={`Which ${name}?`} onClose={onClose} align="bottom" width={480} initialFocus="dialog">
      <p className="program-sheet-sub">{`${why} So there are ${versions.length === 2 ? 'two' : versions.length} now.`}</p>
      <div className="routine-menu" role="group" aria-label={`Versions of ${name}`}>
        {versions.map((v) => (
          <MenuRow
            key={v.choice}
            label={`The one ${v.here ? 'in' : 'on your'} ${placeOf(v)}`}
            hint={v.says}
            onClick={() => onPick(v)}
          />
        ))}
      </div>
    </Modal>
  );
}
