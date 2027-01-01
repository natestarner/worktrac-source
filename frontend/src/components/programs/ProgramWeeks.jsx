import { useArrival } from '../../hooks/useArrival';
import { DONE, SKIPPED } from '../../utils/programPlan';
import { isWeekDone, pictureStep, slotName, weekLine, weekTitle } from '../../utils/programWords';
import { routineFacts } from '../../utils/routineCard';
import Card from '../shared/Card';
import ExerciseThumb from '../shared/ExerciseThumb';
import SectionLabel from '../shared/SectionLabel';
import { IconCheck, IconChevronRight, IconPlay } from '../shared/icons';
import { TICK_PACE, tickOff } from './tickMotion';

// One week of a program open, its workouts (SlotRow) as `children`, then the whole program to open another from, with
// the open one marked: a list of "Other weeks" had a gap where it was (Nate, 2026-12-30). `aside`: what is left of the
// open week, for somebody doing it. `between`: what comes after it and before the list.
export default function ProgramWeeks({ plan, week, onWeek, aside, between = null, children }) {
  return (
    <>
      <div className="picker-section-head program-week-head">
        <SectionLabel>{weekTitle(week)}</SectionLabel>
        {aside && <span className="program-row-sub">{aside}</span>}
      </div>
      {week.note && <p className="program-week-note">{week.note}</p>}
      <Card className="program-list">{children}</Card>
      {between}

      {plan.weeks.length > 1 && (
        <>
          <SectionLabel className="program-week-head">All {plan.weeks.length} weeks</SectionLabel>
          <Card className="program-list">
            {plan.weeks.map((w) => (
              <button
                key={w.number}
                type="button"
                className="program-row pressable"
                aria-current={w === week ? 'true' : undefined}
                onClick={() => onWeek(w.number)}
              >
                <span className="program-row-text">
                  <span className="program-row-name">Week {w.number}</span>
                  <span className="program-row-sub">{weekLine(w)}</span>
                </span>
                {isWeekDone(w) && <StateMark state={DONE} />}
                {w === week ? <span className="program-row-open-now">Showing</span> : <IconChevronRight size={18} />}
              </button>
            ))}
          </Card>
        </>
      )}
    </>
  );
}

// `number`: which workout of the week it is, until it is done: an empty circle there reads as a box to tick (Nate,
// 2027-01-01). `ticks`: the key of the entry that did it, when its tick is still to be shown (tickMotion.js).
function StateMark({ state, number = null, isNext = false, ticks = null }) {
  const ref = useArrival((play, mark) => tickOff(play, mark, ticks), { slower: TICK_PACE, on: ticks != null });
  return (
    <span ref={ref} className={`program-mark${state === DONE ? ' program-mark--done' : ''}${isNext ? ' program-mark--next' : ''}`} aria-hidden="true">
      {!state && number}
      {state === DONE && <IconCheck size={14} />}
      {state === SKIPPED && <span className="program-mark-skipped" />}
    </span>
  );
}

// `isNext` null: a program this person hasn't started, so there is nothing to mark, and an empty circle looks like
// something to tap (Nate, 2026-12-31).
// The name is the row's button, stretched over it (RoutineCard's way), so Start keeps its own taps.
export function SlotRow({ slot, routine, exerciseById, isNext = null, justDone = false, text = null, onOpen, onStart = null, underWay = false, quietStart = false }) {
  const step = pictureStep(routine);
  return (
    <div className="program-row">
      {isNext !== null && <StateMark state={slot.state} number={slot.place} isNext={isNext} ticks={justDone ? slot.entry.key : null} />}
      <ExerciseThumb exercise={step ? (exerciseById.get(step.exerciseId) ?? { name: step.exerciseName }) : null} />
      <span className="program-row-text">
        <button type="button" className="program-row-open" onClick={onOpen}>{slotName(slot)}</button>
        <span className="program-row-sub">{text ?? (routine ? routineFacts(routine, exerciseById).lead : null)}</span>
      </span>
      {onStart ? (
        <button type="button" className={`routine-card-start pressable${quietStart ? ' routine-card-start--quiet' : ''}`} onClick={onStart} aria-label={`${underWay ? 'Open' : 'Start'} ${slot.workout.name}`}>
          {!underWay && <IconPlay size={14} />}
          {underWay ? 'Open' : 'Start'}
        </button>
      ) : (
        <IconChevronRight size={18} />
      )}
    </div>
  );
}
