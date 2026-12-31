import { useMemo } from 'react';
import { useArrival } from '../../hooks/useArrival';
import { usePrograms } from '../../hooks/usePrograms';
import { useRoutines } from '../../hooks/useRoutines';
import { planAfter, programResult } from '../../utils/programResult';
import { count } from '../../utils/programWords';
import { routinesDone } from '../../utils/routineTrends';
import { formatWorkoutDuration } from '../../utils/sessionRecap';
import WorkoutCard from '../shared/WorkoutCard';
import { FINISH_PACE, buildProgramCard } from '../shared/finishMotion';

// The program a workout ending now belongs to, with that workout counted, or null: its name and how far along it is
// ("2 of 12 done"), and with `finished`, what it all came to. `run` is the routine run ending, null when nothing was
// done in it; `stats` is useStatsFromHistory's, with the workout just done still in it.
export function useProgramAfter(personId, run, stats) {
  const { programs } = usePrograms(personId);
  const { everyRoutine } = useRoutines(personId);
  const { history, live, status } = stats;
  return useMemo(() => {
    const program = run?.program && programs.find((p) => p.id === run.program.programId);
    const plan = program && planAfter(program, run);
    if (!plan) return null;
    const { done, total, finished } = plan;
    if (!finished) return { name: program.name, done, total, finished };
    const routines = status === 'ready' ? routinesDone(history, { live, routines: everyRoutine }) : null;
    return { name: program.name, finished, ...programResult(plan, routines) };
  }, [programs, run, status, history, live, everyRoutine]);
}

// The card a workout ends on, wherever it ended. One of a program's says which and how far along (Nate, 2026-12-30);
// the one that finishes it shows what the program came to instead.
export function WorkoutEndCard({ program, arrives, ...card }) {
  if (program?.finished) return <ProgramFinishedCard result={program} personName={card.personName} date={card.date} arrives={arrives} />;
  return <WorkoutCard program={program} arrives={arrives} {...card} />;
}

// Shown where the workout's own card would be (EndWorkoutSheet.jsx), on the same dark ground.
function ProgramFinishedCard({ result, personName, date, arrives = false }) {
  const ref = useArrival(buildProgramCard, { slower: FINISH_PACE, on: arrives });
  const time = result.seconds && formatWorkoutDuration(result.seconds * 1000);
  return (
    <div ref={ref} className="brand-card program-finished">
      <div className="program-finished-top">
        <div className="program-finished-kicker">Program finished</div>
        <div className="brand-card__who">
          {personName && <div className="brand-card__name">{personName}</div>}
          {date}
        </div>
      </div>
      <div className="program-finished-name">{result.name}</div>
      <p className="program-finished-facts">
        <strong>{count(result.workouts, 'workout')}</strong> in {count(result.weeks, 'week')}
        {time && ` · ${time}`}
      </p>
      {result.lifts.length > 0 && (
        <>
          <div className="program-finished-label" id="program-finished-lifts">First time through, and last</div>
          <ul className="program-finished-lifts" aria-labelledby="program-finished-lifts">
            {result.lifts.map((lift) => (
              <li key={lift.exerciseId}>
                <span>{lift.name}</span>
                <strong>
                  {lift.from} <span aria-hidden="true">→</span>
                  <span className="sr-only">to</span> <span data-from={lift.from}>{lift.to}</span> {lift.unit}
                </strong>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}
