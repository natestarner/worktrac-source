import { useMemo } from 'react';
import { useArrival } from '../../hooks/useArrival';
import { usePrograms } from '../../hooks/usePrograms';
import { useRoutines } from '../../hooks/useRoutines';
import { finishedBy, programResult } from '../../utils/programResult';
import { count } from '../../utils/programWords';
import { routinesDone } from '../../utils/routineTrends';
import { formatWorkoutDuration } from '../../utils/sessionRecap';
import { FINISH_PACE, buildProgramCard } from '../shared/finishMotion';

// What the program came to, when this workout finishes it, or null. `run` is the routine run ending, null when
// nothing was done in it; `stats` is useStatsFromHistory's, with the workout just done still in it.
export function useProgramFinish(personId, run, stats) {
  const { programs } = usePrograms(personId);
  const { everyRoutine } = useRoutines(personId);
  const { history, live, status } = stats;
  return useMemo(() => {
    const program = run?.program && programs.find((p) => p.id === run.program.programId);
    const plan = program && finishedBy(program, run);
    if (!plan) return null;
    const routines = status === 'ready' ? routinesDone(history, { live, routines: everyRoutine }) : null;
    return { name: program.name, ...programResult(plan, routines) };
  }, [programs, run, status, history, live, everyRoutine]);
}

// Shown where the workout's own card would be (EndWorkoutSheet.jsx), on the same dark ground.
export default function ProgramFinishedCard({ result, arrives = false }) {
  const ref = useArrival(buildProgramCard, { slower: FINISH_PACE, on: arrives });
  const time = result.seconds && formatWorkoutDuration(result.seconds * 1000);
  return (
    <div ref={ref} className="brand-card program-finished">
      <div className="program-finished-kicker">Program finished</div>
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
