import { useMemo } from 'react';
import { useAuth } from '../context/AuthContext';
import { planOf } from '../utils/programPlan';
import { sinceTheStart } from '../utils/programResult';
import { routinesDone } from '../utils/routineTrends';
import { useRoutines } from './useRoutines';
import { useStatsFromHistory } from './useStatsFromHistory';

const NONE = { week: null, up: 0, rows: [] };

// What went up since they began this program (utils/programResult.js), from the History this device holds. Nothing to
// say while that isn't here, for a program they never started (or null), and before anything was done in it twice.
export function useProgramProgress(personId, program) {
  const { account } = useAuth();
  const { history, live, status } = useStatsFromHistory(personId);
  const { everyRoutine } = useRoutines(personId);
  const unit = account?.defaultUnit || 'lb';
  return useMemo(
    () => (program?.mine && status === 'ready' ? sinceTheStart(planOf(program), routinesDone(history, { live, routines: everyRoutine }), unit) : NONE),
    [program, status, history, live, everyRoutine, unit],
  );
}
