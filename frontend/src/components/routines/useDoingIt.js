import { useAccountAccess } from '../../hooks/useAccountAccess';
import { useAppState } from '../../context/AppStateContext';
import { useAuth } from '../../context/AuthContext';
import { useTimedPlay } from '../../context/TimedPlayContext';
import { isRunUnderWay } from '../../lib/runUnderWay';
import { isOwnPerson } from '../../hooks/useSomebodyElse';

// A routine isn't changed, updated or deleted while somebody is doing it, nor is a program with it in (Nate,
// 2026-12-31: disallow it, rather than support it). The server refuses it with these same words (RoutinesInUse) and
// knows about every device; this is what this device knows, so that it is said before the work, not at Save.
//
// Gives `(routineIds, todo) => words | null`, as in "Ana is doing Push Day now. You can {todo} once Ana has finished."
export function useDoingIt() {
  const { activeRoutinesByPerson } = useAppState();
  const { people } = useAuth();
  const { selfPersonId } = useAccountAccess();
  const { run: playing } = useTimedPlay();

  return (routineIds, todo) => {
    const ids = new Set(routineIds.map(String));
    const doing = Object.entries(activeRoutinesByPerson ?? {}).map(([personId, r]) => ({ personId, ...r })).filter(isRunUnderWay);
    if (playing) doing.push({ personId: playing.people?.[0]?.personId, routineId: playing.routineId, routineName: playing.routineName });
    const it = doing.find((r) => r.routineId != null && ids.has(String(r.routineId)));
    if (!it) return null;
    const person = (people ?? []).find((p) => String(p.id) === String(it.personId));
    const what = it.routineName || 'this routine';
    if (!person || isOwnPerson(person, selfPersonId)) return `You’re doing ${what} now. You can ${todo} once you’ve finished.`;
    return `${person.name} is doing ${what} now. You can ${todo} once ${person.name} has finished.`;
  };
}
