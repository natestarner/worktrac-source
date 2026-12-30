import { readFileSync, readdirSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';

// Every number a person can enter, and that what is saved is what they keyed (Nate, 2026-12-26 and 27). The
// proof is two browser tests: e2e/tests/number-boxes.spec.ts types into each of these and reads what was
// sent, and saved-numbers.spec.ts reads what the server holds, in pounds and kilos. This makes a new number
// box fail until it is in both: change its file's count here once it is.
const TESTED = {
  WeightRepsStepper: {
    'components/bodyweight/WeighInSheet.jsx': 1,
    'components/log/ExerciseDetail.jsx': 4, // distance, weight, reps or time, and a hold's added weight
    'components/shared/ConfigureExerciseModal.jsx': 1, // the bar
    'components/shared/EditSetModal.jsx': 4, // the same
  },
  TargetField: {
    'components/checkins/CheckInsTab.jsx': 1,
    'components/routines/StepTargets.jsx': 3, // weight, reps and the top of a range, for every set, each set or each round
    'components/timed/TimedReview.jsx': 2,
  },
  DurationWheel: { 'components/shared/DurationPickerSheet.jsx': 1, 'components/shared/EditSetModal.jsx': 1 },
  DurationPickerSheet: {
    'components/log/ExerciseDetail.jsx': 1,
    'components/routines/CircuitSheet.jsx': 1, // a circuit's: every time, every rest, between rounds, before the next
    'components/routines/RoutineBuilder.jsx': 1, // a step's time or rest
    'components/timed/TimedReview.jsx': 1,
  },
};
// Counted up and down with no box to type in: rounds, sets, and pairs of each plate.
const COUNTED = {
  'components/programs/ProgramBuilder.jsx': 1, // times around: parity-program-builder.spec.ts reads back what was saved
  'components/routines/BuilderBoxes.jsx': 1,
  'components/routines/StepTargets.jsx': 1,
  'components/routines/RoutineBuilder.jsx': 1, // a timed exercise's sets
  'components/settings/HouseholdPlates.jsx': 1,
};
// The two boxes themselves (`inputMode` on a plain input is the one way to ask for a number pad), and codes sent by email, which are text that happens to be digits.
const INPUTS = {
  'components/auth/CodeInput.jsx': 1,
  'components/log/WeightRepsStepper.jsx': 1,
  'components/routines/TargetField.jsx': 1,
};

const SRC = join(process.cwd(), 'src');
const files = readdirSync(SRC, { recursive: true, withFileTypes: true })
  .filter((f) => f.isFile() && /\.jsx$/.test(f.name) && !/\.test\.jsx$/.test(f.name))
  .map((f) => join(f.parentPath, f.name));
const uses = (pattern) =>
  Object.fromEntries(
    files
      .map((f) => [relative(SRC, f).replaceAll('\\', '/'), [...readFileSync(f, 'utf8').matchAll(pattern)].length])
      .filter(([, count]) => count > 0),
  );

describe('number boxes', () => {
  it.each(Object.entries(TESTED))('every use of %s is in the browser tests', (box, where) => {
    expect(uses(new RegExp(`<${box}\\b`, 'g'))).toEqual(where);
  });

  it('every number counted with − and + is too', () => {
    expect(uses(/icon=\{IconMinus\}/g)).toEqual(COUNTED);
  });

  it('there is no other box for a number', () => {
    expect(uses(/type="number"|inputMode=.*(numeric|decimal)/g)).toEqual(INPUTS);
  });
});
