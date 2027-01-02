import { describe, expect, it } from 'vitest';
import {
  appendExercises,
  changedSinceOpened,
  copyRestSummary,
  copyRestToSection,
  draftFromRoutine,
  isDraftDirty,
  isUsableDraft,
  routineRequest,
  setDraftFamily,
  setDraftName,
  setRowRoundTarget,
  setRowSplit,
  setRowTarget,
  clearRowTarget,
  setRowSetCount,
  splitTargets,
  targetsRequest,
  setDraftTimed,
  addRowAlternative,
  aimedRow,
  chooseRowExercise,
  replaceRowExercise,
  replacedSteps,
  removeRowAlternative,
  setRowAlternativeNote,
  toggleDraftTag,
} from './routineDraft';
import { duplicateRow, moveRow, moveRowByOne, removeRow } from './draftItems';
import { putBack, setCircuit } from './draftCircuits';

const routine = {
  id: 7,
  name: 'Push Day',
  exercises: [
    { id: 31, exerciseId: 1, targetWeight: 135, targetReps: 5, targetUnit: 'kg' },
    { id: 32, exerciseId: 2 },
    { id: 33, exerciseId: 1 },
  ],
};

const NO_SETTINGS = { stepMode: null, durationSeconds: null, restAfterSeconds: null, note: null };

describe('routineDraft', () => {
  it('starts a new routine empty and clean', () => {
    const draft = draftFromRoutine(null);
    expect(draft).toMatchObject({ routineId: null, name: '', rows: [] });
    expect(isDraftDirty(draft)).toBe(false);
    expect(isUsableDraft(draft)).toBe(true);
  });

  it('starts from a routine with one row per position, repeats and targets included', () => {
    const draft = draftFromRoutine(routine);
    expect(draft.routineId).toBe(7);
    expect(draft.rows.map((r) => r.exerciseId)).toEqual([1, 2, 1]);
    expect(new Set(draft.rows.map((r) => r.key)).size).toBe(3);
    expect(draft.rows[0]).toMatchObject({ targetWeight: 135, targetReps: 5, targetUnit: 'kg' });
    expect(isDraftDirty(draft)).toBe(false);
  });

  it('is dirty after a rename, and clean again when the name is put back', () => {
    const draft = draftFromRoutine(routine);
    expect(isDraftDirty(setDraftName(draft, 'Pull Day'))).toBe(true);
    expect(isDraftDirty(setDraftName(setDraftName(draft, 'Pull Day'), 'Push Day'))).toBe(false);
  });

  it('adds exercises at the end in the order given, with keys never reused', () => {
    const draft = removeRow(draftFromRoutine(routine), 3);
    const next = appendExercises(draft, [9, 4, 9]);
    expect(next.rows.map((r) => r.exerciseId)).toEqual([1, 2, 9, 4, 9]);
    const keys = next.rows.map((r) => r.key);
    expect(new Set(keys).size).toBe(keys.length);
    // The removed row's key (3) is not handed out again.
    expect(keys.filter((k) => k === 3)).toHaveLength(0);
    expect(isDraftDirty(next)).toBe(true);
  });

  it('removes one occurrence of a repeated exercise, by key', () => {
    const draft = draftFromRoutine(routine);
    const next = removeRow(draft, draft.rows[2].key);
    expect(next.rows.map((r) => r.exerciseId)).toEqual([1, 2]);
    expect(next.rows[0].targetWeight).toBe(135);
  });

  it('moves a row, and ignores a move off either end', () => {
    const draft = draftFromRoutine(routine);
    expect(moveRow(draft, 0, 2).rows.map((r) => r.exerciseId)).toEqual([2, 1, 1]);
    expect(moveRow(draft, 0, 2).rows[2].targetWeight).toBe(135);
    expect(moveRow(draft, 0, -1)).toBe(draft);
    expect(moveRow(draft, 2, 3)).toBe(draft);
  });

  it('reads a reorder as a change, and the original order as none', () => {
    const draft = draftFromRoutine(routine);
    expect(isDraftDirty(moveRow(draft, 0, 1))).toBe(true);
    expect(isDraftDirty(moveRow(moveRow(draft, 0, 1), 1, 0))).toBe(false);
  });

  it('sends every position back with its target, keeping the unit it was written in', () => {
    const request = routineRequest(setDraftName(draftFromRoutine(routine), '  Push Day  '), 'lb');
    expect(request).toEqual({
      name: 'Push Day',
      family: false,
      routineType: 'standard',
      rounds: 1,
      roundRestSeconds: 0,
      roundRestUntilReady: false,
      exercises: [
        { id: 31, exerciseId: 1, targetWeight: 135, targetReps: 5, targetUnit: 'kg', ...NO_SETTINGS, section: 'main' },
        { id: 32, exerciseId: 2, targetWeight: null, targetReps: null, targetUnit: null, ...NO_SETTINGS, section: 'main' },
        { id: 33, exerciseId: 1, targetWeight: null, targetReps: null, targetUnit: null, ...NO_SETTINGS, section: 'main' },
      ],
    });
  });

  it('never sends a weight without a unit', () => {
    const draft = draftFromRoutine({ id: 1, name: 'A', exercises: [{ exerciseId: 1, targetWeight: 50 }] });
    expect(routineRequest(draft, 'kg').exercises[0].targetUnit).toBe('kg');
    expect(routineRequest(draft, undefined).exercises[0].targetUnit).toBe('lb');
  });

  // Phase 1d: each loaded step's id goes back on save, so a reorder keeps every step's identity
  // (the sets logged at it, the report). A new row has none; the server makes it a new step.
  it('sends each loaded step back with its id, and a new row without one', () => {
    let draft = moveRow(draftFromRoutine(routine), 2, 0);
    draft = appendExercises(draft, [5]);
    expect(routineRequest(draft, 'lb').exercises.map((e) => e.id)).toEqual([33, 31, 32, undefined]);
    expect(routineRequest(draft, 'lb').exercises[3]).not.toHaveProperty('id');
  });

  // A draft persisted before step ids has none: it saves exactly as it did, and the server matches
  // its rows to steps by exercise.
  it('saves a draft persisted before step ids without ids', () => {
    const old = { ...draftFromRoutine(routine), rows: draftFromRoutine(routine).rows.map(({ stepId: _s, ...r }) => r) };
    expect(isUsableDraft(old)).toBe(true);
    expect(routineRequest(old, 'lb').exercises.every((e) => !('id' in e))).toBe(true);
  });

  it('treats anything not shaped like a draft as no draft', () => {
    expect(isUsableDraft(null)).toBe(false);
    expect(isUsableDraft({})).toBe(false);
    expect(isUsableDraft({ name: 'x', rows: 'no', nextKey: 1 })).toBe(false);
    expect(isUsableDraft({ name: 'x', rows: [{ key: 1 }], nextKey: 2 })).toBe(false);
    expect(isUsableDraft({ name: 'x', rows: [], nextKey: NaN })).toBe(false);
  });

  // Phase 2a: family routines and everyone's own targets.
  describe('family and own targets', () => {
    const family = {
      id: 9,
      name: 'Family Night',
      family: true,
      editable: false,
      managedByName: 'Nate',
      exercises: [
        // Nobody's own yet: the server sent the creator's reps, never the weight.
        { id: 41, exerciseId: 1, targetWeight: null, targetReps: 10, targetUnit: null, ownTarget: false, plan: { setCount: 3, sets: [{ reps: 10, repsMax: null }] } },
        { id: 42, exerciseId: 2, targetWeight: 40, targetReps: 8, targetUnit: 'lb', ownTarget: true },
      ],
    };

    it('shows the plan’s sets and reps, never as the person own target', () => {
      const draft = draftFromRoutine(family);
      expect(draft).toMatchObject({ family: true, editable: false, managedByName: 'Nate' });
      expect(draft.rows[0]).toMatchObject({ targetReps: null, targetSetCount: null });
      expect(aimedRow(draft.rows[0])).toMatchObject({ targetReps: 10, targetSetCount: 3, planTarget: true });
      expect(aimedRow(draft.rows[1])).toBe(draft.rows[1]);
      expect(targetsRequest(draft, 'lb')).toEqual([
        { stepId: 41, targetWeight: null, targetReps: null, targetUnit: null, targetSets: [], targetSetCount: 0 },
        { stepId: 42, targetWeight: 40, targetReps: 8, targetUnit: 'lb' },
      ]);
    });

    it('a routine cached before 2a reads as an ordinary one this login may change', () => {
      const draft = draftFromRoutine(routine);
      expect(draft).toMatchObject({ family: false, editable: true, managedByName: null });
      expect(draft.rows[0]).toMatchObject({ targetWeight: 135, plan: null });
    });

    it('is dirty when Family is switched, and clean again when switched back', () => {
      const draft = draftFromRoutine(routine);
      expect(isDraftDirty(setDraftFamily(draft, true))).toBe(true);
      expect(routineRequest(setDraftFamily(draft, true), 'lb').family).toBe(true);
      expect(isDraftDirty(setDraftFamily(setDraftFamily(draft, true), false))).toBe(false);
    });

    it('a target typed in takes the default unit, and clearing the weight clears its unit', () => {
      const draft = draftFromRoutine(family);
      const typed = setRowTarget(draft, draft.rows[0].key, { targetWeight: 25 }, 'kg');
      expect(typed.rows[0]).toMatchObject({ targetWeight: 25, targetUnit: 'kg', targetReps: null });
      expect(isDraftDirty(typed)).toBe(true);
      const cleared = setRowTarget(typed, draft.rows[0].key, { targetWeight: null }, 'kg');
      expect(cleared.rows[0]).toMatchObject({ targetWeight: null, targetUnit: null });
      expect(isDraftDirty(cleared)).toBe(false);
    });

    it('typing a weight leaves the reps the plan’s; typing over them makes the target theirs', () => {
      const [{ key }] = draftFromRoutine(family).rows;
      const weighed = setRowTarget(draftFromRoutine(family), key, { targetWeight: 25 }, 'lb');
      expect(targetsRequest(weighed, 'lb')[0]).toMatchObject({ targetWeight: 25, targetReps: null, targetSetCount: 0 });
      expect(aimedRow(weighed.rows[0])).toMatchObject({ targetWeight: 25, targetReps: 10, targetSetCount: 3 });
      const typed = setRowTarget(weighed, key, { targetReps: 12 }, 'lb');
      expect(targetsRequest(typed, 'lb')[0]).toMatchObject({ targetWeight: 25, targetReps: 12, targetSetCount: 3 });
      expect(aimedRow(clearRowTarget(typed, key).rows[0])).toMatchObject({ targetWeight: null, targetReps: 10 });
    });

    it('a plan with other reps each set takes a weight for one of them, and a set’s own reps', () => {
      const plan = { setCount: 3, sets: [{ reps: 12 }, { reps: 10 }, { reps: 8 }] };
      const draft = draftFromRoutine({ ...family, exercises: [{ ...family.exercises[0], plan }] });
      const [{ key }] = draft.rows;
      expect(splitTargets(draft.rows[0], draft).map((t) => t.targetReps)).toEqual([12, 10, 8]);
      const weighed = setRowRoundTarget(draft, key, 1, { targetWeight: 55 }, 'lb');
      expect(splitTargets(weighed.rows[0], weighed)).toMatchObject([{ targetWeight: null, targetReps: 12 }, { targetWeight: 55, targetReps: 10 }, { targetReps: 8 }]);
      expect(targetsRequest(weighed, 'lb')[0].targetSets.map((t) => t.targetReps)).toEqual([null, null, null]);
      const typed = setRowRoundTarget(weighed, key, 2, { targetReps: 6 }, 'lb');
      expect(targetsRequest(typed, 'lb')[0].targetSets.map((t) => t.targetReps)).toEqual([12, 10, 6]);
    });

    it('whoever plans the routine has no plan beneath their own, and a copy of a step is theirs', () => {
      const own = { id: 43, exerciseId: 1, targetWeight: 135, targetUnit: 'lb', targetReps: 8, targetSetCount: 3, ownTarget: true, plan: { setCount: 3, sets: [{ reps: 8, repsMax: null }] } };
      const mine = draftFromRoutine({ ...family, exercises: [own] });
      expect(aimedRow(clearRowTarget(mine, 1).rows[0]).targetReps).toBeNull();
      const theirs = duplicateRow(draftFromRoutine(family), 1);
      expect(routineRequest(theirs, 'lb').exercises[1]).toMatchObject({ targetReps: 10, targetSetCount: 3 });
      expect(routineRequest(theirs, 'lb').exercises[0]).toMatchObject({ targetReps: null });
    });

    // The boxes show the account's unit whatever a target was written in (StepTargets.jsx).
    it('a weight typed is in the account’s unit, and one left alone keeps the unit it was written in', () => {
      const draft = draftFromRoutine(routine);
      const key = draft.rows[0].key;
      expect(setRowTarget(draft, key, { targetWeight: 140 }, 'lb').rows[0].targetUnit).toBe('lb');
      expect(setRowTarget(draft, key, { targetReps: 9 }, 'lb').rows[0].targetUnit).toBe('kg');
      const sets = [20, 25].map((targetWeight) => ({ targetWeight, targetReps: 8, targetUnit: 'kg' }));
      const each = { ...draft, timed: false, rows: [{ ...draft.rows[0], targetSets: sets, targetSetCount: 2 }] };
      expect(setRowRoundTarget(each, key, 1, { targetWeight: 60 }, 'lb').rows[0].targetSets.map((t) => [t.targetWeight, t.targetUnit])).toEqual([[20, 'kg'], [60, 'lb']]);
    });
  });
});

// A self-paced routine's own numbers: how many sets, and one target or one each (V180).
describe('routineDraft: targets with sets', () => {
  const t = (targetWeight, targetReps) => ({ targetWeight, targetReps, targetUnit: targetWeight == null ? null : 'lb' });
  const load = (step = {}, over = {}) =>
    draftFromRoutine({ id: 4, name: 'Plain', exercises: [{ id: 1, exerciseId: 1, ...t(null, null), targetSets: null, targetSetCount: null, ...step }], ...over });
  const sent = (draft) => routineRequest(draft, 'lb').exercises[0];

  it('adds three sets, saves them, and clears them', () => {
    const added = setRowSetCount(load(), 1);
    expect(sent(added)).toMatchObject({ targetSetCount: 3, targetSets: [], targetWeight: null });
    expect(isDraftDirty(added)).toBe(true);
    const cleared = clearRowTarget(setRowTarget(added, 1, { targetWeight: 55 }, 'lb'), 1);
    expect(sent(cleared)).toMatchObject({ targetSetCount: 0, targetSets: [], targetWeight: null, targetUnit: null });
    expect(isDraftDirty(cleared)).toBe(false);
  });

  it('gives each set its own, one more for an added set, and none for a set taken away', () => {
    let draft = setRowSplit(load({ ...t(45, 12), targetSetCount: 2 }), 1, true);
    draft = setRowRoundTarget(draft, 1, 1, { targetWeight: 55, targetReps: 10 }, 'lb');
    draft = setRowSetCount(draft, 1, 3);
    expect(splitTargets(draft.rows[0], draft)).toEqual([t(45, 12), t(55, 10), t(55, 10)]);
    draft = setRowSetCount(draft, 1, 2);
    expect(sent(draft)).toMatchObject({ targetSetCount: 2, targetSets: [t(45, 12), t(55, 10)] });
    // Off and on again brings them back.
    draft = setRowSplit(setRowSplit(draft, 1, false), 1, true);
    expect(splitTargets(draft.rows[0], draft)).toEqual([t(45, 12), t(55, 10)]);
  });

  it('keeps the sets while the routine is Timed, and the rounds while it is not', () => {
    const list = [t(45, 12), t(55, 10), t(65, 8)];
    const timed = setDraftTimed(load({ ...t(45, 12), targetSetCount: 3, targetSets: list }), true, () => null);
    expect(sent(timed)).toMatchObject({ targetSetCount: 3, targetSets: list });
    const wasTimed = load({ ...t(45, 12), targetSets: list });
    expect(sent(wasTimed)).toMatchObject({ targetSetCount: 3, targetSets: list });
    expect(isDraftDirty(wasTimed)).toBe(false);
  });

  it('leaves out what a routine cached by an older build never said', () => {
    const old = sent(load({ targetSets: undefined, targetSetCount: undefined }));
    expect(old.targetSets).toBeUndefined();
    expect(old.targetSetCount).toBeUndefined();
  });

  it('a draft an older build saved has not changed', () => {
    const draft = load({ ...t(45, 12) });
    draft.base.steps = draft.base.steps.map((step) => step.slice(0, -2));
    expect(isDraftDirty(draft)).toBe(false);
  });
});

// Rounds and sections (the builder hand-off, Dec 2026).
describe('routineDraft: rounds and sections', () => {
  const sectioned = () =>
    draftFromRoutine({
      id: 1,
      name: 'Circuit',
      rounds: 3,
      roundRestSeconds: 60,
      exercises: [
        { exerciseId: 2, section: 'main', restAfterSeconds: 10 },
        { exerciseId: 1, section: 'warmup' },
        { exerciseId: 3, section: 'main' },
        { exerciseId: 4, section: 'cooldown' },
      ],
    });
  const layout = (d) => d.rows.map((r) => [r.exerciseId, r.section]);

  it('loads the steps in section order, a step with no section in the Workout', () => {
    expect(layout(sectioned())).toEqual([[1, 'warmup'], [2, 'main'], [3, 'main'], [4, 'cooldown']]);
    expect(draftFromRoutine({ id: 2, name: 'Old', exercises: [{ exerciseId: 1 }] }).rows[0].section).toBe('main');
  });

  it('keeps rounds between 1 and 10, and counts a change as unsaved', () => {
    expect(setCircuit(sectioned(), 0, { rounds: 0 }).rounds).toBe(1);
    expect(setCircuit(sectioned(), 0, { rounds: 10 }).rounds).toBe(10);
    expect(isDraftDirty(setCircuit(sectioned(), 0, { rounds: 4 }))).toBe(true);
    expect(isDraftDirty(setCircuit(sectioned(), 0, { rounds: 3 }))).toBe(false);
  });

  it('keeps the round rest time when Until ready is switched on, and picking a time clears it', () => {
    const ready = setCircuit(sectioned(), 0, { roundRestUntilReady: true });
    expect(ready).toMatchObject({ roundRestSeconds: 60, roundRestUntilReady: true });
    expect(setCircuit(ready, 0, { roundRestSeconds: 90, roundRestUntilReady: false })).toMatchObject({ roundRestSeconds: 90, roundRestUntilReady: false });
  });

  it('adds to the section asked for, at that section’s end', () => {
    const d = appendExercises(sectioned(), [9], undefined, 'warmup');
    expect(layout(d)).toEqual([[1, 'warmup'], [9, 'warmup'], [2, 'main'], [3, 'main'], [4, 'cooldown']]);
  });

  it('crosses a heading with one arrow press, changing only the section', () => {
    const d = moveRowByOne(sectioned(), 1, -1);
    expect(layout(d)).toEqual([[1, 'warmup'], [2, 'warmup'], [3, 'main'], [4, 'cooldown']]);
    expect(layout(moveRowByOne(d, 1, -1))).toEqual([[2, 'warmup'], [1, 'warmup'], [3, 'main'], [4, 'cooldown']]);
  });

  // Duet, Dec 13: a step moved out of the Warm-up left it empty, with no heading to cross back to.
  it('with headings shown, an arrow press at a section’s edge moves into the next section, empty or not', () => {
    const outOfWarmup = moveRowByOne(sectioned(), 0, 1, { sections: true });
    expect(layout(outOfWarmup)).toEqual([[1, 'main'], [2, 'main'], [3, 'main'], [4, 'cooldown']]);
    // The Warm-up is empty now; up from the Workout's first step puts it back.
    expect(layout(moveRowByOne(outOfWarmup, 0, -1, { sections: true }))).toEqual(layout(sectioned()));
    // An empty Workout is not skipped: the Warm-up's last step goes into it, not into the Cool-down.
    const noMain = { ...sectioned(), rows: sectioned().rows.filter((r) => r.section !== 'main') };
    expect(layout(moveRowByOne(noMain, 0, 1, { sections: true }))).toEqual([[1, 'main'], [4, 'cooldown']]);
    // Nothing comes before the Warm-up or after the Cool-down.
    expect(moveRowByOne(noMain, 1, 1, { sections: true })).toBe(noMain);
  });

  it('without headings, an arrow press at the end of the list does nothing', () => {
    const d = sectioned();
    expect(moveRowByOne(d, 0, -1)).toBe(d);
  });

  it('a dragged step joins the section of the step it was dropped on', () => {
    expect(layout(moveRow(sectioned(), 0, 3))).toEqual([[2, 'main'], [3, 'main'], [4, 'cooldown'], [1, 'cooldown']]);
  });

  it('copies one step’s rest to every step in its own section only', () => {
    const d = sectioned();
    const rests = copyRestToSection(d, d.rows[1].key).rows.map((r) => r.restAfterSeconds ?? null);
    expect(rests).toEqual([null, 10, 10, null]);
  });

  it('Undo puts a removed step back where it was', () => {
    const d = sectioned();
    const row = d.rows[2];
    const after = removeRow(d, row.key);
    expect(putBack(after, d, [row], after).rows).toEqual(d.rows);
  });

  it('sends the rounds, the round rest and each step’s section', () => {
    const request = routineRequest(setCircuit(sectioned(), 0, { roundRestUntilReady: true }), 'lb');
    expect(request).toMatchObject({ rounds: 3, roundRestSeconds: 60, roundRestUntilReady: true });
    expect(request.exercises.map((e) => e.section)).toEqual(['warmup', 'main', 'main', 'cooldown']);
  });
});

describe('copyRestSummary', () => {
  const rows = [
    { key: 'w', section: 'warmup', restAfterSeconds: null },
    { key: 'a', section: 'main', restAfterSeconds: 30 },
    { key: 'b', section: 'main', restAfterSeconds: null },
    { key: 'c', section: 'main', restAfterSeconds: null },
  ];
  const draft = { rows };

  it('names the rest and the steps that rest, in that section alone', () => {
    // Three workout steps: the last rests on nothing, so two.
    expect(copyRestSummary(draft, 'a')).toBe('Rest 0:30 set on 2 steps.');
  });

  it('says the rest was removed when the step has none', () => {
    expect(copyRestSummary(draft, 'b')).toBe('Rest removed from 2 steps.');
  });

  it('has nothing to say for a one-step section or an unknown step', () => {
    expect(copyRestSummary(draft, 'w')).toBeNull();
    expect(copyRestSummary(draft, 'zzz')).toBeNull();
  });
});

describe('a different target each round', () => {
  const set = (targetWeight, targetReps) => ({ targetWeight, targetReps, targetUnit: targetWeight == null ? null : 'lb' });
  const PYRAMID = [set(95, 12), set(115, 10), set(135, 8)];
  const routineWith = (targetSets, single = set(95, 12)) => ({
    id: 5, name: 'Push', routineType: 'timed', rounds: 3,
    exercises: [{ id: 51, exerciseId: 1, stepMode: 'until_done', section: 'main', ...single, targetSets }],
  });
  const sent = (draft) => {
    const { targetWeight, targetReps, targetSets } = routineRequest(draft, 'lb').exercises[0];
    return { single: [targetWeight, targetReps], sets: targetSets?.map((t) => [t.targetWeight, t.targetReps]) };
  };

  it('loads, saves and edits a target per round, the first being the step’s own', () => {
    let draft = draftFromRoutine(routineWith(PYRAMID));
    expect(sent(draft)).toEqual({ single: [95, 12], sets: [[95, 12], [115, 10], [135, 8]] });
    expect(isDraftDirty(draft)).toBe(false);
    draft = setRowRoundTarget(draft, 1, 0, { targetWeight: 100 }, 'lb');
    draft = setRowRoundTarget(draft, 1, 2, { targetReps: null }, 'lb');
    expect(isDraftDirty(draft)).toBe(true);
    expect(sent(draft)).toEqual({ single: [100, 12], sets: [[100, 12], [115, 10], [135, null]] });
  });

  it('the switch starts every round with the numbers there, and rounds alike are one target', () => {
    const draft = setRowSplit(draftFromRoutine(routineWith(null)), 1, true);
    expect(draft.rows[0].targetSets).toEqual([set(95, 12), set(95, 12), set(95, 12)]);
    expect(isDraftDirty(draft)).toBe(false);
    expect(sent(draft).sets).toEqual([]);
    expect(sent(setRowRoundTarget(draft, 1, 1, { targetWeight: 105 }, 'lb')).sets).toEqual([[95, 12], [105, 12], [95, 12]]);
  });

  it('off keeps the first round’s, and back on restores the rest until the one target is typed over', () => {
    const off = setRowSplit(draftFromRoutine(routineWith(PYRAMID)), 1, false);
    expect(sent(off)).toEqual({ single: [95, 12], sets: [] });
    expect(sent(setRowSplit(off, 1, true)).sets).toEqual([[95, 12], [115, 10], [135, 8]]);
    const typed = setRowTarget(off, 1, { targetWeight: 80 }, 'lb');
    expect(sent(setRowSplit(typed, 1, true))).toEqual({ single: [80, 12], sets: [] });
  });

  it('a new round copies the last; one taken away comes back before saving, and is not saved', () => {
    const draft = draftFromRoutine(routineWith(PYRAMID));
    expect(sent(setCircuit(draft, 0, { rounds: 4 })).sets.at(-1)).toEqual([135, 8]);
    const two = setCircuit(draft, 0, { rounds: 2 });
    expect(sent(two).sets).toEqual([[95, 12], [115, 10]]);
    expect(sent(setCircuit(two, 0, { rounds: 3 })).sets).toEqual([[95, 12], [115, 10], [135, 8]]);
    expect(sent(setCircuit(draft, 0, { rounds: 1 }))).toEqual({ single: [95, 12], sets: [] });
  });

  it('a duplicate copies the rounds, and a warm-up step has one target', () => {
    const draft = duplicateRow(draftFromRoutine(routineWith(PYRAMID)), 1);
    expect(routineRequest(draft, 'lb').exercises[1].targetSets).toHaveLength(3);
    const warm = { ...draft, rows: draft.rows.map((r) => ({ ...r, section: 'warmup' })) };
    expect(sent(warm)).toEqual({ single: [95, 12], sets: [] });
  });

  // A list cached, or a draft kept, from before: saying nothing makes the server keep what it has.
  it('says nothing about rounds it never knew', () => {
    const draft = draftFromRoutine(routineWith(undefined));
    expect(JSON.parse(JSON.stringify(routineRequest(draft, 'lb'))).exercises[0]).not.toHaveProperty('targetSets');
    const kept = { ...draft, base: { ...draft.base, steps: draft.base.steps.map((s) => s.slice(0, -1)) } };
    expect(isDraftDirty(kept)).toBe(false);
  });

  it('a weight typed after a blank first round takes the account’s unit', () => {
    const draft = setRowSplit(draftFromRoutine(routineWith(null, set(null, null))), 1, true);
    const typed = setRowRoundTarget(draft, 1, 1, { targetWeight: 40 }, 'kg');
    expect(routineRequest(typed, 'lb').exercises[0].targetSets.map((t) => t.targetUnit)).toEqual([null, 'kg', null]);
  });
});

// A question about somebody else's change, never about the person's own save or an older app's draft (2.7's review, N1, N2).
describe('whether the routine changed since it was opened', () => {
  const saved = { id: 7, name: 'Push', tags: ['Push'], exercises: [{ id: 31, exerciseId: 1, targetReps: 8 }] };
  const mine = setDraftName(draftFromRoutine(saved), 'Push Day ');

  it('asks for another change, not for this one already there', () => {
    expect(changedSinceOpened(mine, saved)).toBe(false);
    expect(changedSinceOpened(mine, { ...saved, name: 'Theirs' })).toBe(true);
    expect(changedSinceOpened(mine, { ...saved, name: 'Push Day' })).toBe(false);
    expect(changedSinceOpened(mine, { ...saved, name: 'Push Day', exercises: [] })).toBe(true);
  });

  it('leaves tags out for a draft an app kept that never read them', () => {
    const { tags: _t, ...base } = mine.base;
    const { tags: _d, ...older } = { ...mine, base };
    expect(changedSinceOpened(older, saved)).toBe(false);
    expect(changedSinceOpened(older, { ...saved, name: 'Theirs' })).toBe(true);
  });
});

describe('alternatives', () => {
  const catalog = { 1: { trackingType: 'strength' }, 5: { trackingType: 'strength' } };
  const exerciseOf = (id) => catalog[id];
  const pressUps = { id: 7, name: 'Push', exercises: [{ id: 31, exerciseId: 1, trackingType: 'strength', targetWeight: 40, targetReps: 8, targetUnit: 'lb', alternatives: [], chosen: null, alternativeTargets: [] }] };

  it('go with the routine, in order, a blank note as none', () => {
    let draft = draftFromRoutine(pressUps);
    const { key } = draft.rows[0];
    draft = addRowAlternative(addRowAlternative(draft, key, 5), key, 6);
    draft = setRowAlternativeNote(setRowAlternativeNote(draft, key, 5, ' No bar needed '), key, 6, '  ');
    expect(routineRequest(draft).exercises[0].alternatives).toEqual([{ exerciseId: 5, note: 'No bar needed' }, { exerciseId: 6, note: null }]);
    expect(isDraftDirty(draft)).toBe(true);
    // One already there, or the step's own, is nothing new.
    expect(addRowAlternative(draft, key, 5).rows[0].alternatives).toHaveLength(2);
    expect(addRowAlternative(draft, key, 1).rows[0].alternatives).toHaveLength(2);
    expect(removeRowAlternative(draft, key, 5).rows[0].alternatives.map((a) => a.exerciseId)).toEqual([6]);
  });

  it('are left out for a routine this device cached before they existed', () => {
    const { alternatives: _a, chosen: _c, alternativeTargets: _t, ...older } = pressUps.exercises[0];
    expect(routineRequest(draftFromRoutine({ ...pressUps, exercises: [older] })).exercises[0]).not.toHaveProperty('alternatives');
  });

  it('keep each exercise its own numbers as the check moves', () => {
    let draft = draftFromRoutine({ ...pressUps, exercises: [{ ...pressUps.exercises[0], alternatives: [{ exerciseId: 5, note: null }] }] });
    const { key } = draft.rows[0];
    draft = chooseRowExercise(draft, key, 5, exerciseOf);
    expect(draft.rows[0]).toMatchObject({ targetWeight: null, targetReps: 8, carriedTargets: true });
    expect(chooseRowExercise(draft, key, 1, exerciseOf).rows[0]).toMatchObject({ targetWeight: 40, targetReps: 8 });
  });
});

describe('replacing an exercise in place', () => {
  const exerciseOf = (id) => ({ id, trackingType: id === 9 ? 'duration' : 'weight_reps' });
  const planned = draftFromRoutine({
    ...routine,
    routineType: 'timed',
    rounds: 3,
    exercises: [
      { id: 31, exerciseId: 1, stepMode: 'countdown', durationSeconds: 40, restAfterSeconds: 20, note: 'Slow', targetWeight: 135, targetReps: 8, targetUnit: 'lb', alternatives: [{ exerciseId: 5, note: 'No bar' }, { exerciseId: 6, note: null }] },
      { id: 32, exerciseId: 2, stepMode: 'until_done' },
    ],
  });
  const { key } = planned.rows[0];

  it('keeps its place, times, note and reps, never the weight, as a new step', () => {
    const next = replaceRowExercise(planned, key, 5, exerciseOf);
    expect(next.rows[0]).toMatchObject({ key, exerciseId: 5, stepId: null, durationSeconds: 40, restAfterSeconds: 20, note: 'Slow', targetReps: 8, targetWeight: null });
    expect(next.rows[0].alternatives).toEqual([{ exerciseId: 6, note: null }]);
    expect(next.rows[1]).toBe(planned.rows[1]);
    // The reps are saved with it: they are this step's now, not another's shown here.
    expect(routineRequest(next, 'lb').exercises[0]).toMatchObject({ exerciseId: 5, targetReps: 8 });
    expect(isDraftDirty(next)).toBe(true);
  });

  it('says whose place it takes, so a program\u2019s weeks keep their sets and reps for it', () => {
    const twice = replaceRowExercise(replaceRowExercise(planned, key, 5, exerciseOf), key, 9, exerciseOf);
    const [first, second] = routineRequest(twice, 'lb').exercises;
    expect(first).toMatchObject({ exerciseId: 9, replacesStepId: 31 });
    expect(first).not.toHaveProperty('id');
    expect(second).not.toHaveProperty('replacesStepId');
    const saved = { exercises: [{ id: 40, exerciseId: 9 }, { id: 32, exerciseId: 2 }] };
    expect(replacedSteps(twice, saved, exerciseOf)).toEqual([{ from: 31, to: 40, repsCarry: false }]);
    expect(replacedSteps(planned, saved, exerciseOf)).toEqual([]);
    // A copy of it is a new exercise, in nobody's place.
    expect(routineRequest(duplicateRow(twice, key), 'lb').exercises.map((e) => e.replacesStepId)).toEqual([31, undefined, undefined]);
  });

  it('starts from the routine\u2019s own targets while an alternative is checked, and leaves reps behind for a hold', () => {
    expect(replaceRowExercise(chooseRowExercise(planned, key, 6, exerciseOf), key, 7, exerciseOf).rows[0]).toMatchObject({ exerciseId: 7, chosenExerciseId: null, targetReps: 8 });
    expect(replaceRowExercise(planned, key, 9, exerciseOf).rows[0].targetReps ?? null).toBeNull();
  });

  it('keeps the reps of each round, without their weights', () => {
    const each = draftFromRoutine({ ...routine, routineType: 'timed', rounds: 3, exercises: [{ id: 31, exerciseId: 1, stepMode: 'until_done', targetWeight: 95, targetReps: 21, targetUnit: 'lb', targetSets: [21, 15, 9].map((targetReps) => ({ targetWeight: 95, targetUnit: 'lb', targetReps })) }] });
    const [saved] = routineRequest(replaceRowExercise(each, each.rows[0].key, 5, exerciseOf), 'lb').exercises;
    expect(saved).toMatchObject({ exerciseId: 5, targetReps: 21, targetWeight: null });
    expect(saved.targetSets.map((t) => [t.targetReps, t.targetWeight])).toEqual([[21, null], [15, null], [9, null]]);
  });

  it('keeps the number of sets of a self-paced one, for a hold too', () => {
    const plain = draftFromRoutine({ ...routine, exercises: [{ id: 31, exerciseId: 1, targetWeight: 135, targetReps: 5, targetUnit: 'lb', targetSetCount: 4 }] });
    expect(replaceRowExercise(plain, plain.rows[0].key, 9, exerciseOf).rows[0]).toMatchObject({ targetSetCount: 4, targetReps: null, targetWeight: null });
  });

  it('takes the person\u2019s own target for the alternative they already do, and there is no swap left', () => {
    const own = draftFromRoutine({
      ...routine,
      exercises: [{ id: 31, exerciseId: 1, targetWeight: 135, targetReps: 5, targetUnit: 'lb', alternatives: [{ exerciseId: 5, note: null }], chosenExerciseId: 5, alternativeTargets: [{ exerciseId: 5, targetWeight: 50, targetReps: 12, targetUnit: 'lb' }] }],
    });
    const next = replaceRowExercise(own, own.rows[0].key, 5, exerciseOf);
    expect(next.rows[0]).toMatchObject({ exerciseId: 5, targetWeight: 50, targetReps: 12, alternatives: [], chosenExerciseId: null });
  });

  it('makes the sets and reps somebody else planned theirs, as a copy does', () => {
    const family = draftFromRoutine({ ...routine, exercises: [{ id: 31, exerciseId: 1, targetReps: 10, ownTarget: false, plan: { setCount: 3, sets: [{ reps: 10, repsMax: 12 }] } }] });
    const next = replaceRowExercise(family, family.rows[0].key, 5, exerciseOf);
    expect(next.rows[0]).toMatchObject({ exerciseId: 5, plan: null, targetReps: 10, targetRepsMax: 12, targetSetCount: 3 });
  });

  it('leaves behind the weight lifted in the workout it was saved from', () => {
    const workoutWeights = [{ targetWeight: 95, targetUnit: 'lb' }];
    const saved = draftFromRoutine(routine);
    const draft = { ...saved, rows: saved.rows.map((row) => ({ ...row, targetWeight: null, targetReps: null, targetUnit: null, workoutWeights })) };
    const next = setDraftTimed(replaceRowExercise(draft, draft.rows[0].key, 5, exerciseOf), true, exerciseOf);
    expect(next.rows.map((r) => r.targetWeight).slice(0, 2)).toEqual([null, 95]);
  });
});

describe('tags', () => {
  const tagged = { ...routine, tags: ['Leg day', 'HIIT'], suggestedTagOff: false };

  it('come from the routine and go back whole, whatever else changed', () => {
    const draft = draftFromRoutine(tagged);
    expect(isDraftDirty(draft)).toBe(false);
    expect(routineRequest(setDraftName(draft, 'New name'), 'lb')).toMatchObject({ tags: ['HIIT', 'Leg day'], suggestedTagOff: false });
  });

  it('are left out of a save when this device never read them, so the server keeps what it has', () => {
    const request = routineRequest(setDraftName(draftFromRoutine(routine), 'New name'), 'lb');
    expect(request).not.toHaveProperty('tags');
    expect(request).not.toHaveProperty('suggestedTagOff');
  });

  it('go on and off, in any case, and putting one back is no change', () => {
    let draft = toggleDraftTag(draftFromRoutine(tagged), 'leg day', null);
    expect(draft.tags).toEqual(['HIIT']);
    expect(isDraftDirty(draft)).toBe(true);
    draft = toggleDraftTag(draft, 'Leg day', null);
    expect(isDraftDirty(draft)).toBe(false);
  });

  it("Huddle's suggestion is on without being saved: a tap takes it off, and another puts it back", () => {
    const off = toggleDraftTag(draftFromRoutine(null), 'Core', 'Core');
    expect(off).toMatchObject({ tags: [], suggestedTagOff: true });
    expect(isDraftDirty(off)).toBe(true);
    expect(toggleDraftTag(off, 'Core', 'Core')).toMatchObject({ tags: [], suggestedTagOff: false });
  });

  it('a type added by hand that Huddle now suggests too comes off with one tap', () => {
    const draft = draftFromRoutine({ ...routine, tags: ['Core'], suggestedTagOff: false });
    expect(toggleDraftTag(draft, 'Core', 'Core')).toMatchObject({ tags: [], suggestedTagOff: true });
  });
});
