import { useMemo } from 'react';
import { useAuth } from '../../context/AuthContext';

// Each person's colour in a family run (the player hand-off): their lane's initial, their check-in
// dot, their dot in the routine list and their picture on the finish. Taken from their place in the
// household, so a person keeps one colour from run to run. White initials sit on each at 4.5:1 or more.
const COLORS = ['#b8552f', '#3f6fb5', '#7a58b3', '#2b7d6f', '#a8436f', '#7d6027', '#467235', '#5b6470'];

export function usePlayPeople() {
  const { people } = useAuth();
  return useMemo(() => {
    const byId = {};
    (people ?? []).forEach((p, i) => {
      byId[String(p.id)] = { name: p.name ?? 'Someone', initial: (p.name ?? '?').trim().charAt(0).toUpperCase(), color: COLORS[i % COLORS.length] };
    });
    return (id) => byId[String(id)] ?? { name: 'Someone', initial: '?', color: COLORS[COLORS.length - 1] };
  }, [people]);
}

export const reducedMotion = () =>
  typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

// A Web Animation that never runs under reduced motion (or where the API is missing: jsdom).
export function animate(el, keyframes, options) {
  if (!el || reducedMotion() || typeof el.animate !== 'function') return null;
  return el.animate(keyframes, options);
}
