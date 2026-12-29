import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useKeepPlace } from '../../hooks/useListScroll';
import { useProgramProgress } from '../../hooks/useProgramProgress';
import Card from '../shared/Card';
import ExerciseThumb from '../shared/ExerciseThumb';
import SectionLabel from '../shared/SectionLabel';
import { IconChevronDown } from '../shared/icons';
import Sparkline from '../trends/Sparkline';
import { trendsExercisePath } from '../trends/trendsRoutes';

const ROWS = 3;

// On a program's page: each exercise's best set the first time against the best since, from its own workouts only.
// Nothing until something has been done twice.
export default function ProgramProgress({ personId, program, exerciseById }) {
  const { week, up, rows } = useProgramProgress(personId, program);
  const [all, setAll] = useState(false);
  const navigate = useNavigate();
  const keepPlace = useKeepPlace();
  if (rows.length === 0) return null;

  function open(exerciseId) {
    keepPlace();
    navigate(trendsExercisePath(exerciseId), { state: { from: 'program' } });
  }

  return (
    <>
      <div className="picker-section-head program-week-head">
        <SectionLabel>Since week {week}</SectionLabel>
        {up > 0 && <span className="program-row-sub">{up} of {rows.length} up</span>}
      </div>
      <Card as="section" flush className="trends-list program-progress" aria-label={`Since week ${week}`}>
        <ul className="trends-rows">
          {rows.slice(0, all ? undefined : ROWS).map((row) => (
            <li key={row.exerciseId}>
              <button type="button" className="trends-row pressable pressable-subtle" onClick={() => open(row.exerciseId)}>
                <ExerciseThumb exercise={exerciseById.get(row.exerciseId) ?? { id: row.exerciseId }} />
                <span className="trends-row-text">
                  <span className="trends-row-name">{row.name}</span>{' '}
                  <span className={`trends-row-detail${row.up ? ' is-better' : ''}`}>{row.text}</span>
                </span>
                <Sparkline series={row.series} />
              </button>
            </li>
          ))}
        </ul>
        {!all && rows.length > ROWS && (
          <button type="button" className="trends-list-all pressable" onClick={() => setAll(true)}>
            All {rows.length} exercises <IconChevronDown size={16} />
          </button>
        )}
      </Card>
    </>
  );
}
