import { useProgramProgress } from '../../hooks/useProgramProgress';
import { usePrograms } from '../../hooks/usePrograms';
import { useRoutines } from '../../hooks/useRoutines';
import { formatDay } from '../../utils/dateRange';
import { toLocalDateStr } from '../../utils/datetime';
import { planOf } from '../../utils/programPlan';
import { count, doneText } from '../../utils/programWords';
import Card from '../shared/Card';
import { IconChevronRight } from '../shared/icons';
import Facts from '../shared/Facts';
import RoutineTile from './RoutineTile';

// The program this person is doing, in one row: where they are and how much of it went up. A finished one stays until
// they start another; with none there is no card. A tap opens its page, which has the exercises.
export default function ProgramCard({ personId, catalogById, onOpen }) {
  const { active: program } = usePrograms(personId);
  const { up, rows, week } = useProgramProgress(personId, program);
  const { everyRoutine } = useRoutines(personId);
  if (!program) return null;
  const plan = planOf(program);
  const facts = plan.finished
    ? [<b key="where">Finished {formatDay(toLocalDateStr(plan.lastAt))}</b>, count(plan.done, 'workout')]
    : [<b key="where">Week {plan.current?.number} of {plan.weeks.length}</b>, doneText(plan)];
  return (
    <Card as="section" flush className="trends-list" data-testid="program-card">
      <div className="trends-card-head">
        <h2 className="trends-card-title">Your program</h2>
      </div>
      <ul className="trends-rows">
        <li>
          <button type="button" className="trends-row pressable pressable-subtle" onClick={() => onOpen(program.id)}>
            <RoutineTile entry={{ routine: everyRoutine.find((r) => r.id === program.workouts[0]?.routineId), times: [] }} catalogById={catalogById} />
            <span className="trends-row-text">
              <span className="trends-row-name">{program.name}</span>{' '}
              <span className="trends-row-detail">
                <Facts parts={facts} />
              </span>
              {up > 0 && (
                <>
                  {' '}
                  <span className="trends-row-detail is-better">
                    {up} of {rows.length} up since week {week}
                  </span>
                </>
              )}
            </span>
            <IconChevronRight size={16} />
          </button>
        </li>
      </ul>
    </Card>
  );
}
