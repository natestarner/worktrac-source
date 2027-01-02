import { describe, expect, it } from 'vitest';
import { routineChoices } from './routineChoices';

const NAMES = ['', 'Bench Press', 'Shoulder Press', 'Triceps Pushdown', 'Dips', '', 'Pull-up'];
const step = (id, exerciseId, extra = {}) => ({ id, exerciseId, exerciseName: NAMES[exerciseId], targetReps: 8, targetWeight: null, ...extra });
const PUSH = { id: 1, name: 'Push Day', circuits: [{ id: 5, name: null }], exercises: [step(10, 1), step(11, 2, { circuitId: 5 }), step(12, 3, { circuitId: 5 }), step(13, 4)] };
const PULL = { id: 2, name: 'Pull Day', exercises: [step(20, 6)] };
const copyOf = (r, id, exercises) => ({ ...r, id, programId: 9, listedRoutineId: r.id, exercises });
const same = { ...copyOf(PUSH, 31, PUSH.exercises.map((s) => ({ ...s, id: s.id + 100, note: '', ...(s.circuitId ? { circuitId: 77 } : {}) }))), circuits: [{ id: 77, name: null }] };
const shorter = copyOf(PUSH, 32, PUSH.exercises.slice(0, 3));
const lighter = copyOf(PUSH, 33, PUSH.exercises.map((s) => ({ ...s, targetReps: 5 })));
const choices = (has, more) => {
  const uses = has.map((r, i) => ({ routineId: r.id, week: i + 1 }));
  const { own, yours } = routineChoices({ uses, routineById: new Map(has.map((r) => [r.id, r])), routines: [PUSH, PULL], ...more });
  const rows = (list) => list.map((r) => [r.name, r.versions.map((v) => [v.takes, v.says])]);
  return { own: rows(own), yours: rows(yours) };
};
const PLAIN_PULL = ['Pull Day', [[2, undefined]]];

// Nate, 2026-12-31: "why would it ever be hidden?", and "why is there two routines, why is one different".
describe('routineChoices', () => {
  it('has every one of the person’s own once, given the copy the program has while that is the same', () => {
    expect(choices([])).toEqual({ own: [], yours: [['Push Day', [[1, undefined]]], PLAIN_PULL] });
    expect(choices([same])).toEqual({ own: [], yours: [['Push Day', [[31, undefined]]], PLAIN_PULL] });
  });

  it('gives one edited since its two versions, each with what sets it apart', () => {
    expect(choices([shorter])).toEqual({ own: [], yours: [['Push Day', [[32, '3 exercises, without Dips'], [null, '4 exercises, with Dips']]], PLAIN_PULL] });
    const other = copyOf(PUSH, 34, PUSH.exercises.map((s) => ({ ...s, note: 'Slow' })));
    expect(choices([other]).yours[0][1].map(([, says]) => says)).toEqual(['4 exercises, set up differently', '4 exercises, set up differently']);
    // A suggested weight taken on Log is no edit (Duet, 2027-01-02, D40).
    expect(choices([lighter]).yours[0][1].map(([, says]) => says)).toEqual(['4 exercises, with other targets', '4 exercises, with other targets']);
    // Both there: the original's copy is used again, not made a second time.
    expect(choices([shorter, same]).yours[0][1].map(([takes]) => takes)).toEqual([32, 31]);
    const { yours } = routineChoices({ uses: [{ routineId: 32, week: 1 }, { routineId: 32, week: 3 }, { routineId: 32, week: null }], routineById: new Map([[32, shorter]]), routines: [PUSH] });
    expect(yours[0].versions[0]).toMatchObject({ here: true, weeks: [1, 3] });
  });

  it('offers one the person has no original of or that has a name of its own there, and never the one being replaced', () => {
    const fromExplore = { id: 40, name: 'Full Body', programId: 9, exercises: [] };
    expect(choices([fromExplore, { ...shorter, name: 'Push Light' }]).own).toEqual([['Full Body', [[40, undefined]]], ['Push Light', [[32, undefined]]]]);
    expect(choices([shorter], { except: 32 }).yours[0]).toEqual(['Push Day', [[null, '4 exercises, with Dips']]]);
    expect(choices([same], { except: 31 }).yours).toEqual([PLAIN_PULL]);
  });
});
