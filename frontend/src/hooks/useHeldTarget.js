import { useState } from 'react';

// The target of the set about to be done, held as it was when that set came on screen. Somebody can change the routine
// meanwhile, from another phone or another tab, and the list is fetched again whenever the app comes back to the front:
// the numbers then changed under a thumb about to tap Log set, and a set nobody lifted was saved, as a record (Duet,
// 2026-12-31, F02). What changed is there from the next set, or the next time the exercise is opened.
//
//   live     the target as the routine has it now, or null
//   place    where the person is: the run, the exercise and how many sets they have done of it. Elsewhere, `live` counts
//   stepId   the step, or null. One that is gone from the routine under them lets go of nothing; another one does
//   settled  the lists are not being fetched. Until they first are, what comes back is what the person came for: the
//            app opened on what this device kept may not know today's target yet
//   isAsked  whether a target is the one they just asked for themselves, on this screen
export function useHeldTarget(live, { place, stepId, settled, isAsked }) {
  const [held, setHeld] = useState(null);
  const here = held != null && held.place === place && (stepId == null || held.stepId === stepId);
  // Nothing is held where there was no target: one that comes late, with the program's list, is wanted.
  const keeps = here && held.settled && held.target != null && !(live != null && isAsked(live));
  const target = keeps ? held.target : live;
  const next = { place, stepId: here ? (stepId ?? held.stepId) : stepId, target, settled: settled || (here && held.settled) };
  // Compared by what it says: the target is worked out anew on every render.
  if (JSON.stringify(next) !== JSON.stringify(held)) setHeld(next);
  return target;
}
