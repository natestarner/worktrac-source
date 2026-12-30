import { useMemo, useState } from 'react';
import { searchExercises } from '../../utils/exerciseSearch';
import Card from '../shared/Card';
import ChartHelp from '../shared/ChartHelp';
import ExerciseThumb from '../shared/ExerciseThumb';
import Modal from '../shared/Modal';
import SearchInput from '../shared/SearchInput';
import { IconChevronRight } from '../shared/icons';
import Sparkline from './Sparkline';
import { EXERCISE_LIST_HELP } from './chartHelp';
import { headline } from './exerciseChart';

// The exercises trained in the period, most trained first: how each one's headline moved, and its line. A tap opens
// its own page. `exercises` are utils/exerciseProgress.js#exercisesInPeriod's.

// Below this many the whole list is in view, and a search field is only in the way (ExerciseSelect's rule).
const SEARCH_FROM = 8;

// One exercise as a row to tap, with whatever goes at its end. Shared by the sheets, so they all look alike.
export function ExerciseRow({ exercise, catalogById, detail, end, onOpen }) {
  const { exerciseId, name } = exercise;
  return (
    <li>
      <button type="button" className="trends-row pressable pressable-subtle" onClick={() => onOpen(exerciseId)}>
        <ExerciseThumb exercise={catalogById.get(exerciseId) ?? { id: exerciseId, name }} />
        <span className="trends-row-text">
          <span className="trends-row-name">{name}</span>{' '}
          {detail && <span className="trends-row-detail">{detail}</span>}
        </span>
        {end}
      </button>
    </li>
  );
}

export function Change({ words }) {
  if (words.note) return words.text;
  return (
    <>
      <b className={`unbroken${words.better ? ' is-better' : ''}`}>{words.text}</b> <span className="unbroken">{words.detail}</span>
    </>
  );
}

export default function ExerciseList({ exercises, period, count, catalogById, styles, unit, onOpen }) {
  const [showingAll, setShowingAll] = useState(false);
  const rows = useMemo(
    () => exercises.map((e) => ({ ...e, words: headline(e, unit, styles.get(e.exerciseId) ?? null) })),
    [exercises, unit, styles],
  );
  // Nothing with a number yet, as after a timed bodyweight routine: no card, rather than a heading over nothing.
  if (rows.length === 0) return null;
  return (
    <Card as="section" flush className="trends-list">
      <div className="trends-card-head">
        <h2 className="trends-card-title">Your exercises &middot; {period}</h2>
        <ChartHelp help={EXERCISE_LIST_HELP} />
      </div>
      <ul className="trends-rows">
        {rows.slice(0, count).map((row) => (
          <ExerciseRow
            key={row.exerciseId}
            exercise={row}
            catalogById={catalogById}
            detail={<Change words={row.words} />}
            end={<Sparkline series={row.words.series} />}
            onOpen={onOpen}
          />
        ))}
      </ul>
      {rows.length > count && (
        <button type="button" className="trends-list-all pressable" aria-haspopup="dialog" onClick={() => setShowingAll(true)}>
          All {rows.length} exercises <IconChevronRight size={16} />
        </button>
      )}
      {showingAll && (
        <AllExercises rows={rows} catalogById={catalogById} onOpen={onOpen} onClose={() => setShowingAll(false)} />
      )}
    </Card>
  );
}

function AllExercises({ rows, catalogById, onOpen, onClose }) {
  const [term, setTerm] = useState('');
  const byId = new Map(rows.map((row) => [row.exerciseId, row]));
  const found = term.trim()
    ? searchExercises(
        // Without `isGlobal`, for the reason ExerciseSelect gives: both of two with one name have their own line.
        rows.map((row) => ({ ...catalogById.get(row.exerciseId), id: row.exerciseId, name: row.name, isGlobal: undefined })),
        term,
      ).map((e) => byId.get(e.id))
    : rows;
  return (
    <Modal title="Your exercises" onClose={onClose} align="bottom" width={560} initialFocus="dialog">
      <div className="exercise-select-sheet">
        {rows.length >= SEARCH_FROM && (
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
        <ul className="trends-rows trends-rows--sheet">
          {found.map((row) => (
            <ExerciseRow
              key={row.exerciseId}
              exercise={row}
              catalogById={catalogById}
              detail={<Change words={row.words} />}
              end={<IconChevronRight size={16} />}
              onOpen={onOpen}
            />
          ))}
        </ul>
        {found.length === 0 && <p className="trends-sheet-note">None of your exercises match.</p>}
      </div>
    </Modal>
  );
}
