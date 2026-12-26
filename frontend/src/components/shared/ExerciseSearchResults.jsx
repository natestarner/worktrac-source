import { useId } from 'react';
import { detailLine, highlightMatches } from '../../utils/exerciseSearch';
import IconButton from './IconButton';
import ExerciseThumb from './ExerciseThumb';
import { IconCheck, IconInfo } from './icons';

// Ranked exercise search results, rendered as a traditional single-column list (one result per
// row) rather than the wrapped chip layout used for Favorites/Previously Logged -- that
// distinction matters once a query can return many matches, and keeps "pick one of these curated
// exercises" visually separate from "here's what matched your search". Styled after the row list
// in HistoryTab.jsx (card container, rows divided by a bottom border) for consistency with the
// rest of the app.
//
// Each row: the exercise's drawn thumbnail (ExerciseThumb; a dumbbell for one without), its name,
// and ONE muted line under it (utils/exerciseSearch.js#detailLine). The thumbnail is inside the button, so tapping
// the picture chooses the exercise like tapping the name.
//
// That second line is not part of the accessible name, which stays the exercise's name exactly.
//
// `onPreview` (optional) adds a "Preview exercise" button at the end of each row, which opens the
// exercise's muscles and how-to video (components/exercise/ExercisePreview.jsx) without choosing
// it. ⚠️ Its accessible name must NOT contain the exercise's name: specs click a result by
// `getByRole('button', { name: 'Barbell Bench Press' })`, and Playwright matches names by
// substring, so "Preview Barbell Bench Press" would make every one of those ambiguous. The
// exercise is named to a screen reader through `aria-describedby` instead.
//
// Per-row styles are CSS classes (index.css, "Exercise search results"), not style objects: the
// search screen draws the whole library (~200 rows) at once, and React applies an inline style one
// property at a time (the same lesson as History's blocks, frontend-core.md).
//
// `selected` (optional): the ids picked so far, IN THE ORDER PICKED, for a screen that picks several
// (the routine builder's Add exercises). Each row then says whether it is picked (aria-pressed) and
// shows its place in that order, which is the order the exercises join the routine. The accessible
// name is untouched, for the reason above. Without `selected` a row is a plain button, as before.
//
// `current` (optional): the one already chosen, for a screen that changes it (ExerciseSelect). It gets a check.
// `plain`: no card around the rows and, until something is typed, no second line, for a list of a person's own
// exercises inside a sheet.
export default function ExerciseSearchResults({
  results,
  term,
  onSelect,
  onPreview = null,
  emptyMessage,
  selected = null,
  current,
  plain = false,
}) {
  const idPrefix = useId();
  if (results.length === 0) {
    return <div style={emptyStyle}>{emptyMessage}</div>;
  }

  return (
    <div style={plain ? undefined : cardStyle}>
      {results.map((ex) => {
        const place = selected ? selected.indexOf(ex.id) + 1 : 0;
        return (
        <div key={ex.id} className={`exercise-result${place ? ' exercise-result--selected' : ''}`}>
          <button
            id={`${idPrefix}-${ex.id}`}
            onClick={() => onSelect(ex.id)}
            aria-pressed={selected ? place > 0 : undefined}
            aria-current={current !== undefined && ex.id === current ? 'true' : undefined}
            // Splitting the name across sibling <span>s for highlighting makes browsers insert a
            // space at each element boundary when computing the accessible name (e.g. "Cable Fly"
            // -> "Ca ble Fly" for a "ca" query) -- pin it back to the real name explicitly.
            aria-label={ex.name}
            className="exercise-result-button"
          >
            <ExerciseThumb exercise={ex} />
            <span className="exercise-result-text">
              <span className="exercise-result-name">
                {highlightMatches(ex.name, term).map((seg, j) => (
                  <span key={j} className={seg.matched ? 'exercise-result-match' : undefined}>
                    {seg.text}
                  </span>
                ))}
              </span>
              {(!plain || term.trim()) && <DetailLine ex={ex} term={term} />}
            </span>
            {current !== undefined && ex.id === current && (
              <span className="exercise-result-current">
                <IconCheck size={20} />
              </span>
            )}
            {selected && (
              <span className={`exercise-result-pick${place ? ' exercise-result-pick--on' : ''}`} aria-hidden="true">
                {place || ''}
              </span>
            )}
          </button>
          {onPreview && (
            <IconButton
              icon={IconInfo}
              label="Preview exercise"
              aria-describedby={`${idPrefix}-${ex.id}`}
              onClick={() => onPreview(ex)}
            />
          )}
        </div>
        );
      })}
    </div>
  );
}

function DetailLine({ ex, term }) {
  const text = detailLine(ex, term);
  return text ? <span className="exercise-result-detail">{text}</span> : null;
}

const cardStyle = {
  background: 'var(--color-surface)',
  border: '1px solid var(--color-border)',
  borderRadius: 16,
  padding: '4px 16px',
  marginBottom: 20,
};

const emptyStyle = { textAlign: 'center', padding: 'var(--space-8) var(--space-5)', color: 'var(--color-muted)', fontSize: 'var(--text-base)' };
