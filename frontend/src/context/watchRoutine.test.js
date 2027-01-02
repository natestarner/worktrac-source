import { expect, it } from 'vitest';
import { PERSON_DEFAULTS, reducer, selectRoutinePlacesByPerson } from './AppStateContext';

const run = (key, startedAt = '2026-12-24T10:00:00Z') => ({ key, routineId: 3, routineName: 'Legs', startedAt });
const state = (slice = {}) => ({ activePersonId: 7, byPerson: { 7: { ...PERSON_DEFAULTS, ...slice } } });
const apply = (s, over) => reducer(s, { type: 'APPLY_WATCH_ROUTINE', personId: 7, run: run('a'), index: 1, loggedSteps: [0], startedOnWatch: false, ...over });
const here = { activeRoutineId: 3, routineRun: run('a'), routineIndex: 0, routineLoggedSteps: [2] };

it('moves a run already here to where the Watch is, keeping steps logged on either', () => {
  expect(apply(state(here)).byPerson[7]).toMatchObject({ routineIndex: 1, routineLoggedSteps: [2, 0] });
});

it('remembers the step this page was at while the Watch moves on, until one is chosen here', () => {
  const from = (s) => s.byPerson[7].routineMovedFrom;
  const path = '/app/log/exercise/1';
  const moved = apply(state({ ...here, lastLogPath: path }));
  expect(from(moved)).toEqual({ key: 'a', index: 0, path });
  expect(from(apply(moved, { index: 2 }))).toEqual({ key: 'a', index: 0, path });
  expect(from(reducer(moved, { type: 'JUMP_TO_ROUTINE_INDEX', index: 1 }))).toBeNull();
  expect(from(reducer(moved, { type: 'NEXT_EXERCISE_IN_ROUTINE', nextIndex: 2 }))).toBeNull();
  // A set logged on the Watch, with no move, is not one.
  expect(from(apply(state(here), { index: 0 }))).toBeNull();
  // Nor is what an earlier run left.
  expect(from(apply(state({ ...here, routineIndex: 2, routineMovedFrom: { key: 'old', index: 0 }, lastLogPath: path })))).toEqual({ key: 'a', index: 2, path });
});

it('changes nothing when the Watch says what is already so', () => {
  const s = state({ ...here, routineIndex: 1, routineLoggedSteps: [0] });
  expect(apply(s)).toBe(s);
});

it('takes a routine started on the Watch, once: ended here since, it stays ended', () => {
  const started = apply(state(), { startedOnWatch: true });
  expect(started.byPerson[7]).toMatchObject({ activeRoutineId: 3, routineRun: run('a'), routineIndex: 1 });
  const ended = reducer(started, { type: 'END_ROUTINE_FOR', personId: 7, key: 'a' });
  expect(apply(ended, { startedOnWatch: true })).toBe(ended);
});

it('never brings back an older run, one this phone ended, or one handed to another phone', () => {
  const newer = state({ ...here, routineRun: run('b', '2026-12-24T11:00:00Z') });
  expect(apply(newer, { startedOnWatch: true })).toBe(newer);
  const none = state();
  expect(apply(none)).toBe(none);
  const handed = state({ handedOffRuns: ['a'] });
  expect(apply(handed, { startedOnWatch: true })).toBe(handed);
});

it('reads a slice saved before the Watch existed', () => {
  const old = state();
  delete old.byPerson[7].watchRuns;
  expect(apply(old, { startedOnWatch: true }).byPerson[7].watchRuns).toEqual(['a']);
});

it('lists only the people in a routine', () => {
  expect(selectRoutinePlacesByPerson({ ...state(here).byPerson, 8: PERSON_DEFAULTS })).toEqual({ 7: { run: run('a'), index: 0, loggedSteps: [2], sets: [], swaps: {}, movedAt: null } });
});

// Nate, 2026-12-28: "If I swap using my watch, the exercise isn't represented in the routine on my phone."
it('takes a swap made on the Watch, and the way back', () => {
  const path = '/app/log/exercise/1';
  const press = { index: 0, from: 1, exerciseId: 5, exerciseName: 'Leg Press', hold: false };
  const start = state({ ...here, routineLoggedSteps: [0], lastLogPath: path });
  const swapped = apply(start, { index: 0, swaps: [press] });
  expect(swapped.byPerson[7]).toMatchObject({
    routineIndex: 0,
    routineSwaps: { 0: { exerciseId: 5, exerciseName: 'Leg Press', trackingType: 'strength' } },
    routineMovedFrom: { key: 'a', index: 0, path, exerciseId: 1 },
  });
  expect(apply(swapped, { index: 0, swaps: [press] })).toBe(swapped);
  const back = apply(swapped, { index: 0, swaps: [{ ...press, exerciseId: 1, exerciseName: 'Squat' }] });
  expect(back.byPerson[7].routineSwaps[0].exerciseId).toBe(1);
  // Swapped and moved on before this page heard of either.
  expect(apply(start, { swaps: [press] }).byPerson[7]).toMatchObject({ routineIndex: 1, routineMovedFrom: { index: 0, exerciseId: 1 } });
  // A step this page isn't at.
  expect(apply(start, { index: 0, swaps: [{ ...press, index: 2 }] }).byPerson[7].routineMovedFrom).toBeNull();
  // In a routine started there, and nothing left over from the one before it.
  const older = state({ ...here, routineRun: run('z', '2026-12-24T09:00:00Z'), routineSwaps: { 2: press } });
  expect(Object.keys(apply(older, { startedOnWatch: true, swaps: [press] }).byPerson[7].routineSwaps)).toEqual(['0']);
});

it('lets whichever device moved or swapped last have it, however late the Watch is heard', () => {
  const press = { index: 1, from: 2, exerciseId: 5, exerciseName: 'Leg Press', hold: false, at: 1000 };
  const swappedHere = reducer(state(here), { type: 'SWAP_ROUTINE_STEP', index: 1, exercise: { exerciseId: 6, exerciseName: 'Lunge' }, at: 2000 });
  const movedHere = reducer(swappedHere, { type: 'NEXT_EXERCISE_IN_ROUTINE', nextIndex: 2, at: 3000 });
  const late = apply(movedHere, { index: 1, movedAt: 1500, loggedSteps: [0], swaps: [press] }).byPerson[7];
  expect(late).toMatchObject({ routineIndex: 2, routineMovedFrom: null, routineSwaps: { 1: { exerciseId: 6 } } });
  expect(late.routineLoggedSteps).toContain(0); // what was logged there still counts
  const since = apply(movedHere, { index: 1, movedAt: 3500, swaps: [{ ...press, at: 3200 }] }).byPerson[7];
  expect(since).toMatchObject({ routineIndex: 1, routineSwaps: { 1: { exerciseId: 5 } } });
  // A Watch app from before this says no time.
  expect(apply(movedHere, { index: 1 }).byPerson[7].routineIndex).toBe(1);
  // A tap on the step this page is at already is no move.
  expect(reducer(state(here), { type: 'JUMP_TO_ROUTINE_INDEX', index: 0, at: 9000 }).byPerson[7].routineMovedAt).toBeNull();
});

const sets = (s, list) => reducer(s, { type: 'APPLY_WATCH_ROUTINE_SETS', personId: 7, sets: list });
const squat = (id, over) => ({ id, runKey: 'a', stepId: 11, undone: false, ...over });

it('counts a set the Watch logged at its step once, however often it is offered, and not once undone', () => {
  const one = sets(state(here), [squat('x')]);
  expect(one.byPerson[7].routineSets).toEqual([{ id: 'x', stepId: 11 }]);
  expect(sets(one, [squat('x')])).toBe(one);
  expect(sets(one, [squat('x', { undone: true })]).byPerson[7].routineSets).toEqual([]);
});

it('counts none from another run, or for an exercise that is not a step', () => {
  const s = state(here);
  expect(sets(s, [squat('x', { runKey: 'b' }), squat('y', { stepId: null })])).toBe(s);
  expect(sets(state(), [squat('x')]).byPerson[7].routineSets).toEqual([]);
});

it('counts each set at its step, and a step with none left is no longer done', () => {
  const log = (s, id) => reducer(s, { type: 'RECORD_ROUTINE_STEP_LOGGED', index: 0, set: { id, stepId: 11 } });
  const two = log(log(state({ ...here, routineLoggedSteps: [] }), 'a'), 'b');
  expect(two.byPerson[7]).toMatchObject({ routineLoggedSteps: [0], routineSets: [{ id: 'a', stepId: 11 }, { id: 'b', stepId: 11 }] });
  const one = reducer(two, { type: 'FORGET_ROUTINE_SET', id: 'a', index: 0 });
  expect(one.byPerson[7]).toMatchObject({ routineLoggedSteps: [0], routineSets: [{ id: 'b', stepId: 11 }] });
  // Taken back on the Watch while somebody else is on screen.
  const none = reducer({ ...one, activePersonId: 8 }, { type: 'FORGET_ROUTINE_SET', id: 'b', index: 0, personId: 7 });
  expect(none.byPerson[7]).toMatchObject({ routineLoggedSteps: [], routineSets: [] });
});

it('counts sets in a routine that was already running before an update', () => {
  const old = state(here);
  delete old.byPerson[7].routineSets;
  const next = reducer(old, { type: 'RECORD_ROUTINE_STEP_LOGGED', index: 0, set: { id: 'a', stepId: 11 } });
  expect(next.byPerson[7]).toMatchObject({ routineLoggedSteps: [2, 0], routineSets: [{ id: 'a', stepId: 11 }] });
  expect(reducer(old, { type: 'FORGET_ROUTINE_SET', id: 'a', index: 0 })).toBe(old);
});

// watchSim, 2026-12-29: taps made out of reach are sent again when the Watch is back, and a new tap overtakes them.
it('keeps the Watch’s own newest move against an older one of its own that arrives after it', () => {
  const newest = apply(state(here), { index: 3, movedAt: 9000 });
  expect(newest.byPerson[7]).toMatchObject({ routineIndex: 3, routineMovedAt: 9000 });
  const late = apply(newest, { index: 1, movedAt: 4000, loggedSteps: [0, 1] });
  // The step it logged still counts.
  expect(late.byPerson[7]).toMatchObject({ routineIndex: 3, routineLoggedSteps: [2, 0, 1], routineMovedAt: 9000 });
  // Said again with nothing new in it: the time is still noted, and nothing else changes.
  const same = apply(state({ ...here, routineIndex: 1, routineLoggedSteps: [0] }), { movedAt: 9000 });
  expect(same.byPerson[7]).toMatchObject({ routineIndex: 1, routineMovedAt: 9000 });
  expect(apply(same, { movedAt: 9000 })).toBe(same);
  // A Watch app from before it said when: taken as before.
  expect(apply(newest, { index: 1 }).byPerson[7].routineIndex).toBe(1);
});
