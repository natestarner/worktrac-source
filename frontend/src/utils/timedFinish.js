import { countsSetsIn, roundsDone } from './timedPlay';
import { MAIN, sectionOf } from './timedSteps';
import { doneLines, exercisesIn } from './timedReview';

// The line under "Nice work" on a timed routine's finish (timed/TimedFinish.jsx). "Complete" is only for a routine that
// ran to its end with something of every exercise done; anything less says how far it went (Nate, 2026-12-30: "1 of 2
// rounds of Full Body Starter", never "complete"). `lines` are everyone's review lines, and what anyone did counts.
export function finishLine(run, lines, { together = false } = {}) {
  const name = run.routineName ?? 'Routine';
  const done = exercisesIn(doneLines(lines));
  const total = exercisesIn(lines);
  if (done === 0) return name;
  if (run.finished && done === total) return together ? `${name}, finished together` : `${name} complete`;
  const rounds = run.finished ? null : wholeRounds(run);
  if (rounds) return `${rounds.done} of ${rounds.of} rounds of ${name}`;
  return done < total ? `${done} of ${total} exercises of ${name}` : `Most of ${name}`;
}

// { done, of } for a routine of one repeating circuit stopped between its first round and its last; otherwise null.
// Several circuits have rounds of their own, and three sets of one exercise aren't rounds.
function wholeRounds(run) {
  const circuits = new Set(run.steps.filter((s) => s.circuit?.counted).map((s) => s.circuit.index));
  if (circuits.size > 1) return null;
  const [index] = circuits;
  const inIt = run.steps.filter((s) => (circuits.size ? s.circuit?.index === index : sectionOf(s) === MAIN));
  const circuit = inIt[0]?.circuit;
  if (circuit ? circuit.sets : countsSetsIn(run)) return null;
  const counts = [...new Set(inIt.map((s) => s.baseIndex))].filter((base) => base != null).map((base) => roundsDone(run, base));
  if (counts.length === 0) return null;
  const done = Math.min(...counts.map((c) => c.done));
  const of = Math.max(...counts.map((c) => c.of));
  return of > 1 && done > 0 && done < of ? { done, of } : null;
}
