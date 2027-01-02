import { useMemo } from 'react';
import { useAuth } from '../../context/AuthContext';
import { useAppState } from '../../context/AppStateContext';
import { namesText } from '../../utils/groupRun';
import { FALLBACK_COLOR, personColor } from '../../utils/personColors';

// Each person's name, initial and color by id, wherever they are drawn: the pill bar, their lane, their
// check-in dot and their picture on the finish. The color is the one saved to them (personColors.js).
export function usePlayPeople() {
  const { people } = useAuth();
  return useMemo(() => {
    const byId = {};
    (people ?? []).forEach((p, i) => {
      const color = personColor(p, i);
      byId[String(p.id)] = {
        name: p.name ?? 'Someone',
        initial: (p.name ?? '?').trim().charAt(0).toUpperCase(),
        color: color.hex,
        colorKey: color.key,
      };
    });
    return (id) =>
      byId[String(id)] ?? { name: 'Someone', initial: '?', color: FALLBACK_COLOR.hex, colorKey: FALLBACK_COLOR.key };
  }, [people]);
}

// Whose routine is in the player when the person on screen isn't in it, else null: the bar and every question about it
// say so, or it reads as their own (Nate, 2027-01-01). `{ personId, names }`, the circle being the first one's.
export function useSomebodyElsesRun(run) {
  const { activePersonId } = useAppState();
  const personOf = usePlayPeople();
  const ids = (run?.people ?? []).map((p) => String(p.personId));
  if (ids.length === 0 || ids.includes(String(activePersonId))) return null;
  return { personId: ids[0], names: namesText(ids.map((id) => personOf(id).name)) };
}
