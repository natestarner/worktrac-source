import { useState } from 'react';
import { hasDistance } from '../../utils/distance';
import { formatSetSpaced } from '../../utils/formatSet';
import { isAssisted, isWorkingSet, outranks, toLb } from '../../utils/formulas';
import { resolveExerciseId } from '../../lib/exerciseIdMap';
import { asInstead, standingChoice, stepOptions } from '../../utils/stepAlternatives';
import SwapSheet from '../swap/SwapSheet';

// Swap, at a step of a self-paced routine: today only, unless "Keep for next time". Held here until Done, so
// the X changes nothing. `onDone(exercise, keep)`; `keep` never true for what they already do every time.
export default function LogSwapSheet({ step, exercises, history, liveSessionId, setsToday, onDone, onClose }) {
  const now = asInstead(step);
  const [picked, setPicked] = useState(now);
  const [keep, setKeep] = useState(false);
  const usual = standingChoice(step);
  const isUsual = String(usual.exerciseId) === String(picked.exerciseId);
  const lastOf = (id) => {
    const set = topSetLastTime(history, id, liveSessionId);
    return set ? `Last time ${formatSetSpaced(set)}` : null;
  };
  return (
    <SwapSheet
      title={`Swap ${now.exerciseName}`}
      options={stepOptions(step, picked)}
      value={picked.exerciseId}
      onPick={(exercise) => setPicked(asInstead(exercise))}
      exerciseOf={(id) => exercises.find((e) => String(e.id) === String(id))}
      catalog={exercises}
      detailOf={(option) => lastOf(option.exerciseId)}
      otherDetailOf={(exercise) => lastOf(exercise.id)}
      stay={setsToday > 0 ? `Your ${setsToday} ${setsToday === 1 ? 'set' : 'sets'} of ${now.exerciseName} ${setsToday === 1 ? 'stays' : 'stay'}.` : null}
      keep={isUsual ? null : { on: keep, onChange: setKeep, usual: usual.exerciseName }}
      onDone={() => onDone(picked, keep && !isUsual)}
      onClose={onClose}
    />
  );
}

// The heaviest set of the last workout with this exercise in it (or the one with the least help), then the most
// reps, then the longest.
// History is newest first.
export function topSetLastTime(history, exerciseId, liveSessionId = null) {
  for (const session of history ?? []) {
    if (liveSessionId != null && session.id === liveSessionId) continue;
    const entry = (session.entries ?? []).find((e) => String(resolveExerciseId(e.exerciseId)) === String(resolveExerciseId(exerciseId)));
    // A workout saved with no numbers has nothing to say, and nor do its warm-ups.
    const sets = (entry?.sets ?? []).filter((s) => isWorkingSet(s) && (s.weight || s.reps || s.durationSeconds || hasDistance(s)));
    if (sets.length > 0) return sets.reduce((top, set) => (isMore(set, top) ? set : top));
  }
  return null;
}

function isMore(a, b) {
  if (isAssisted(a)) return outranks(a, b);
  const by = [(s) => toLb(s.weight ?? 0, s.unit ?? 'lb'), (s) => s.reps ?? 0, (s) => s.durationSeconds ?? 0];
  for (const of of by) if (of(a) !== of(b)) return of(a) > of(b);
  return false;
}
