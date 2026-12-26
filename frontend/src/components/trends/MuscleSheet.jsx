import Modal from '../shared/Modal';
import { IconChevronRight } from '../shared/icons';
import { setsLabel } from '../../utils/muscleSets';
import { ExerciseRow } from './ExerciseList';

// What is behind one muscle's row: the exercises that worked it in the period, each with the sets it added, so the
// two lists add up to the number that was tapped. `exercises` is utils/muscleSets.js#exercisesForMuscle's.
export default function MuscleSheet({ muscle, exercises, period, catalogById, onOpen, onClose }) {
  const { mainly, helped } = exercises;
  const total = [...mainly, ...helped].reduce((sum, e) => sum + e.sets, 0);
  const list = (rows) => (
    <ul className="trends-rows trends-rows--sheet">
      {rows.map((row) => (
        <ExerciseRow
          key={row.exerciseId}
          exercise={row}
          catalogById={catalogById}
          onOpen={onOpen}
          end={
            <>
              <span className="trends-row-number">
                {row.sets.toLocaleString('en-US')}
                <span className="sr-only"> {row.sets === 1 ? 'set' : 'sets'}</span>
              </span>
              <IconChevronRight size={16} />
            </>
          }
        />
      ))}
    </ul>
  );
  return (
    <Modal title={muscle.name} onClose={onClose} align="bottom" width={560} initialFocus="dialog">
      <p className="trends-sheet-note">
        {total === 0 ? `No sets, ${period}.` : `${setsLabel(total)} · ${period}`}
      </p>
      {mainly.length > 0 && (
        <>
          <h3 className="trends-card-title trends-sheet-heading">Mainly worked by</h3>
          {list(mainly)}
        </>
      )}
      {helped.length > 0 && (
        <>
          <h3 className="trends-card-title trends-sheet-heading">
            Helped by <span>&middot; each set counts as half</span>
          </h3>
          {list(helped)}
        </>
      )}
    </Modal>
  );
}
