import { describe, expect, it } from 'vitest';
import { circuitRoutine } from '../../test/circuitRoutine';
import { createRun, skip, stepAlertsFrom, viewOf, warnsBeforeNext } from '../../utils/timedPlay';
import { buildPlaySteps } from './playSteps';
import { SPOKEN_FINISH, spokenAhead, spokenLine, spokenWarning } from './playText';

const countdown = (exerciseName, more = {}) => ({ exerciseName, exerciseId: exerciseName, stepMode: 'countdown', durationSeconds: 40, section: 'main', ...more });
const runOf = (steps, more = {}) =>
  createRun({ key: 'k', routineId: 1, routineName: 'HIIT', steps, people: [{ personId: 7, runKey: 'k' }], now: 0, ...more });

// Everything heard while a run plays by itself, one line per change.
function heard(run) {
  const lines = [];
  let before = null;
  for (let seg = 0; seg < viewOf(run, 0).segmentCount; seg += 1) {
    const now = { ...run, seg };
    const view = viewOf(now, 0);
    lines.push(spokenLine(before, view));
    if (warnsBeforeNext(now)) lines.push(spokenWarning(view));
    before = view;
  }
  return lines;
}

describe('what a routine says aloud', () => {
  it('names the next exercise as the rest starts, and lets the beep start it', () => {
    const run = runOf([countdown('Squat', { restAfterSeconds: 20 }), countdown('Side plank', { note: 'left side' })]);
    expect(heard(run)).toEqual(['Get ready. Next: Squat', null, 'Rest. Next: Side plank, left side', null]);
  });

  it('with no rest between, warns before the change and names the exercise as it starts', () => {
    expect(heard(runOf([countdown('Squat'), countdown('Lunge')]))).toEqual(['Get ready. Next: Squat', null, 'Next: Lunge', 'Lunge']);
    // Too short for a warning to be one.
    expect(heard(runOf([countdown('Squat', { durationSeconds: 20 }), countdown('Lunge')]))).toEqual(['Get ready. Next: Squat', null, 'Lunge']);
  });

  it('leaves a long note to the screen', () => {
    const note = 'Keep your chest up, and push the floor away through your heels';
    expect(heard(runOf([countdown('Squat', { note })]))).toEqual(['Get ready. Next: Squat', null]);
  });

  it('says which round, circuit or section starts', () => {
    const steps = buildPlaySteps(circuitRoutine(), [7], () => []);
    const all = spokenAhead(runOf(steps));
    expect(all).toContain('Rest. Round 2: Squat');
    expect(all.at(-1)).toBe(SPOKEN_FINISH);
    expect(all.some((line) => /undefined|null/.test(line))).toBe(false);
  });

  it('after Skip or Back, names whatever is on now', () => {
    const run = runOf([countdown('Squat'), countdown('Lunge'), countdown('Row')]);
    const row = { ...run, seg: 3 };
    expect(spokenLine(viewOf(row, 0), viewOf({ ...run, seg: 2 }, 0))).toBe('Lunge');
    const skipped = skip(run, 0);
    expect(spokenLine(viewOf(run, 0), viewOf(skipped, 0))).toBe(null); // "Get ready" had already said it
  });

  it('gives a locked phone the same words, one for each alert that has any', () => {
    const run = runOf([countdown('Squat', { restAfterSeconds: 20 }), countdown('Lunge'), countdown('Row')]);
    const say = (before, after) => (after ? spokenLine(before, after) : SPOKEN_FINISH);
    expect(stepAlertsFrom(run, 0, undefined, say).map((a) => a.say)).toEqual([undefined, 'Rest. Next: Lunge', undefined, 'Row', SPOKEN_FINISH]);
    expect(stepAlertsFrom(run, 0).some((a) => 'say' in a)).toBe(false);
  });
});
