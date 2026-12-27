import { formatSet } from './formatSet';
import { isWorkingSet } from './formulas';

// Consecutive sets that read the same are one run. Keyed on the formatted text, so "the same" is
// exactly "would draw the same pill".
export function toRuns(sets) {
  const runs = [];
  for (const set of sets) {
    const last = runs[runs.length - 1];
    if (last && isWorkingSet(last.set) === isWorkingSet(set) && formatSet(last.set) === formatSet(set)) last.count += 1;
    else runs.push({ set, count: 1 });
  }
  return runs;
}
