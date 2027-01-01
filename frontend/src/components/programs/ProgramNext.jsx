import { toLocalDateStr } from '../../utils/datetime';
import { runSlot } from '../../lib/programEntries';
import { nextDay, planOf, weeksAway } from '../../utils/programPlan';
import { awayText, count, dayAhead, doneText, slotText } from '../../utils/programWords';
import Button from '../shared/Button';
import Card from '../shared/Card';
import OfflineDisabledWrap from '../shared/OfflineDisabledWrap';
import SectionLabel from '../shared/SectionLabel';
import { IconChevronRight } from '../shared/icons';
import JoinRow from '../routines/JoinRow';
import RoutineCard from '../routines/RoutineCard';
import { useProgramActions } from './useProgramActions';

// The Log page's first card for somebody doing a program: its next workout, as the ordinary routine card, saying
// which one it is and, with training days, which day it falls on. The heading is "Next in" the program, as on the
// Watch, so Start reads as that one workout and not as starting the program over (Nate, 2026-12-30). Start goes quiet
// on a day that isn't one of theirs, and beside Join while somebody is doing that workout, and still works. After two weeks away one line offers the week again.
//
// Finished, it says so until they start it again or put it away.
export default function ProgramNext({ program, routines, personId, exerciseById, onOpen, onOpenRoutine, onStart, unsavedRoutineId = null, joinableGroups = null }) {
  const { repeat, startOver, stop } = useProgramActions(personId, program);
  const plan = planOf(program);
  const { next } = plan;
  const routine = next && routines.find((r) => r.id === next.workout.routineId);
  if (!routine && !plan.finished) return null;

  const day = nextDay(program);
  const away = weeksAway(plan);
  // The week they were in, never one they haven't begun: the last with something done in it, up to this one.
  const again = plan.weeks.slice(0, plan.weeks.indexOf(plan.current) + 1).reverse().find((week) => week.done > 0);
  const group = joinableGroups?.get(String(routine?.id));
  return (
    <section className="program-next" aria-label={program.name}>
      <div className="picker-section-head program-next-head">
        <SectionLabel>{plan.finished ? program.name : `Next in ${program.name}`}</SectionLabel>
        <button type="button" className="picker-all-link pressable" onClick={onOpen} aria-label={`${program.name}, ${doneText(plan)}`}>
          {doneText(plan)}
          <IconChevronRight size={16} />
        </button>
      </div>
      {plan.finished ? (
        <Card className="program-over">
          <div>
            <div className="program-over-title">Program finished</div>
            <div className="program-row-sub">{plan.total === 0 ? 'Every workout skipped' : `${count(plan.done, 'workout')} done`}</div>
          </div>
          <div className="program-over-actions">
            <Button size="sm" onClick={() => startOver()}>Do it again</Button>
            <OfflineDisabledWrap message="Closing a program needs a connection.">
              <Button size="sm" variant="quiet" onClick={() => stop()}>Close</Button>
            </OfflineDisabledWrap>
          </div>
        </Card>
      ) : (
        <RoutineCard
          routine={routine}
          personId={personId}
          exerciseById={exerciseById}
          onOpen={() => onOpenRoutine(routine.id)}
          onStart={() => onStart(routine, { slot: runSlot(program.id, next), people: program.people })}
          last={{ text: [plan.current.name, slotText(next).replace(/ (?=\d)/g, '\u00a0'), day && dayAhead(day)].filter(Boolean).join(' · ') }}
          note={routine.id === unsavedRoutineId ? 'Unsaved edits' : null}
          quietStart={group != null || (day != null && toLocalDateStr(day) !== toLocalDateStr(new Date()))}
        >
          {group && <JoinRow group={group} personId={personId} />}
        </RoutineCard>
      )}
      {away && again && (
        <div className="program-away">
          <span>{awayText(away)}</span>
          <button
            type="button"
            className="picker-all-link pressable"
            onClick={() => repeat(again)}
          >
            Repeat week {again.number}
          </button>
        </div>
      )}
    </section>
  );
}
