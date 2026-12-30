import { describe, expect, it } from 'vitest';
import { initialState, reducer, selectOpenExercisesByPerson, selectRestTimersByPerson, PERSON_DEFAULTS } from './AppStateContext';
import { draftFromProgram, setWeekCount } from '../components/programs/programDraft';
import { appendExercises, draftFromRoutine, setDraftName } from '../components/routines/routineDraft';

// The active person's slice, flattened -- mirrors what the provider exposes to consumers.
function active(state) {
  return state.byPerson[state.activePersonId] || PERSON_DEFAULTS;
}

// Convenience: start every scenario with a person already selected, since all draft/routine/tab
// actions operate on the active person's slice (a no-op when there's no active person).
function withPerson(personId) {
  return reducer(initialState, { type: 'SELECT_PERSON', personId });
}

describe('AppStateContext reducer', () => {
  it('selecting a person for the first time seeds the default draft', () => {
    const next = withPerson(1);
    expect(next.activePersonId).toBe(1);
    // null == "no history yet", not a weight. The prefill effect replaces it as soon as the
    // exercise summary resolves -- see utils/formulas.js#computePrefillDraft.
    expect(active(next).weightDraft).toBeNull();
    expect(active(next).repsDraft).toBe(8);
  });

  it('each person has an independent slice -- switching away and back resumes exactly where they left off', () => {
    let state = withPerson(1);
    state = reducer(state, { type: 'SET_LAST_TAB', path: '/app/log/exercise/99' });
    state = reducer(state, { type: 'SET_DRAFT', exerciseId: 99, weight: 185, reps: 5, setCount: 0, source: 'user' });

    // Switch to person 2 -- their own (fresh) slice, unaffected by person 1.
    state = reducer(state, { type: 'SELECT_PERSON', personId: 2 });
    expect(active(state).lastLogPath).toBe('/app/log');
    expect(active(state).weightDraft).toBeNull();

    // Switch back to person 1 -- exactly where they left off.
    state = reducer(state, { type: 'SELECT_PERSON', personId: 1 });
    expect(active(state).lastTab).toBe('/app/log/exercise/99');
    expect(active(state).lastLogPath).toBe('/app/log/exercise/99');
    expect(active(state).weightDraft).toBe(185);
  });

  // The stamp is what tells ExerciseDetail whether the numbers in this slice describe the exercise
  // currently on screen and whether the person typed them. A partial write -- weight stamped to the
  // new exercise while reps still holds the old one's -- is the same bug the stamp exists to
  // prevent, so there is deliberately no way to set one without the other.
  it('SET_DRAFT writes both numbers and the whole stamp together', () => {
    let state = withPerson(1);
    state = reducer(state, { type: 'SET_DRAFT', exerciseId: 42, weight: 315, reps: 2, setCount: 3, source: 'user' });

    expect(active(state)).toMatchObject({
      weightDraft: 315,
      repsDraft: 2,
      draftExerciseId: 42,
      draftSetCount: 3,
      draftSource: 'user',
    });
  });

  it('SET_DRAFT carries a null weight through as "no history yet"', () => {
    // null is a display state (em dash), not an absent value -- it must survive the round trip
    // rather than being coerced to 0, which would claim the person is lifting zero.
    let state = withPerson(1);
    state = reducer(state, { type: 'SET_DRAFT', exerciseId: 42, weight: null, reps: 8, setCount: 0, source: 'prefill' });

    expect(active(state).weightDraft).toBeNull();
    expect(active(state).draftSource).toBe('prefill');
  });

  it('keeps each person on their own last tab', () => {
    let state = withPerson(1);
    state = reducer(state, { type: 'SET_LAST_TAB', path: '/app/history' });

    state = reducer(state, { type: 'SELECT_PERSON', personId: 2 });
    expect(active(state).lastTab).toBe('/app/log'); // first switch -> default
    state = reducer(state, { type: 'SET_LAST_TAB', path: '/app/routines' });

    state = reducer(state, { type: 'SELECT_PERSON', personId: 1 });
    expect(active(state).lastTab).toBe('/app/history');
    state = reducer(state, { type: 'SELECT_PERSON', personId: 2 });
    expect(active(state).lastTab).toBe('/app/routines');
  });

  // Left open, the old day was still there on the way back and took the next set (Duet, 2026-12-25).
  it('switching person closes the past workout being edited, at both ends', () => {
    let state = withPerson(1);
    state = reducer(state, { type: 'START_EDITING_SESSION', session: { id: 5, startedAt: '2026-01-01T00:00:00Z' } });
    state = reducer(state, { type: 'SET_LAST_TAB', path: '/app/log/exercise/3' });

    state = reducer(state, { type: 'SELECT_PERSON', personId: 2 });
    expect(state.byPerson[1]).toMatchObject({ editingSession: null, lastLogPath: '/app/log' });

    // A slice saved by an older version may still hold one.
    state = { ...state, byPerson: { ...state.byPerson, 1: { ...state.byPerson[1], editingSession: { id: 5 } } } };
    state = reducer(state, { type: 'SELECT_PERSON', personId: 1 });
    expect(active(state).editingSession).toBeNull();
  });

  it('starting a routine closes the past workout being edited', () => {
    const editing = reducer(withPerson(1), { type: 'START_EDITING_SESSION', session: { id: 5 } });
    expect(active(reducer(editing, { type: 'START_ROUTINE', routineId: 7 })).editingSession).toBeNull();
    const together = reducer(editing, {
      type: 'START_ROUTINE_TOGETHER',
      routineId: 7,
      starts: [{ personId: 1, run: { key: 'a' } }],
    });
    expect(active(together).editingSession).toBeNull();
  });

  it('starting a routine selects its first exercise', () => {
    const state = reducer(withPerson(1), { type: 'START_ROUTINE', routineId: 7, exerciseIds: [10, 20, 30] });
    expect(active(state).activeRoutineId).toBe(7);
    expect(active(state).routineIndex).toBe(0);
  });

  it('advancing goes to the given step, and a null next step finishes the routine', () => {
    let state = reducer(withPerson(1), { type: 'START_ROUTINE', routineId: 7, exerciseIds: [10, 20] });
    state = reducer(state, { type: 'RECORD_ROUTINE_STEP_LOGGED', index: 0 });
    state = reducer(state, { type: 'NEXT_EXERCISE_IN_ROUTINE', exerciseIds: [10, 20], nextIndex: 1 });
    expect(active(state).routineIndex).toBe(1);
    expect(active(state).routineLoggedSteps).toEqual([0]);

    state = reducer(state, { type: 'NEXT_EXERCISE_IN_ROUTINE', exerciseIds: [10, 20], nextIndex: null });
    expect(active(state).activeRoutineId).toBeNull();
    expect(active(state).routineLoggedSteps).toEqual([]);
  });

  it('advancing can skip over steps already done', () => {
    let state = reducer(withPerson(1), { type: 'START_ROUTINE', routineId: 7, exerciseIds: [10, 20, 30] });
    state = reducer(state, { type: 'NEXT_EXERCISE_IN_ROUTINE', exerciseIds: [10, 20, 30], nextIndex: 2 });
    expect(active(state).routineIndex).toBe(2);
  });

  it('records each routine step a set was logged at, once', () => {
    let state = reducer(withPerson(1), { type: 'START_ROUTINE', routineId: 7, exerciseIds: [10, 20, 30] });
    state = reducer(state, { type: 'RECORD_ROUTINE_STEP_LOGGED', index: 2 });
    state = reducer(state, { type: 'RECORD_ROUTINE_STEP_LOGGED', index: 0 });
    const before = state;
    state = reducer(state, { type: 'RECORD_ROUTINE_STEP_LOGGED', index: 2 });

    expect(active(state).routineLoggedSteps).toEqual([2, 0]);
    // A repeat is a no-op, so it does not re-render or re-persist.
    expect(state).toBe(before);
  });

  it('forgets the given logged routine steps and keeps the rest', () => {
    let state = reducer(withPerson(1), { type: 'START_ROUTINE', routineId: 7, exerciseIds: [10, 20, 10] });
    state = reducer(state, { type: 'RECORD_ROUTINE_STEP_LOGGED', index: 0 });
    state = reducer(state, { type: 'RECORD_ROUTINE_STEP_LOGGED', index: 1 });
    state = reducer(state, { type: 'RECORD_ROUTINE_STEP_LOGGED', index: 2 });

    state = reducer(state, { type: 'FORGET_ROUTINE_STEPS_LOGGED', indexes: [0, 2] });
    expect(active(state).routineLoggedSteps).toEqual([1]);

    const before = state;
    state = reducer(state, { type: 'FORGET_ROUTINE_STEPS_LOGGED', indexes: [0] });
    expect(state).toBe(before);
  });

  it('starting a routine clears the steps logged in the previous one', () => {
    let state = reducer(withPerson(1), { type: 'START_ROUTINE', routineId: 7, exerciseIds: [10, 20] });
    state = reducer(state, { type: 'RECORD_ROUTINE_STEP_LOGGED', index: 1 });
    state = reducer(state, { type: 'START_ROUTINE', routineId: 8, exerciseIds: [30, 40] });
    expect(active(state).routineLoggedSteps).toEqual([]);
  });

  it("keeps each person's logged routine steps their own", () => {
    let state = reducer(withPerson(1), { type: 'START_ROUTINE', routineId: 7, exerciseIds: [10, 20] });
    state = reducer(state, { type: 'RECORD_ROUTINE_STEP_LOGGED', index: 1 });

    state = reducer(state, { type: 'SELECT_PERSON', personId: 2 });
    expect(active(state).routineLoggedSteps).toEqual([]);

    state = reducer(state, { type: 'SELECT_PERSON', personId: 1 });
    expect(active(state).routineLoggedSteps).toEqual([1]);
  });

  // A time change on the past-session frame answers a round trip later.
  describe('the answer to a past-session time change', () => {
    const session = { id: 5, startedAt: '2026-01-01T10:00:00Z', endedAt: '2026-01-01T10:00:00Z' };
    const saved = { ...session, endedAt: '2026-01-01T11:00:00Z' };

    it('replaces the workout being edited', () => {
      let state = reducer(withPerson(1), { type: 'START_EDITING_SESSION', session });
      state = reducer(state, { type: 'UPDATE_EDITING_SESSION', session: saved, personId: 1 });
      expect(active(state).editingSession).toEqual(saved);
    });

    it('does not reopen the frame after Done', () => {
      let state = reducer(withPerson(1), { type: 'START_EDITING_SESSION', session });
      state = reducer(state, { type: 'DONE_EDITING_SESSION' });
      state = reducer(state, { type: 'UPDATE_EDITING_SESSION', session: saved, personId: 1 });
      expect(active(state).editingSession).toBeNull();
    });

    it("goes to the person it was asked for, never into another person's frame", () => {
      let state = reducer(withPerson(1), { type: 'START_EDITING_SESSION', session });
      state = reducer(state, { type: 'SELECT_PERSON', personId: 2 });
      state = reducer(state, { type: 'START_EDITING_SESSION', session: { id: 9, startedAt: '2026-02-01T10:00:00Z' } });
      state = reducer(state, { type: 'UPDATE_EDITING_SESSION', session: saved, personId: 1 });

      expect(active(state).editingSession.id).toBe(9);
      expect(state.byPerson[1].editingSession).toBeNull();
    });

    it('is dropped when the person has moved on to another workout', () => {
      let state = reducer(withPerson(1), { type: 'START_EDITING_SESSION', session: { id: 6, startedAt: '2026-03-01T10:00:00Z' } });
      state = reducer(state, { type: 'UPDATE_EDITING_SESSION', session: saved, personId: 1 });
      expect(active(state).editingSession.id).toBe(6);
    });
  });

  it('done editing session clears editingSession, and the Log tab opens on the Log page next', () => {
    let state = reducer(withPerson(1), { type: 'START_EDITING_SESSION', session: { id: 5, startedAt: '2026-01-01T00:00:00Z' } });
    state = reducer(state, { type: 'SET_LAST_TAB', path: '/app/log/exercise/1' });
    state = reducer(state, { type: 'DONE_EDITING_SESSION' });
    expect(active(state).editingSession).toBeNull();
    expect(active(state).lastLogPath).toBe('/app/log');
  });

  it('backing out to the picker while a routine is active preserves routine position for resuming', () => {
    let state = reducer(withPerson(1), { type: 'START_ROUTINE', routineId: 7, exerciseIds: [10, 20, 30] });
    state = reducer(state, { type: 'NEXT_EXERCISE_IN_ROUTINE', exerciseIds: [10, 20, 30], nextIndex: 1 });
    expect(active(state).routineIndex).toBe(1);

    state = reducer(state, { type: 'SET_LAST_TAB', path: '/app/log' });
    expect(active(state).activeRoutineId).toBe(7);
    expect(active(state).routineIndex).toBe(1);

    state = reducer(state, { type: 'SET_LAST_TAB', path: '/app/log/exercise/999' });
    expect(active(state).activeRoutineId).toBe(7);
    expect(active(state).routineIndex).toBe(1);
  });

  it('keeps each person their own Trends range and drill-down exercise', () => {
    let state = withPerson(1);
    state = reducer(state, { type: 'SET_TRENDS_RANGE', weeks: 4 });

    state = reducer(state, { type: 'SELECT_PERSON', personId: 2 });
    expect(active(state).trendsRangeWeeks).toBe(12);

    state = reducer(state, { type: 'SELECT_PERSON', personId: 1 });
    expect(active(state).trendsRangeWeeks).toBe(4);
  });

  // The Routines list's sort is remembered per person, on the device (loop 1, Dec 20, 2026).
  it('keeps each person their own routines sort', () => {
    let state = withPerson(1);
    expect(active(state).routineSort).toBe('own');
    state = reducer(state, { type: 'SET_ROUTINE_SORT', sort: 'recent' });

    state = reducer(state, { type: 'SELECT_PERSON', personId: 2 });
    expect(active(state).routineSort).toBe('own');

    state = reducer(state, { type: 'SELECT_PERSON', personId: 1 });
    expect(active(state).routineSort).toBe('recent');
  });

  it('keeps each person their own Trends metric selections', () => {
    let state = withPerson(1);
    state = reducer(state, { type: 'SET_TRENDS_WEEKLY_METRIC', metric: 'sets' });
    state = reducer(state, { type: 'SET_TRENDS_EXERCISE_METRIC', metric: 'totalReps' });

    state = reducer(state, { type: 'SELECT_PERSON', personId: 2 });
    expect(active(state).trendsWeeklyMetric).toBe('workouts');
    expect(active(state).trendsExerciseMetric).toBe('est1rm');

    state = reducer(state, { type: 'SELECT_PERSON', personId: 1 });
    expect(active(state).trendsWeeklyMetric).toBe('sets');
    expect(active(state).trendsExerciseMetric).toBe('totalReps');
  });

  it('ending the routine clears routine progress (and touches no screen)', () => {
    let state = reducer(withPerson(1), { type: 'START_ROUTINE', routineId: 7, exerciseIds: [10, 20, 30] });
    state = reducer(state, { type: 'NEXT_EXERCISE_IN_ROUTINE', exerciseIds: [10, 20, 30], nextIndex: 1 });
    expect(active(state).routineIndex).toBe(1);

    state = reducer(state, { type: 'RECORD_ROUTINE_STEP_LOGGED', index: 1 });
    state = reducer(state, { type: 'END_ROUTINE' });
    expect(active(state).activeRoutineId).toBeNull();
    expect(active(state).routineIndex).toBe(0);
    expect(active(state).routineLoggedSteps).toEqual([]);
  });

  it('jumping to a routine index selects that position (the caller opens its exercise)', () => {
    let state = reducer(withPerson(1), { type: 'START_ROUTINE', routineId: 7, exerciseIds: [10, 20, 30] });

    state = reducer(state, { type: 'JUMP_TO_ROUTINE_INDEX', index: 2, exerciseIds: [10, 20, 30] });
    expect(active(state).routineIndex).toBe(2);

    state = reducer(state, { type: 'JUMP_TO_ROUTINE_INDEX', index: 0, exerciseIds: [10, 20, 30] });
    expect(active(state).routineIndex).toBe(0);
  });

  it('draft/routine actions are a no-op when there is no active person', () => {
    const state = reducer(initialState, {
      type: 'SET_DRAFT',
      exerciseId: 1,
      weight: 999,
      reps: 8,
      setCount: 0,
      source: 'user',
    });
    expect(state).toBe(initialState);
  });

  it('HYDRATE replaces the whole state (clearing any prior account\'s slices)', () => {
    let state = withPerson(1);
    state = reducer(state, { type: 'SET_DRAFT', exerciseId: 1, weight: 185, reps: 5, setCount: 0, source: 'user' });

    const restored = reducer(state, {
      type: 'HYDRATE',
      activePersonId: 9,
      byPerson: { 9: { ...PERSON_DEFAULTS, weightDraft: 225 } },
    });
    expect(restored.activePersonId).toBe(9);
    expect(restored.byPerson[1]).toBeUndefined();
    expect(active(restored).weightDraft).toBe(225);
  });

  // ⚠️ The UPGRADE path, not a fresh profile. durationDraft and holdStartedAt were added to
  // PERSON_DEFAULTS after people already had persisted slices, so every existing install hydrates
  // a slice that predates them. Without HYDRATE's {...PERSON_DEFAULTS, ...slice} underlay they'd
  // come back `undefined` -- which is exactly how the Trends weekly-metric switcher blanked the
  // page on hover for everyone who had used the app before it shipped
  // (docs/incidents/2026-08-08-trends-hover-blank-page.md). A brand-new person never reproduces it.
  it('HYDRATE fills in draft fields added after a slice was persisted', () => {
    const sliceFromBeforeThisFeature = {
      selectedExerciseId: 4,
      weightDraft: 135,
      repsDraft: 8,
      draftExerciseId: 4,
      draftSetCount: 2,
      draftSource: 'user',
      lastTab: '/app/log',
    };

    const restored = reducer(initialState, {
      type: 'HYDRATE',
      activePersonId: 1,
      byPerson: { 1: sliceFromBeforeThisFeature },
    });

    expect(active(restored).durationDraft).toBe(PERSON_DEFAULTS.durationDraft);
    expect(active(restored).holdStartedAt).toBeNull();
    // The persisted values themselves must survive the underlay.
    expect(active(restored).weightDraft).toBe(135);
    expect(active(restored).draftSource).toBe('user');
  });

  // Both rest fields are written together, always. A start with no target would resume against the
  // app default instead of the target that was actually in force when the set was logged -- which
  // is the same class of bug as re-deriving the target from whatever exercise is on screen.
  it('SET_REST_TIMER writes the start and its target together, and clears both as a pair', () => {
    let state = withPerson(1);

    state = reducer(state, { type: 'SET_REST_TIMER', startedAt: 1700000000000, targetSeconds: 120 });
    expect(active(state).restStartedAt).toBe(1700000000000);
    expect(active(state).restTargetSeconds).toBe(120);

    state = reducer(state, { type: 'SET_REST_TIMER', startedAt: null, targetSeconds: null });
    expect(active(state).restStartedAt).toBeNull();
    expect(active(state).restTargetSeconds).toBeNull();
  });

  // Clearing is expressed as "no start", so a clear that forgot to null the target must not leave a
  // stale one behind for the next resume to pick up.
  it('SET_REST_TIMER drops the target whenever the start is cleared', () => {
    let state = withPerson(1);
    state = reducer(state, { type: 'SET_REST_TIMER', startedAt: 1700000000000, targetSeconds: 120 });

    state = reducer(state, { type: 'SET_REST_TIMER', startedAt: null, targetSeconds: 120 });
    expect(active(state).restTargetSeconds).toBeNull();
  });

  // Per-person isolation: the rest timer is one person's state, and switching people must not
  // carry it across.
  it('SET_REST_TIMER defaults to the active person', () => {
    let state = reducer(withPerson(1), { type: 'SET_REST_TIMER', startedAt: 1700000000000, targetSeconds: 90 });
    state = reducer(state, { type: 'SELECT_PERSON', personId: 2 });

    expect(active(state).restStartedAt).toBeNull();
    expect(state.byPerson[1].restStartedAt).toBe(1700000000000);
  });

  // Starting a timer is always the active person, but DISCARDING an expired one on boot is not:
  // that runs for every household member at once. Without an explicit target the boot sweep could
  // only ever clear one of them -- and would silently clear the WRONG person's.
  it('SET_REST_TIMER can target a person who is not active', () => {
    let state = reducer(withPerson(1), { type: 'SET_REST_TIMER', startedAt: 1700000000000, targetSeconds: 90 });
    state = reducer(state, { type: 'SELECT_PERSON', personId: 2 });

    state = reducer(state, { type: 'SET_REST_TIMER', personId: 1, startedAt: null, targetSeconds: null });

    expect(state.byPerson[1].restStartedAt).toBeNull();
    // ...and left the active person alone.
    expect(state.byPerson[2].restStartedAt).toBeNull();
  });

  it('SET_REST_TIMER targeting a person seeds their slice from the defaults', () => {
    const state = reducer(withPerson(1), {
      type: 'SET_REST_TIMER',
      personId: 5,
      startedAt: 1700000000000,
      targetSeconds: 120,
    });

    expect(state.byPerson[5].restStartedAt).toBe(1700000000000);
    expect(state.byPerson[5].repsDraft).toBe(PERSON_DEFAULTS.repsDraft);
  });
});

// The projection AppShell resumes from. It spans EVERY person, which is the whole point: a reload
// used to restore only the active person's timer, so the ring belonging to whoever was NOT holding
// the device -- the one the feature exists for -- vanished until you switched to them.
describe('selectRestTimersByPerson', () => {
  it('returns every person with a persisted rest timer, not just one', () => {
    const byPerson = {
      1: { ...PERSON_DEFAULTS, restStartedAt: 1700000000000, restTargetSeconds: 90 },
      2: { ...PERSON_DEFAULTS, restStartedAt: 1700000005000, restTargetSeconds: 120 },
    };

    expect(selectRestTimersByPerson(byPerson)).toEqual({
      1: { startedAt: 1700000000000, targetSeconds: 90 },
      2: { startedAt: 1700000005000, targetSeconds: 120 },
    });
  });

  it('omits people who are not resting', () => {
    const byPerson = {
      1: { ...PERSON_DEFAULTS, restStartedAt: 1700000000000, restTargetSeconds: 90 },
      2: { ...PERSON_DEFAULTS },
    };

    expect(Object.keys(selectRestTimersByPerson(byPerson))).toEqual(['1']);
  });

  // A slice persisted before the target existed carries a start but no target. It must still
  // resume -- against the app default -- rather than being dropped.
  it('keeps a person whose target is missing, reporting it as null', () => {
    const byPerson = { 1: { ...PERSON_DEFAULTS, restStartedAt: 1700000000000, restTargetSeconds: undefined } };

    expect(selectRestTimersByPerson(byPerson)).toEqual({ 1: { startedAt: 1700000000000, targetSeconds: null } });
  });

  it('is empty for a household where nobody is resting', () => {
    expect(selectRestTimersByPerson({ 1: { ...PERSON_DEFAULTS } })).toEqual({});
  });

  it('SET_DRAFT writes the duration alongside weight/reps and the whole stamp', () => {
    let state = withPerson(1);
    state = reducer(state, {
      type: 'SET_DRAFT',
      exerciseId: 7,
      weight: 0,
      reps: 0,
      durationSeconds: 75,
      setCount: 1,
      source: 'user',
    });
    expect(active(state).durationDraft).toBe(75);
    expect(active(state).draftExerciseId).toBe(7);
    expect(active(state).draftSource).toBe('user');
  });

  // Starting a hold says nothing about who owns the drafts, so it must not restamp them --
  // otherwise tapping the timer would hand a prefilled weight to the person as if they'd typed it.
  it('SET_HOLD_STARTED_AT does not touch the draft stamp', () => {
    let state = withPerson(1);
    state = reducer(state, {
      type: 'SET_DRAFT',
      exerciseId: 7,
      weight: 0,
      reps: 0,
      durationSeconds: 30,
      setCount: 0,
      source: 'prefill',
    });
    state = reducer(state, { type: 'SET_HOLD_STARTED_AT', startedAt: 1755000000000 });

    expect(active(state).holdStartedAt).toBe(1755000000000);
    expect(active(state).draftSource).toBe('prefill');
    expect(active(state).draftExerciseId).toBe(7);
  });

  it('the hold timestamp is per person, like every other draft field', () => {
    let state = withPerson(1);
    state = reducer(state, { type: 'SET_HOLD_STARTED_AT', startedAt: 111 });
    state = reducer(state, { type: 'SELECT_PERSON', personId: 2 });
    expect(active(state).holdStartedAt).toBeNull();

    state = reducer(state, { type: 'SELECT_PERSON', personId: 1 });
    expect(active(state).holdStartedAt).toBe(111);
  });

  it('RECONCILE_PEOPLE drops slices for removed people and nulls a dangling active person', () => {
    let state = withPerson(1);
    state = reducer(state, { type: 'SELECT_PERSON', personId: 2 });
    // Person 2 is now active; remove them from the account.
    const reconciled = reducer(state, { type: 'RECONCILE_PEOPLE', personIds: [1] });
    expect(reconciled.byPerson[2]).toBeUndefined();
    expect(reconciled.byPerson[1]).toBeDefined();
    expect(reconciled.activePersonId).toBeNull();
  });

  it('RECONCILE_PEOPLE returns the same state reference when nothing changed (no render loop)', () => {
    let state = withPerson(1);
    const reconciled = reducer(state, { type: 'RECONCILE_PEOPLE', personIds: [1, 2, 3] });
    expect(reconciled).toBe(state);
  });

  it('HYDRATE with resetTab resets every restored person back to the Log tab (a fresh login)', () => {
    const restored = reducer(initialState, {
      type: 'HYDRATE',
      activePersonId: 1,
      byPerson: {
        1: { ...PERSON_DEFAULTS, lastTab: '/app/trends', weightDraft: 225 },
        2: { ...PERSON_DEFAULTS, lastTab: '/app/history' },
      },
      resetTab: true,
    });
    expect(restored.byPerson[1].lastTab).toBe('/app/log');
    expect(restored.byPerson[2].lastTab).toBe('/app/log');
    // Only the tab is reset -- the rest of each person's restored slice is untouched.
    expect(restored.byPerson[1].weightDraft).toBe(225);
  });

  it('HYDRATE without resetTab (a mid-session reload) leaves each person\'s last tab alone', () => {
    const restored = reducer(initialState, {
      type: 'HYDRATE',
      activePersonId: 1,
      byPerson: { 1: { ...PERSON_DEFAULTS, lastTab: '/app/trends' } },
    });
    expect(restored.byPerson[1].lastTab).toBe('/app/trends');
  });

  // A slice written before a field was added to PERSON_DEFAULTS must not hydrate that field as
  // undefined -- that shipped a crash-on-hover to every existing user once, and every future
  // field added here would repeat it. See docs/incidents/2026-08-08-trends-hover-blank-page.md.
  it('HYDRATE backfills defaults for fields a persisted slice predates', () => {
    const slicePersistedBeforeTheseFieldsExisted = { selectedExerciseId: 7, weightDraft: 225 };
    const restored = reducer(initialState, {
      type: 'HYDRATE',
      activePersonId: 1,
      byPerson: { 1: slicePersistedBeforeTheseFieldsExisted },
    });

    expect(restored.byPerson[1].trendsWeeklyMetric).toBe('workouts');
    expect(restored.byPerson[1].prsSort).toBe('recent');
    expect(restored.byPerson[1].routineSort).toBe('own');
    // prsMeasure is the newest such field. An undefined here would reach prMeasureSpec on the PRs
    // board's first render for every existing install -- it falls back rather than throwing, but
    // the <select> would be uncontrolled and the picker would read as having no value at all.
    expect(restored.byPerson[1].prsMeasure).toBe('est1rm');
    // The draft stamp is the newest such field. Hydrating draftExerciseId as null (rather than
    // undefined) is what makes the restored weightDraft below read as "belongs to no exercise on
    // screen" instead of being painted under whatever exercise the person lands on.
    expect(restored.byPerson[1].draftExerciseId).toBeNull();
    expect(restored.byPerson[1].draftSetCount).toBe(0);
    expect(restored.byPerson[1].draftSource).toBe('prefill');
    // The rest-timer pair is the newest such field. A slice from before the session bar shipped
    // must hydrate them as null, not undefined -- AppShell's resume reads restStartedAt directly on
    // mount, so an undefined there is evaluated on literally every existing install's first boot
    // after the deploy.
    expect(restored.byPerson[1].restStartedAt).toBeNull();
    expect(restored.byPerson[1].restTargetSeconds).toBeNull();
    // contactDraft is the newest such field. It must hydrate as null, not undefined: ContactTab
    // reads `contactDraft?.subject ?? ''` on mount, and an undefined there would make the field
    // uncontrolled on every existing install's first boot after the deploy -- React then warns and
    // the subsequent controlled render throws away whatever was typed in between.
    expect(restored.byPerson[1].contactDraft).toBeNull();
    // lastLogPath is the newest such field (the open exercise became a route): a slice from before
    // it hydrates on the Log page, never undefined, which the Log tab's link would follow.
    expect(restored.byPerson[1].lastLogPath).toBe('/app/log');
    // Backfilling must not clobber what WAS persisted.
    expect(restored.byPerson[1].weightDraft).toBe(225);
  });

  // The default moved from 'volume' to 'workouts' when the standalone workouts-per-week chart
  // folded into the weekly metric switcher. Changing a default is only safe because the backfill
  // above underlays it -- anyone who had actually PICKED one of the three older metrics must keep
  // it, or the merge reads as the app forgetting a setting rather than gaining an option.
  it('leaves a weekly metric picked before the default changed exactly where it was', () => {
    for (const metric of ['volume', 'sets', 'reps']) {
      const restored = reducer(initialState, {
        type: 'HYDRATE',
        activePersonId: 1,
        byPerson: { 1: { trendsWeeklyMetric: metric } },
      });
      expect(restored.byPerson[1].trendsWeeklyMetric).toBe(metric);
    }
  });

  // Per-person isolation for the draft specifically: a half-written bug report is exactly the kind
  // of thing that must not appear on someone else's screen when they switch in.
  it('keeps every contact draft scoped to its own person', () => {
    let state = withPerson(1);
    state = reducer(state, { type: 'SET_CONTACT_DRAFT', draft: { category: 'BUG', subject: 'A', message: 'B' } });

    state = reducer(state, { type: 'SELECT_PERSON', personId: 2 });
    expect(active(state).contactDraft).toBeNull();

    state = reducer(state, { type: 'SELECT_PERSON', personId: 1 });
    expect(active(state).contactDraft).toEqual({ category: 'BUG', subject: 'A', message: 'B' });

    state = reducer(state, { type: 'CLEAR_CONTACT_DRAFT' });
    expect(active(state).contactDraft).toBeNull();
  });

  it('HYDRATE backfills defaults on the resetTab path too', () => {
    const restored = reducer(initialState, {
      type: 'HYDRATE',
      activePersonId: 1,
      byPerson: { 1: { weightDraft: 225, lastTab: '/app/trends' } },
      resetTab: true,
    });
    expect(restored.byPerson[1].trendsWeeklyMetric).toBe('workouts');
    expect(restored.byPerson[1].lastTab).toBe('/app/log');
  });

  it('SET_PRS_SORT is per person -- one board\'s order never reorders another\'s', () => {
    let state = withPerson(1);
    state = reducer(state, { type: 'SET_PRS_SORT', sort: 'est1rm' });
    expect(active(state).prsSort).toBe('est1rm');

    state = reducer(state, { type: 'SELECT_PERSON', personId: 2 });
    expect(active(state).prsSort).toBe('recent');

    state = reducer(state, { type: 'SELECT_PERSON', personId: 1 });
    expect(active(state).prsSort).toBe('est1rm');
  });

  it('SET_PRS_MEASURE is per person -- one person comparing top weights never retargets another\'s board', () => {
    let state = withPerson(1);
    state = reducer(state, { type: 'SET_PRS_MEASURE', measure: 'heaviest' });
    expect(active(state).prsMeasure).toBe('heaviest');

    state = reducer(state, { type: 'SELECT_PERSON', personId: 2 });
    expect(active(state).prsMeasure).toBe('est1rm');

    state = reducer(state, { type: 'SELECT_PERSON', personId: 1 });
    expect(active(state).prsMeasure).toBe('heaviest');
  });

  // Two people trading one iPad each see their own body on the muscle diagram, and nobody gets a
  // guess before choosing (null means "ask").
  it('SET_BODY_FIGURE is per person, starts unset, and only ever stores male or female', () => {
    let state = withPerson(1);
    expect(active(state).bodyFigure).toBeNull();
    state = reducer(state, { type: 'SET_BODY_FIGURE', figure: 'female' });
    expect(active(state).bodyFigure).toBe('female');

    state = reducer(state, { type: 'SELECT_PERSON', personId: 2 });
    expect(active(state).bodyFigure).toBeNull();
    state = reducer(state, { type: 'SET_BODY_FIGURE', figure: 'something-else' });
    expect(active(state).bodyFigure).toBe('male');

    state = reducer(state, { type: 'SELECT_PERSON', personId: 1 });
    expect(active(state).bodyFigure).toBe('female');
  });

  // The board's record and the chart's metric are separate preferences on purpose: the two screens
  // answer different questions, so drilling into top weights across the whole board must not
  // retarget a chart the person left on est. 1RM.
  it('keeps the PRs record and the Trends chart metric independent', () => {
    let state = withPerson(1);
    state = reducer(state, { type: 'SET_PRS_MEASURE', measure: 'heaviest' });
    expect(active(state).trendsExerciseMetric).toBe('est1rm');

    state = reducer(state, { type: 'SET_TRENDS_EXERCISE_METRIC', metric: 'totalReps' });
    expect(active(state).prsMeasure).toBe('heaviest');
  });
});

// The Log tab and a relaunch go back to the last Log screen (components/log/useExerciseScreen.js).
describe('lastLogPath', () => {
  it('follows the Log page and an open exercise, and nothing else', () => {
    let state = reducer(withPerson(1), { type: 'SET_LAST_TAB', path: '/app/log/exercise/42' });
    expect(active(state).lastLogPath).toBe('/app/log/exercise/42');
    state = reducer(state, { type: 'SET_LAST_TAB', path: '/app/history' });
    expect(active(state).lastLogPath).toBe('/app/log/exercise/42');
    state = reducer(state, { type: 'SET_LAST_TAB', path: '/app/log/search' });
    expect(active(state).lastLogPath).toBe('/app/log/exercise/42');
    state = reducer(state, { type: 'SET_LAST_TAB', path: '/app/log' });
    expect(active(state).lastLogPath).toBe('/app/log');
  });

  it('SET_LAST_LOG_PATH and starting a past session move it, never onto a non-Log screen', () => {
    let state = reducer(withPerson(1), { type: 'SET_LAST_TAB', path: '/app/log/exercise/42' });
    state = reducer(state, { type: 'SET_LAST_LOG_PATH', path: '/app/log' });
    expect(active(state).lastLogPath).toBe('/app/log');
    state = reducer(state, { type: 'SET_LAST_LOG_PATH', path: '/app/log/exercise/7' });
    expect(active(state).lastLogPath).toBe('/app/log/exercise/7');
    state = reducer(state, { type: 'SET_LAST_LOG_PATH', path: '/app/history' });
    expect(active(state).lastLogPath).toBe('/app/log');
    state = reducer(state, { type: 'SET_LAST_TAB', path: '/app/log/exercise/42' });
    state = reducer(state, { type: 'START_EDITING_SESSION', session: { id: 5, startedAt: '2026-01-01T00:00:00Z' } });
    expect(active(state).lastLogPath).toBe('/app/log');
  });

  it('a fresh sign-in starts every person on the Log page', () => {
    const restored = reducer(initialState, {
      type: 'HYDRATE',
      activePersonId: 1,
      resetTab: true,
      byPerson: { 1: { lastTab: '/app/history', lastLogPath: '/app/log/exercise/42' } },
    });
    expect(restored.byPerson[1].lastTab).toBe('/app/log');
    expect(restored.byPerson[1].lastLogPath).toBe('/app/log');
  });
});

describe('routineDraft', () => {
  const draft = draftFromRoutine({ id: 7, name: 'Push', exercises: [{ exerciseId: 1 }, { exerciseId: 2 }] });

  it('is per person, and survives switching away and back', () => {
    let s = reducer(withPerson(1), { type: 'SET_ROUTINE_DRAFT', draft });
    s = reducer(s, { type: 'SELECT_PERSON', personId: 2 });
    expect(active(s).routineDraft).toBeNull();
    s = reducer(s, { type: 'SELECT_PERSON', personId: 1 });
    expect(active(s).routineDraft).toEqual(draft);
  });

  it('applies each change to the CURRENT draft, so two quick changes both land', () => {
    let s = reducer(withPerson(1), { type: 'SET_ROUTINE_DRAFT', draft });
    s = reducer(s, { type: 'UPDATE_ROUTINE_DRAFT', fn: (d) => appendExercises(d, [3]) });
    s = reducer(s, { type: 'UPDATE_ROUTINE_DRAFT', fn: (d) => setDraftName(d, 'Push day') });
    expect(active(s).routineDraft.name).toBe('Push day');
    expect(active(s).routineDraft.rows.map((r) => r.exerciseId)).toEqual([1, 2, 3]);
  });

  it('a change with no draft, or an unreadable one, leaves the state alone', () => {
    const none = withPerson(1);
    expect(reducer(none, { type: 'UPDATE_ROUTINE_DRAFT', fn: () => draft })).toBe(none);
    const junk = reducer(none, { type: 'SET_ROUTINE_DRAFT', draft: { rows: 'nope' } });
    expect(reducer(junk, { type: 'UPDATE_ROUTINE_DRAFT', fn: () => draft })).toBe(junk);
  });

  it('clears', () => {
    let s = reducer(withPerson(1), { type: 'SET_ROUTINE_DRAFT', draft });
    s = reducer(s, { type: 'CLEAR_ROUTINE_DRAFT' });
    expect(active(s).routineDraft).toBeNull();
  });

  it('HYDRATE gives a slice persisted before the builder a null draft (the upgrade path)', () => {
    const restored = reducer(initialState, {
      type: 'HYDRATE',
      activePersonId: 1,
      byPerson: { 1: { lastTab: '/app/routines', repsDraft: 5 } },
    });
    expect(active(restored).routineDraft).toBeNull();
    expect(active(restored).repsDraft).toBe(5);
  });
});

// The timed routine player (phase 4) starts, stamps and ends each person's run by name, whoever is on
// screen: the run is the device's, not the active person's.
describe('the timed routine player', () => {
  const run = (key) => ({ key, routineId: 7, routineName: 'Intervals', startedAt: '2026-12-07T18:00:00.000Z', freshWorkout: true });

  it("starts a routine in the named person's slice, not the active one's", () => {
    const state = reducer(withPerson(1), { type: 'START_ROUTINE', routineId: 7, personId: 2, run: run('k2') });
    expect(state.byPerson[2].activeRoutineId).toBe(7);
    expect(state.byPerson[2].routineRun.key).toBe('k2');
    expect(active(state).activeRoutineId).toBeNull();
  });

  it('stamps when the run ended, once, and only on the run it names', () => {
    let state = reducer(withPerson(1), { type: 'START_ROUTINE', routineId: 7, run: run('k1') });
    state = reducer(state, { type: 'STAMP_ROUTINE_RUN_ENDED', personId: 1, key: 'other', endedAt: 'x' });
    expect(active(state).routineRun.endedAt).toBeUndefined();
    state = reducer(state, { type: 'STAMP_ROUTINE_RUN_ENDED', personId: 1, key: 'k1', endedAt: '2026-12-07T18:20:00.000Z' });
    state = reducer(state, { type: 'STAMP_ROUTINE_RUN_ENDED', personId: 1, key: 'k1', endedAt: '2026-12-07T19:00:00.000Z' });
    expect(active(state).routineRun.endedAt).toBe('2026-12-07T18:20:00.000Z');
  });

  it("ends one person's routine by its run, leaving one they started since alone", () => {
    let state = reducer(withPerson(1), { type: 'START_ROUTINE', routineId: 7, personId: 2, run: run('k2') });
    state = reducer(state, { type: 'END_ROUTINE_FOR', personId: 2, key: 'stale' });
    expect(state.byPerson[2].activeRoutineId).toBe(7);
    state = reducer(state, { type: 'END_ROUTINE_FOR', personId: 2, key: 'k2' });
    expect(state.byPerson[2].activeRoutineId).toBeNull();
    expect(state.byPerson[2].routineRun).toBeNull();
  });

  it("sends a family run's other people to the player without touching their Log tab's place", () => {
    const state = reducer(withPerson(1), {
      type: 'START_ROUTINE_TOGETHER',
      routineId: 7,
      firstPath: '/app/play',
      activePersonId: 1,
      starts: [
        { personId: 1, run: run('k1') },
        { personId: 2, run: run('k2') },
      ],
    });
    expect(state.byPerson[2].lastTab).toBe('/app/play');
    expect(state.byPerson[2].lastLogPath).toBe('/app/log');
    expect(active(state).lastTab).not.toBe('/app/play');
  });
});

describe('programDraft', () => {
  const addWeek = (d) => setWeekCount(d, d.weeks.length + 1);
  const held = () => reducer(withPerson(1), { type: 'SET_PROGRAM_DRAFT', draft: draftFromProgram(null) });

  it('is kept for each person, and two quick changes both land', () => {
    let s = held();
    s = reducer(s, { type: 'UPDATE_PROGRAM_DRAFT', fn: addWeek });
    s = reducer(s, { type: 'UPDATE_PROGRAM_DRAFT', fn: addWeek });
    expect(active(s).programDraft.weeks).toHaveLength(6);
    expect(active(reducer(s, { type: 'SELECT_PERSON', personId: 2 })).programDraft).toBeNull();
    expect(active(reducer(s, { type: 'SET_PROGRAM_DRAFT', draft: null })).programDraft).toBeNull();
  });

  it('is null after an update from a build without it, and a shape it cannot read is left alone', () => {
    const { programDraft: _gone, ...older } = PERSON_DEFAULTS;
    const s = reducer(initialState, { type: 'HYDRATE', activePersonId: 1, byPerson: { 1: older } });
    expect(active(s).programDraft).toBeNull();
    const odd = reducer(held(), { type: 'SET_PROGRAM_DRAFT', draft: { name: 'x' } });
    expect(reducer(odd, { type: 'UPDATE_PROGRAM_DRAFT', fn: addWeek })).toBe(odd);
  });
});

describe('the exercise each person left open, for "Working out now"', () => {
  const NOW = 1_800_000_000_000;
  const path = '/app/log/exercise/10';

  it('is known, with the time, once somebody else is on screen, and says nothing of their numbers', () => {
    let state = reducer(withPerson(1), { type: 'SET_LAST_TAB', path });
    expect(selectOpenExercisesByPerson(state.byPerson)).toEqual({});
    state = reducer(state, { type: 'SELECT_PERSON', personId: 2, at: NOW });
    expect(selectOpenExercisesByPerson(state.byPerson)).toEqual({ 1: { exerciseId: 10, leftScreenAt: NOW } });
  });

  it('goes with "← Log", and with a past workout, whose exercise is not being done now', () => {
    const back = reducer(reducer(withPerson(1), { type: 'SET_LAST_TAB', path }), { type: 'SET_LAST_TAB', path: '/app/log' });
    expect(selectOpenExercisesByPerson(reducer(back, { type: 'SELECT_PERSON', personId: 2, at: NOW }).byPerson)).toEqual({});
    let editing = reducer(withPerson(1), { type: 'START_EDITING_SESSION', session: { id: 5, startedAt: '2026-12-01T10:00:00Z' } });
    editing = reducer(editing, { type: 'SET_LAST_TAB', path });
    expect(selectOpenExercisesByPerson(reducer(editing, { type: 'SELECT_PERSON', personId: 2, at: NOW }).byPerson)).toEqual({});
  });

  it('leaves the person switched to exactly where they were', () => {
    let state = reducer(withPerson(1), { type: 'SET_LAST_TAB', path });
    state = reducer(state, { type: 'SELECT_PERSON', personId: 2, at: NOW });
    state = reducer(state, { type: 'SET_LAST_TAB', path });
    const chris = state.byPerson[2];
    state = reducer(state, { type: 'SELECT_PERSON', personId: 1, at: NOW + 1 });
    state = reducer(state, { type: 'SET_LAST_TAB', path: '/app/log/exercise/11' });
    state = reducer(state, { type: 'SELECT_PERSON', personId: 2, at: NOW + 2 });
    expect(state.byPerson[2]).toEqual({ ...chris, leftScreenAt: NOW + 1 });
    expect(active(state).lastLogPath).toBe(path);
  });
});
