import { readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  COUNTDOWN,
  LIBRARY_CARDIO,
  UNTIL_DONE,
  formatRoutineLength,
  formatRoutineTotal,
  routineTotalLines,
  formatStepTarget,
  setCountOf,
  stepTarget,
  stepTargetText,
  targetForNextSet,
  isCardio,
  isTimedRoutine,
  needsTime,
  restAfter,
  routineTotal,
  stepDefaults,
  stepSummary,
  targetFieldsFor,
  withStepDefaults,
} from './timedSteps';

const run = { name: 'Run', trackingType: 'duration', loadType: 'bodyweight' };
const plank = { name: 'Plank', trackingType: 'duration', loadType: 'bodyweight' };
const carry = { name: "Farmer's Carry", trackingType: 'duration', loadType: 'external' };
const bench = { name: 'Barbell Bench Press', trackingType: 'strength', loadType: 'external' };

describe('isTimedRoutine', () => {
  it('reads a routine by its type, and a draft by its switch', () => {
    expect(isTimedRoutine({ routineType: 'timed' })).toBe(true);
    expect(isTimedRoutine({ routineType: 'standard' })).toBe(false);
    expect(isTimedRoutine({ timed: true })).toBe(true);
    // A cached routine from before phase 3 has no type: standard.
    expect(isTimedRoutine({ exercises: [] })).toBe(false);
    expect(isTimedRoutine(null)).toBe(false);
  });
});

describe('cardio', () => {
  it('knows the library cardio by name, case-insensitively, and a household exercise by its Cardio muscle', () => {
    expect(isCardio(run)).toBe(true);
    expect(isCardio({ name: 'treadmill WALK' })).toBe(true);
    expect(isCardio(plank)).toBe(false);
    expect(isCardio({ name: 'Morning Jog', primaryMuscles: ['cardio'] })).toBe(true);
    expect(isCardio({ name: 'Morning Jog', secondaryMuscles: ['cardio'] })).toBe(true);
    expect(isCardio(undefined)).toBe(false);
  });

  // Each name is a library exercise; a library rename would leave its entry matching nothing. Every
  // library exercise has a picture named for it, so the pictures are the list.
  it('names only library exercises', () => {
    const dir = resolve(dirname(fileURLToPath(import.meta.url)), '../../public/exercise-images');
    const keys = new Set(readdirSync(dir).map((f) => f.replace(/\.webp$/, '')));
    const missing = LIBRARY_CARDIO.filter((name) => !keys.has(name.toLowerCase().replace(/ /g, '-')));
    expect(missing).toEqual([]);
  });
});

describe('step defaults (Nate, Dec 3)', () => {
  it('cardio 5:00 Countdown, any other Time exercise 0:30 Countdown, a rep exercise Until done', () => {
    expect(stepDefaults(run)).toEqual({ stepMode: COUNTDOWN, durationSeconds: 300 });
    expect(stepDefaults(plank)).toEqual({ stepMode: COUNTDOWN, durationSeconds: 30 });
    expect(stepDefaults(bench)).toEqual({ stepMode: UNTIL_DONE, durationSeconds: null });
  });

  it('fills in only a step that has never been in a timed routine, and waits for an unknown exercise', () => {
    expect(withStepDefaults({ exerciseId: 1 }, run)).toMatchObject({ stepMode: COUNTDOWN, durationSeconds: 300 });
    const chosen = { exerciseId: 1, stepMode: UNTIL_DONE, durationSeconds: 45 };
    expect(withStepDefaults(chosen, run)).toBe(chosen);
    const cleared = { exerciseId: 1, stepMode: COUNTDOWN, durationSeconds: null };
    expect(withStepDefaults(cleared, run)).toBe(cleared);
    const unknown = { exerciseId: 1 };
    expect(withStepDefaults(unknown, undefined)).toBe(unknown);
  });
});

describe('needsTime and restAfter', () => {
  it('only a Countdown with no time needs one', () => {
    expect(needsTime({ stepMode: COUNTDOWN, durationSeconds: null })).toBe(true);
    expect(needsTime({ stepMode: COUNTDOWN, durationSeconds: 0 })).toBe(true);
    expect(needsTime({ stepMode: COUNTDOWN, durationSeconds: 30 })).toBe(false);
    expect(needsTime({ stepMode: UNTIL_DONE, durationSeconds: null })).toBe(false);
    expect(needsTime({})).toBe(false);
  });

  it('no rest after the last step, kept or not', () => {
    const step = { restAfterSeconds: 60 };
    expect(restAfter(step, 0, 3)).toBe(60);
    expect(restAfter(step, 2, 3)).toBe(0);
    expect(restAfter({}, 0, 3)).toBe(0);
  });
});

describe('the routine total', () => {
  const steps = [
    { stepMode: COUNTDOWN, durationSeconds: 300, restAfterSeconds: 60 },
    { stepMode: UNTIL_DONE, restAfterSeconds: 90 },
    { stepMode: COUNTDOWN, durationSeconds: null },
    // The last step's rest is kept but never run, so never counted.
    { stepMode: COUNTDOWN, durationSeconds: 1800, restAfterSeconds: 600 },
  ];

  it('adds every countdown and every rest that runs, and counts the steps with no time', () => {
    expect(routineTotal(steps)).toEqual({ seconds: 300 + 60 + 90 + 1800, untimed: 2, untilReady: false });
  });

  it('reads "About N min, plus K untimed steps"', () => {
    expect(formatRoutineTotal(steps)).toBe('About 38 min, plus 2 untimed steps');
    expect(formatRoutineTotal(steps.slice(0, 1))).toBe('About 5 min');
    expect(formatRoutineTotal([steps[0], steps[1]])).toBe('About 6 min, plus 1 untimed step');
    expect(formatRoutineTotal([{ stepMode: UNTIL_DONE }, { stepMode: UNTIL_DONE }])).toBe('2 untimed steps');
    expect(formatRoutineTotal([{ stepMode: COUNTDOWN, durationSeconds: 20 }])).toBe('About 1 min');
    expect(formatRoutineTotal([])).toBeNull();
  });

  it('the Routines tab shows the length and the untimed steps, or nothing', () => {
    expect(formatRoutineLength(steps)).toBe('About 38 min + 2 untimed');
    expect(formatRoutineLength(steps.slice(0, 1))).toBe('About 5 min');
    expect(formatRoutineLength([{ stepMode: UNTIL_DONE }])).toBeNull();
  });
});

describe('targets', () => {
  it('a rep exercise asks weight and reps, a weighted Time exercise weight only, any other Time exercise nothing', () => {
    expect(targetFieldsFor(bench)).toEqual({ weight: true, reps: true });
    expect(targetFieldsFor(carry)).toEqual({ weight: true, reps: false });
    expect(targetFieldsFor(plank)).toEqual({ weight: false, reps: false });
  });

  it('a collapsed step reads its kind, its time and its targets', () => {
    expect(stepSummary({ stepMode: COUNTDOWN, durationSeconds: 360 }, run)).toBe('6:00');
    expect(stepSummary({ stepMode: UNTIL_DONE, targetWeight: 135, targetReps: 10, targetUnit: 'lb' }, bench)).toBe(
      'Until done · 135 lb × 10',
    );
    // A Time exercise's reps are never shown; a Countdown with no time shows nothing (the amber
    // "No time set" is drawn beside it).
    expect(stepSummary({ stepMode: COUNTDOWN, targetWeight: 50, targetReps: 8, targetUnit: 'lb' }, carry)).toBe('50 lb');
  });
});

describe('the Log screen Target line', () => {
  const step = { stepMode: COUNTDOWN, durationSeconds: 360, targetWeight: 135, targetReps: 10, targetUnit: 'lb' };

  it('on a timed routine: the time, the targets, the rest after', () => {
    expect(formatStepTarget(step, { timed: true, restSeconds: 60 })).toBe('6:00 · 135 lb × 10 · rest 1:00');
    expect(formatStepTarget({ stepMode: UNTIL_DONE, durationSeconds: 90 }, { timed: true, restSeconds: 30 })).toBe('rest 0:30');
    expect(formatStepTarget({ stepMode: UNTIL_DONE }, { timed: true })).toBeNull();
  });

  it('on any other routine: none, since the target is a page of the summary card', () => {
    expect(formatStepTarget(step, { restSeconds: 60 })).toBeNull();
    expect(formatStepTarget(null)).toBeNull();
  });
});

// Rounds and sections (the builder hand-off): Warm-up + rounds x (Workout + its rests) +
// (rounds - 1) x round rest + Cool-down; an untimed step counts every time it plays; no rest between sections.
describe('the routine total with rounds and sections', () => {
  const steps = [
    { section: 'warmup', stepMode: COUNTDOWN, durationSeconds: 60, restAfterSeconds: 30 },
    { section: 'main', stepMode: COUNTDOWN, durationSeconds: 30, restAfterSeconds: 15 },
    { section: 'main', stepMode: UNTIL_DONE, restAfterSeconds: 15 },
    { section: 'main', stepMode: COUNTDOWN, durationSeconds: 30, restAfterSeconds: 99 },
    { section: 'cooldown', stepMode: COUNTDOWN, durationSeconds: 120 },
  ];

  it('repeats the Workout and its rests, and rests between rounds but not after the last', () => {
    // 60 (the warm-up's rest is the last in its section) + 3 x (30 + 15 + 15 + 30) + 2 x 45 + 120
    expect(routineTotal(steps, { rounds: 3, roundRestSeconds: 45 })).toEqual({ seconds: 60 + 270 + 90 + 120, untimed: 3, untilReady: false });
  });

  it('counts an until-ready round rest as no time, and says so', () => {
    expect(routineTotal(steps, { rounds: 2, roundRestSeconds: 45, roundRestUntilReady: true })).toMatchObject({ seconds: 60 + 180 + 120, untilReady: true });
    expect(routineTotalLines(steps, { rounds: 2, roundRestUntilReady: true })).toEqual({ main: 'About 6 min', sub: 'plus 2 untimed steps and rests until ready' });
  });

  it('says rests until ready on the Routines card too', () => {
    expect(formatRoutineLength(steps, { rounds: 2, roundRestUntilReady: true })).toBe('About 6 min + 2 untimed + rests until ready');
  });

  it('plays once, with no round rest, at one round', () => {
    expect(routineTotal(steps, { rounds: 1, roundRestSeconds: 45 }).seconds).toBe(60 + 90 + 120);
  });
});

describe('a self-paced target', () => {
  const one = (targetWeight, targetReps) => ({ targetWeight, targetReps, targetUnit: targetWeight == null ? null : 'lb' });
  const same = { ...one(55, 8), targetSetCount: 3, targetSets: null };
  const each = { ...one(45, 12), targetSetCount: 3, targetSets: [one(45, 12), one(55, 10), one(65, 8)] };

  it('reads as one line, wherever it is shown', () => {
    expect(stepTargetText(same, bench)).toBe('3 sets · 55 lb × 8');
    expect(stepTargetText(each, bench)).toBe('45×12, 55×10, 65×8 lb');
    expect(stepTargetText({ targetReps: 12, targetSetCount: 1 }, bench)).toBe('1 set · 12 reps');
    expect(stepTargetText({ targetSetCount: 3 }, plank)).toBe('3 sets');
    expect(stepTargetText({ targetSetCount: null }, bench)).toBeNull();
  });

  it('gives each set its own, and the sets after the last none', () => {
    const target = stepTarget(each, bench);
    expect([0, 1, 2, 3].map((done) => targetForNextSet(target, done)?.targetWeight)).toEqual([45, 55, 65, undefined]);
    expect(targetForNextSet(stepTarget(same, bench), 2)).toMatchObject({ targetWeight: 55, targetReps: 8 });
    expect(targetForNextSet(null, 0)).toBeNull();
  });

  it('repeats the last one when the list is shorter than the sets', () => {
    expect(stepTarget({ ...each, targetSetCount: 4 }, bench).sets.map((s) => s.targetWeight)).toEqual([45, 55, 65, 65]);
  });

  it('with no number of sets (kept from when it was Timed) is for every set', () => {
    const target = stepTarget(one(135, 5), bench);
    expect(target.count).toBeNull();
    expect(targetForNextSet(target, 9)).toMatchObject({ targetWeight: 135 });
    // A target each round, kept the same way, is that many sets.
    expect(setCountOf({ targetSets: each.targetSets })).toBe(3);
  });

  it('is never somebody else’s, and never a number the exercise does not take', () => {
    expect(stepTarget({ targetReps: 12, ownTarget: false }, bench)).toBeNull();
    expect(stepTarget({ ...same, targetSetCount: null }, plank)).toBeNull();
    expect(stepTarget(same, plank).sets).toEqual([{ targetWeight: null, targetReps: null, targetUnit: null }]);
  });
});
