import { useId, useState } from 'react';
import { searchExercises } from '../../utils/exerciseSearch';
import ExerciseSearchResults from './ExerciseSearchResults';
import ExerciseThumb from './ExerciseThumb';
import Modal from './Modal';
import SearchInput from './SearchInput';
import { IconChevronDown } from './icons';

// Below this many the whole list is in view, and a search field is only in the way.
const SEARCH_FROM = 8;

// Choosing one of a person's own exercises: a field that shows it with its picture, and a sheet to change it.
// For a few short choices use Select (the phone's own wheel); this is for a list long enough to search, where
// a wheel of names is slow and shows no pictures.
//
// `exercises` are catalog rows ({ id, name, imageKey, ... }) in the order to list them; a search ranks its
// matches as the Log screen's does.
//
// The button is named for what it does, with the exercise as its description: a name holding the exercise's
// would make every lookup of that exercise on the page ambiguous (ExerciseSearchResults' header).
export default function ExerciseSelect({ exercises, value, onChange }) {
  const nameId = useId();
  const [open, setOpen] = useState(false);
  const [term, setTerm] = useState('');
  // Never another one in its place: it stood under this exercise's picture and numbers (Nate, 2026-12-30).
  const chosen = exercises.find((e) => e.id === value);

  // Without `isGlobal`, which makes a search hide a library exercise behind the household's own of the same name:
  // right when picking what to log, wrong here, where both have been logged and each has its own numbers.
  const found = term.trim() ? searchExercises(exercises.map((e) => ({ ...e, isGlobal: undefined })), term) : exercises;

  function close() {
    setOpen(false);
    setTerm('');
  }

  return (
    <>
      <button
        type="button"
        className="exercise-select pressable pressable-subtle"
        aria-label="Choose an exercise"
        aria-describedby={nameId}
        aria-haspopup="dialog"
        onClick={() => setOpen(true)}
      >
        {chosen && <ExerciseThumb exercise={chosen} />}
        <span id={nameId} className="exercise-select-name">{chosen?.name ?? 'Choose an exercise'}</span>
        <IconChevronDown size={18} />
      </button>
      {open && (
        // Focus on the dialog, not the search field: a keyboard rising over the list would hide what most
        // people came to tap.
        <Modal title="Choose an exercise" onClose={close} align="bottom" width={480} initialFocus="dialog">
          <div className="exercise-select-sheet">
            {exercises.length >= SEARCH_FROM && (
              <SearchInput
                type="search"
                inputMode="search"
                enterKeyHint="search"
                autoCapitalize="none"
                autoCorrect="off"
                aria-label="Search your exercises"
                placeholder="Search your exercises"
                value={term}
                onChange={(e) => setTerm(e.target.value)}
                onClear={() => setTerm('')}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') e.currentTarget.blur();
                }}
                className="exercise-select-search"
              />
            )}
            <ExerciseSearchResults
              results={found}
              term={term}
              current={chosen?.id}
              plain
              onSelect={(id) => {
                close();
                onChange(id);
              }}
              emptyMessage="None of your exercises match."
            />
          </div>
        </Modal>
      )}
    </>
  );
}
