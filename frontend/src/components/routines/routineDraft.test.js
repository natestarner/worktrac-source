import { describe, expect, it } from 'vitest';
import {
  appendExercises,
  draftFromRoutine,
  isDraftDirty,
  isUsableDraft,
  moveRow,
  removeRow,
  routineRequest,
  setDraftName,
} from './routineDraft';

const routine = {
  id: 7,
  name: 'Push Day',
  exercises: [
    { id: 31, exerciseId: 1, targetWeight: 135, targetReps: 5, targetUnit: 'kg' },
    { id: 32, exerciseId: 2 },
    { id: 33, exerciseId: 1 },
  ],
};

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
      exercises: [
        { id: 31, exerciseId: 1, targetWeight: 135, targetReps: 5, targetUnit: 'kg' },
        { id: 32, exerciseId: 2, targetWeight: null, targetReps: null, targetUnit: null },
        { id: 33, exerciseId: 1, targetWeight: null, targetReps: null, targetUnit: null },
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
});
