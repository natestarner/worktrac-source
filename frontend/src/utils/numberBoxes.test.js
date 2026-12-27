import { readFileSync, readdirSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';

// Every number a person can enter, and that what is saved is what the box shows (Nate, 2026-12-26). The
// proof is e2e/tests/number-boxes.spec.ts, which types into each of these and reads what was sent. This
// makes a new number box fail until it is added there: list its file here once it is.
const TESTED = {
  WeightRepsStepper: [
    'components/bodyweight/WeighInSheet.jsx',
    'components/log/ExerciseDetail.jsx',
    'components/shared/ConfigureExerciseModal.jsx',
    'components/shared/EditSetModal.jsx',
  ],
  TargetField: ['components/checkins/CheckInsTab.jsx', 'components/routines/RoutineBuilder.jsx', 'components/timed/TimedReview.jsx'],
  DurationWheel: ['components/shared/DurationPickerSheet.jsx', 'components/shared/EditSetModal.jsx'],
  DurationPickerSheet: ['components/log/ExerciseDetail.jsx', 'components/routines/RoutineBuilder.jsx', 'components/timed/TimedReview.jsx'],
};
// The two boxes themselves (`inputMode` on a plain input is the one way to ask for a number pad), and codes sent by email, which are text that happens to be digits.
const INPUTS = [
  'components/log/WeightRepsStepper.jsx',
  'components/routines/TargetField.jsx',
  'components/auth/CodeInput.jsx',
];

const SRC = join(process.cwd(), 'src');
const files = readdirSync(SRC, { recursive: true, withFileTypes: true })
  .filter((f) => f.isFile() && /\.jsx$/.test(f.name) && !/\.test\.jsx$/.test(f.name))
  .map((f) => join(f.parentPath, f.name));
const using = (pattern) =>
  files.filter((f) => pattern.test(readFileSync(f, 'utf8'))).map((f) => relative(SRC, f).replaceAll('\\', '/')).sort();

describe('number boxes', () => {
  it.each(Object.entries(TESTED))('every use of %s is in number-boxes.spec.ts', (box, where) => {
    expect(using(new RegExp(`<${box}\\b`))).toEqual(where);
  });

  it('there is no other box for a number', () => {
    expect(using(/type="number"|inputMode=.*(numeric|decimal)/)).toEqual([...INPUTS].sort());
  });
});
