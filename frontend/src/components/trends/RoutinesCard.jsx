import { useMemo, useState } from 'react';
import { useViewerZone } from '../../hooks/useViewerZone';
import { filterRoutines } from '../../utils/routineCard';
import { routineExercises } from '../../utils/routineTrends';
import Card from '../shared/Card';
import ChartHelp from '../shared/ChartHelp';
import Modal from '../shared/Modal';
import SearchInput from '../shared/SearchInput';
import { IconChevronRight } from '../shared/icons';
import Dotted from './Dotted';
import RoutineTile from './RoutineTile';
import WeekMarks from './WeekMarks';
import { ROUTINE_LIST_HELP } from './chartHelp';
import { lastText, timesText, upCount, withWords } from './routineWords';

// The routines done in the period, the most done first: how often, when last, and how many of its exercises went up. A
// tap opens the routine's own page (TrendsRoutinePage). `routines` are utils/routineTrends.js#routinesInPeriod's; with
// none there is no card, since most people log without one and an empty card would only be a nudge.

// ExerciseList's rule: below this many, a search field is only in the way.
const SEARCH_FROM = 8;

function RoutineRow({ entry, weeks, windowStart, catalogById, styles, unit, end, onOpen }) {
  const zone = useViewerZone();
  const up = useMemo(
    () => upCount(withWords(routineExercises(entry, { weeks, zone, now: Date.now(), windowStart, styles }), unit, styles)),
    [entry, weeks, windowStart, styles, unit, zone],
  );
  return (
    <li>
      <button type="button" className="trends-row pressable pressable-subtle" onClick={() => onOpen(entry.routineId)}>
        <RoutineTile entry={entry} catalogById={catalogById} />
        <span className="trends-row-text">
          <span className="trends-row-name">{entry.name}</span>{' '}
          <span className="trends-row-detail">
            <Dotted parts={[<b key="times">{timesText(entry.inPeriod.length)}</b>, lastText(entry.inPeriod[0].startedAt)]} />
          </span>
          {up && (
            <>
              {' '}
              <span className="trends-row-detail is-better">
                {up.up} of {up.of} {up.of === 1 ? 'exercise' : 'exercises'} up
              </span>
            </>
          )}
        </span>
        {end ?? <WeekMarks marks={entry.marks} />}
      </button>
    </li>
  );
}

export default function RoutinesCard({ routines, period, count, ...row }) {
  const [showingAll, setShowingAll] = useState(false);
  if (routines.length === 0) return null;
  return (
    <Card as="section" flush className="trends-list" data-testid="routines-card">
      <div className="trends-card-head">
        <h2 className="trends-card-title">Your routines &middot; {period}</h2>
        <ChartHelp help={ROUTINE_LIST_HELP} />
      </div>
      <ul className="trends-rows">
        {routines.slice(0, count).map((entry) => (
          <RoutineRow key={entry.routineId} entry={entry} {...row} />
        ))}
      </ul>
      {routines.length > count && (
        <button type="button" className="trends-list-all pressable" aria-haspopup="dialog" onClick={() => setShowingAll(true)}>
          All {routines.length} routines <IconChevronRight size={16} />
        </button>
      )}
      {showingAll && <RoutinesSheet title="Your routines" routines={routines} {...row} onClose={() => setShowingAll(false)} />}
    </Card>
  );
}

// All of them, from the card, and from a routine's page to change to another.
export function RoutinesSheet({ title, routines, onClose, ...row }) {
  const [term, setTerm] = useState('');
  // The words the Routines tab finds one by: its name, its tags, "timed", who it is from.
  const exerciseOf = (id) => row.catalogById?.get(id);
  const found = routines.filter((entry) => filterRoutines([entry.routine ?? { name: entry.name }], { query: term, exerciseOf }).length);
  return (
    <Modal title={title} onClose={onClose} align="bottom" width={560} initialFocus="dialog">
      <div className="exercise-select-sheet">
        {routines.length >= SEARCH_FROM && (
          <SearchInput
            type="search"
            inputMode="search"
            enterKeyHint="search"
            autoCapitalize="none"
            autoCorrect="off"
            aria-label="Search your routines"
            placeholder="Search your routines"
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
          {found.map((entry) => (
            <RoutineRow key={entry.routineId} entry={entry} {...row} end={<IconChevronRight size={16} />} />
          ))}
        </ul>
        {found.length === 0 && <p className="trends-sheet-note">None of your routines match.</p>}
      </div>
    </Modal>
  );
}
