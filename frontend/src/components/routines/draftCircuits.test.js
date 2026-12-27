import { describe, expect, it } from 'vitest';
import { circuitRoutine, selfPacedCircuits } from '../../test/circuitRoutine';
import { groupsOf } from '../../utils/timedSteps';
import {
  addCircuit,
  duplicateCircuit,
  moveCircuit,
  nextToPair,
  pairWithNext,
  removeCircuit,
  setCircuit,
  setEvery,
  splitCircuit,
  ungroupCircuit,
} from './draftCircuits';
import {
  appendExercises,
  copyRestToSection,
  draftFromRoutine,
  duplicateRow,
  isDraftDirty,
  moveRow,
  moveRowByOne,
  removeRow,
  routineRequest,
  setDraftTimed,
  setRowRoundTarget,
  setRowSplit,
  splitTargets,
} from './routineDraft';

const NAMES = { 1: 'Jacks', 2: 'Squat', 3: 'Row', 4: 'Plank', 5: 'Crunch', 6: 'Run', 7: 'Stretch', 21: 'Lunge', 22: 'Dip' };
const step = (id, more) => ({ id, exerciseId: id, stepMode: 'countdown', durationSeconds: 40, section: 'main', ...more });
const plain = (patch) => draftFromRoutine({ id: 9, name: 'Full body', routineType: 'timed', rounds: 3, circuits: [], exercises: [step(2), step(3), step(4)], ...patch });
const several = () => draftFromRoutine(circuitRoutine());
const keyOf = (draft, exerciseId) => draft.rows.find((r) => r.exerciseId === exerciseId).key;

// "Superset ×2: Squat Row", as the page draws the draft's boxes.
const boxes = (draft) =>
  groupsOf(draft, draft.rows, (row) => NAMES[row.exerciseId]).map(
    (g) => `${g.name ?? '-'} ×${g.rounds}: ${g.steps.map(({ step: s }) => NAMES[s.exerciseId]).join(' ')}`,
  );
const saved = (draft) => routineRequest(draft, 'lb', () => null);

describe('a routine with circuits, opened and saved', () => {
  it('is unchanged until something changes', () => {
    const draft = several();
    expect(isDraftDirty(draft)).toBe(false);
    expect(boxes(draft)).toEqual(['Warm-up ×1: Jacks', 'Superset ×2: Squat Row', 'Circuit 2 ×2: Plank Crunch', 'Run ×1: Run', 'Cool-down ×1: Stretch']);
    expect(isDraftDirty(setCircuit(draft, 1, { rounds: 4 }))).toBe(true);
    expect(isDraftDirty(setCircuit(draft, 1, { name: 'Core' }))).toBe(true);
    // The last one's rest after is never played, so it changes nothing.
    expect(isDraftDirty(setCircuit(draft, 2, { restAfterSeconds: 30 }))).toBe(false);
  });

  it('sends each circuit in order, and each exercise its place among them', () => {
    const request = saved(several());
    expect(request.circuits[0]).toEqual({
      id: 101,
      name: 'Superset',
      rounds: 2,
      oneAtATime: false,
      roundRestSeconds: 60,
      roundRestUntilReady: false,
      restAfterSeconds: 120,
      restAfterUntilReady: false,
    });
    expect(request.exercises.map((e) => e.circuit)).toEqual([undefined, 0, 0, 1, 1, 2, undefined]);
  });

  it('sends a new circuit with no id, and none at all for a plain routine', () => {
    const [draft, id] = addCircuit(plain());
    const request = saved(appendExercises(draft, [21], () => null, 'main', id));
    expect(request.circuits.map((c) => c.id)).toEqual([null, null]);
    expect(request.exercises.map((e) => e.circuit)).toEqual([0, 0, 0, 1]);
    expect(saved(plain()).circuits).toEqual([]);
  });

  it('says nothing about circuits for a draft that never knew of them, so the server keeps them', () => {
    const { circuits: _circuits, ...older } = plain();
    expect(saved(older).circuits).toBeUndefined();
    expect(isDraftDirty(older)).toBe(false);
  });
});

describe('adding a circuit', () => {
  it('starts like the last one that repeats, rounds and rest, with the same rest before it', () => {
    const [draft, id] = addCircuit(plain({ roundRestSeconds: 60 }));
    expect(draft.circuits[1]).toMatchObject({ id, rounds: 3, roundRestSeconds: 60, name: null });
    expect(draft.circuits[0]).toMatchObject({ rounds: 3, restAfterSeconds: 60 });
    const [again] = addCircuit(several());
    expect(again.circuits[2].restAfterUntilReady).toBe(false);
    expect(again.circuits[3]).toMatchObject({ rounds: 2, oneAtATime: true, roundRestUntilReady: true });
  });

  it('gives its exercises the times of the circuit before it, one by one', () => {
    const [draft, id] = addCircuit(plain({ exercises: [step(2, { durationSeconds: 50, restAfterSeconds: 15 }), step(3, { durationSeconds: 25 })] }));
    const added = appendExercises(draft, [21, 22], () => null, 'main', id).rows.slice(-2);
    expect(added.map((r) => [r.durationSeconds, r.restAfterSeconds])).toEqual([[50, 15], [25, null]]);
  });

  it('gives an exercise added to a box the time most of it has', () => {
    const draft = plain({ exercises: [step(2, { restAfterSeconds: 20 }), step(3, { restAfterSeconds: 20 }), step(4, { durationSeconds: 60 })] });
    expect(appendExercises(draft, [21], () => null).rows.at(-1)).toMatchObject({ durationSeconds: 40, restAfterSeconds: 20 });
  });
});

describe('changing a circuit', () => {
  it('keeps one plain group on the routine itself until it needs more', () => {
    expect(setCircuit(plain(), 0, { rounds: 5 })).toMatchObject({ circuits: null, rounds: 5 });
    expect(setCircuit(plain(), 0, { roundRestSeconds: 30 })).toMatchObject({ circuits: null, roundRestSeconds: 30 });
    expect(setCircuit(plain(), 0, { name: 'Finisher' }).circuits).toMatchObject([{ name: 'Finisher', rounds: 3 }]);
    expect(setCircuit(plain(), 0, { oneAtATime: true }).circuits).toMatchObject([{ oneAtATime: true, rounds: 3 }]);
    expect(setCircuit(plain(), 0, { rounds: 12 }).circuits).toMatchObject([{ rounds: 12 }]);
    expect(setCircuit(several(), 0, { rounds: 99 }).circuits[0].rounds).toBe(20);
  });

  it('moves, duplicates and removes one with its exercises', () => {
    expect(boxes(moveCircuit(several(), 1, -1)).slice(1, 3)).toEqual(['Circuit 1 ×2: Plank Crunch', 'Superset ×2: Squat Row']);
    const copy = duplicateCircuit(several(), 0);
    expect(boxes(copy).slice(1, 4)).toEqual(['Superset ×2: Squat Row', 'Circuit 2 ×2: Squat Row', 'Circuit 3 ×2: Plank Crunch']);
    expect(copy.rows.filter((r) => r.circuitId === copy.circuits[1].id).every((r) => r.stepId === null)).toBe(true);
    expect(new Set(copy.rows.map((r) => r.key)).size).toBe(copy.rows.length);
    expect(boxes(removeCircuit(several(), 1))).toEqual(['Warm-up ×1: Jacks', 'Superset ×2: Squat Row', 'Run ×1: Run', 'Cool-down ×1: Stretch']);
  });

  it('duplicates the only one of a plain routine, with the rest between its rounds before the copy', () => {
    const copy = duplicateCircuit(plain({ roundRestSeconds: 45 }), 0);
    expect(boxes(copy)).toEqual(['Circuit 1 ×3: Squat Row Plank', 'Circuit 2 ×3: Squat Row Plank']);
    expect(copy.circuits[0].restAfterSeconds).toBe(45);
  });

  it('starts a new one from an exercise, with the same rounds and no rest between yet', () => {
    const draft = several();
    const split = splitCircuit(draft, keyOf(draft, 3));
    expect(boxes(split).slice(1, 3)).toEqual(['Superset ×2: Squat', 'Row ×2: Row']);
    expect(split.circuits.slice(0, 2).map((c) => c.restAfterSeconds)).toEqual([null, 120]);
  });
});

describe('one time or rest for a whole box', () => {
  it('goes to every exercise in that box and no other', () => {
    const draft = setEvery(several(), { section: 'main', index: 0 }, { stepMode: 'countdown', durationSeconds: 30 });
    expect(draft.rows.map((r) => r.durationSeconds)).toEqual([40, 30, 30, 40, 40, 40, 40]);
  });

  it('goes between the rounds too, the first time there is a rest at all', () => {
    const at = { section: 'main', index: 0 };
    expect(setEvery(plain(), at, { restAfterSeconds: 20 })).toMatchObject({ circuits: null, roundRestSeconds: 20 });
    expect(setEvery(plain({ roundRestSeconds: 60 }), at, { restAfterSeconds: 20 }).roundRestSeconds).toBe(60);
    expect(setEvery(plain({ roundRestUntilReady: true }), at, { restAfterSeconds: 20 }).roundRestSeconds ?? null).toBeNull();
  });

  it('stays in its circuit from an exercise’s own sheet ("Use for all steps")', () => {
    const draft = several();
    expect(copyRestToSection(draft, keyOf(draft, 2)).rows.map((r) => r.restAfterSeconds ?? null)).toEqual([null, 20, 20, 30, null, null, null]);
  });
});

describe('moving exercises among circuits', () => {
  it('joins the circuit of the exercise it is dropped on', () => {
    expect(boxes(moveRow(several(), 1, 3)).slice(1, 3)).toEqual(['Superset ×2: Row', 'Circuit 2 ×2: Plank Squat Crunch']);
  });

  it('crosses into the next circuit before it moves within it', () => {
    const over = moveRowByOne(several(), 2, 1);
    expect(boxes(over).slice(1, 3)).toEqual(['Superset ×2: Squat', 'Circuit 2 ×2: Row Plank Crunch']);
    expect(boxes(moveRowByOne(over, 2, -1)).slice(1, 3)).toEqual(['Superset ×2: Squat Row', 'Circuit 2 ×2: Plank Crunch']);
  });

  it('goes into the first circuit from the warm-up, and into the last from the cool-down', () => {
    expect(boxes(moveRowByOne(several(), 0, 1))[0]).toBe('Superset ×2: Jacks Squat Row');
    expect(boxes(moveRowByOne(several(), 6, -1)).at(-1)).toBe('Circuit 3 ×1: Run Stretch');
  });

  it('takes an emptied circuit away, and keeps the last', () => {
    const draft = several();
    expect(removeRow(draft, keyOf(draft, 6)).circuits).toHaveLength(2);
    const one = plain({ circuits: [{ id: 5, name: 'Finisher', rounds: 3 }], exercises: [step(2, { circuitId: 5 })] });
    expect(removeRow(one, keyOf(one, 2)).circuits).toHaveLength(1);
  });

  it('keeps a copy of an exercise in its circuit', () => {
    const draft = several();
    expect(boxes(duplicateRow(draft, keyOf(draft, 2)))[1]).toBe('Superset ×2: Squat Squat Row');
  });
});

describe('a target for each round', () => {
  it('has as many as its own circuit has rounds', () => {
    const draft = several();
    const key = keyOf(draft, 2);
    const split = setRowRoundTarget(setRowSplit(draft, key, true), key, 1, { targetReps: 8 }, 'lb');
    const row = split.rows.find((r) => r.key === key);
    expect(splitTargets(row, split)).toHaveLength(2);
    expect(saved(split).exercises[1].targetSets).toHaveLength(2);
  });
});

describe('supersets in a self-paced routine', () => {
  const list = (patch) => draftFromRoutine({ id: 9, name: 'Upper', routineType: 'standard', circuits: [], exercises: [2, 3, 4, 5].map((id) => ({ id, exerciseId: id })), ...patch });

  it('pairs an exercise with the next one, and leaves the others as they were', () => {
    const draft = list();
    expect(nextToPair(draft, keyOf(draft, 3)).exerciseId).toBe(4);
    const paired = pairWithNext(draft, keyOf(draft, 3));
    expect(boxes(paired)).toEqual(['- ×1: Squat', 'Superset ×3: Row Plank', '- ×1: Crunch']);
    expect(nextToPair(paired, keyOf(paired, 2))).toBeNull();
    expect(boxes(pairWithNext(paired, keyOf(paired, 4)))).toEqual(['- ×1: Squat', 'Circuit ×3: Row Plank Crunch']);
  });

  it('starts with the number of sets they already had', () => {
    const draft = list({ exercises: [{ id: 2, exerciseId: 2, targetSetCount: 4, ownTarget: true }, { id: 3, exerciseId: 3 }] });
    expect(boxes(pairWithNext(draft, keyOf(draft, 2)))).toEqual(['Superset ×4: Squat Row']);
  });

  it('is back to one plain list when ungrouped, and nothing to save', () => {
    const draft = list();
    const back = ungroupCircuit(pairWithNext(draft, keyOf(draft, 3)), 1);
    expect(boxes(back)).toEqual(['- ×1: Squat Row Plank Crunch']);
    expect(isDraftDirty(back)).toBe(false);
  });

  it('keeps the groups when Timed goes on, and off again', () => {
    const draft = draftFromRoutine(selfPacedCircuits());
    const there = setDraftTimed(draft, true, () => null);
    expect(there.circuits).toBe(draft.circuits);
    expect(setDraftTimed(there, false, () => null).circuits).toBe(draft.circuits);
  });

  it('makes a timed routine’s rounds a circuit to go around when Timed goes off, and only what was seen', () => {
    expect(setDraftTimed(plain(), false).circuits).toMatchObject([{ rounds: 3 }]);
    expect(setDraftTimed(plain({ rounds: 1 }), false).circuits).toBeNull();
    // On a self-paced routine they never showed: trying Timed and turning it off again changes nothing.
    const hidden = list({ rounds: 3 });
    const tried = setDraftTimed(setDraftTimed(hidden, true, () => null), false);
    expect(tried.circuits).toBeNull();
    expect(isDraftDirty(tried)).toBe(false);
  });
});
