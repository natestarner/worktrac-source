import { useMemo } from 'react';
import { useAuth } from '../../context/AuthContext';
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

export const reducedMotion = () =>
  typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

// A Web Animation that never runs under reduced motion (or where the API is missing: jsdom).
export function animate(el, keyframes, options) {
  if (!el || reducedMotion() || typeof el.animate !== 'function') return null;
  return el.animate(keyframes, options);
}
