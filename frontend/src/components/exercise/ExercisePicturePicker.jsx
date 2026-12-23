import { useDeferredValue, useLayoutEffect, useMemo, useRef, useState } from 'react';
import ExerciseThumb from '../shared/ExerciseThumb';
import SearchInput from '../shared/SearchInput';
import SectionLabel from '../shared/SectionLabel';
import { IconCheck } from '../shared/icons';
import { EXERCISE_ICONS } from '../../utils/exerciseIcons';
import { exerciseImageSrc } from '../../utils/exerciseImage';
import { closestExercises } from '../../utils/exerciseMatch';
import { allSearchableExercises, searchExercises } from '../../utils/exerciseSearch';

// Choose a picture for an exercise of your own: a library exercise's drawing, or a simple icon when
// none fits. Drawn inside the dialog that asked (usePicturePicking), and one tap both chooses and
// goes back.
//
// Order: the closest drawings to the exercise's name, then the icons, then the whole library A-Z. The
// icons come before the long list and stay under every search, so "nothing here fits" always has an
// answer in reach. Everything is read from the cached catalog, so it is the same in every
// connectivity mode; a drawing this device has never shown is ExerciseThumb's dumbbell offline.
//
// Tests: the library has "Close-Grip ..." exercises, so find the dialog's X here with an exact "Close".
export default function ExercisePicturePicker({ exerciseName, catalog, value, onPick }) {
  const [term, setTerm] = useState('');
  const rootRef = useRef(null);
  // The container, not the search field, which would bring up the keyboard over the best matches.
  useLayoutEffect(() => rootRef.current?.focus({ preventScroll: true }), []);

  const drawn = useMemo(() => catalog.filter((row) => row.isGlobal && exerciseImageSrc(row)), [catalog]);
  const closest = useMemo(() => closestExercises(exerciseName, drawn), [exerciseName, drawn]);
  const all = useMemo(() => allSearchableExercises(drawn), [drawn]);
  // The whole library draws just after the tap, so the picker itself opens at once on a phone.
  const showAll = useDeferredValue(true, false);
  const searching = term.trim() !== '';
  const results = searching ? searchExercises(drawn, term) : [];

  // One tile. `key` is the picture's key, which is also what gets saved.
  const tile = (key, name, exercise) => (
    <button key={key} type="button" className="picture-tile pressable" aria-pressed={key === value} onClick={() => onPick(key)}>
      <ExerciseThumb exercise={exercise} />
      {key === value && (
        <span className="picture-tile-check" aria-hidden="true">
          <IconCheck size={12} />
        </span>
      )}
      <span>{name}</span>
    </button>
  );
  const drawings = (rows, label) => (
    <div className="picture-grid" role="group" aria-label={label}>
      {rows.map((row) => tile(row.imageKey, row.name, row))}
    </div>
  );

  return (
    <div ref={rootRef} tabIndex={-1} className="picture-picker">
      <SearchInput
        type="search"
        enterKeyHint="search"
        value={term}
        onChange={(e) => setTerm(e.target.value)}
        onClear={() => setTerm('')}
        placeholder="Search pictures"
        aria-label="Search pictures"
      />
      {searching && results.length > 0 && drawings(results, 'Matching pictures')}
      {searching && results.length === 0 && (
        <p className="picture-picker-note" role="status">
          No drawing matches that. Try another word, or use a simple icon.
        </p>
      )}
      {!searching && closest.length > 0 && (
        <>
          <SectionLabel>Best matches</SectionLabel>
          {drawings(closest, 'Best matches')}
        </>
      )}
      <SectionLabel>Simple icons</SectionLabel>
      <div className="picture-grid picture-grid--icons" role="group" aria-label="Simple icons">
        {EXERCISE_ICONS.map(({ key, name }) => tile(key, name, { name: exerciseName, imageKey: key }))}
      </div>
      {!searching && showAll && all.length > 0 && (
        <>
          <SectionLabel>All pictures</SectionLabel>
          {drawings(all, 'All pictures')}
        </>
      )}
    </div>
  );
}
