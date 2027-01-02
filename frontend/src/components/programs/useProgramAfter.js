import { useMemo } from 'react';
import { useExercises } from '../../hooks/useExercises';
import { usePrograms } from '../../hooks/usePrograms';
import { useRoutines } from '../../hooks/useRoutines';
import { exerciseEquipment } from '../../utils/exerciseEquipment';
import { DONE } from '../../utils/programPlan';
import { planAfter, programResult, weekPiles } from '../../utils/programResult';
import { isWeekDone } from '../../utils/programWords';
import { routinesDone } from '../../utils/routineTrends';

// The program a workout ending now belongs to, with that workout counted, or null: its name and how far along it is
// ("2 of 12 done"), `week` when this was the last of its week, and with `finished`, what it all came to, for the page
// that follows (ProgramFinish.jsx). `run` is the routine run ending, null when nothing was done in it; `stats` is
// useStatsFromHistory's, with the workout just done still in it.
export function useProgramAfter(personId, run, stats) {
  const { programs } = usePrograms(personId);
  const { everyRoutine } = useRoutines(personId);
  const { exercises } = useExercises();
  const { history, live, status } = stats;
  return useMemo(() => {
    const program = run?.program && programs.find((p) => p.id === run.program.programId);
    const plan = program && planAfter(program, run);
    if (!plan) return null;
    const { done, total, finished } = plan;
    const so = { programId: program.id, name: program.name, done, total, finished };
    if (!finished) {
      const week = plan.weeks.find((w) => w.lap === run.program.lap && w.week === run.program.week);
      const over = week && isWeekDone(week) && week.slots.some((s) => s.state === DONE && s.workout.id === run.program.workoutId);
      return over ? { ...so, week: week.number, next: plan.next?.workout.name ?? null } : so;
    }
    const byId = new Map(exercises.map((e) => [e.id, e]));
    const stepsOf = (slot) => (everyRoutine.find((r) => r.id === slot.workout.routineId)?.exercises ?? []).map((s) => byId.get(s.exerciseId) ?? { name: s.exerciseName });
    return {
      ...so,
      ...programResult(plan, status === 'ready' ? routinesDone(history, { live, routines: everyRoutine }) : null),
      piles: weekPiles(plan, stepsOf),
      barbell: plan.weeks.some((w) => w.slots.some((s) => stepsOf(s).some((e) => exerciseEquipment(e) === 'barbell'))),
    };
  }, [programs, run, status, history, live, everyRoutine, exercises]);
}
