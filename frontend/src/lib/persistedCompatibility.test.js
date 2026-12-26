import { beforeEach, describe, expect, it } from 'vitest';
import { loadAuthSnapshot } from './authSnapshot';
import { loadAppState } from './appStatePersistence';
import { readPendingCheckout } from './pendingCheckout';
import { isSessionEnded } from './endedSessions';
import { flattenHistory } from './historySync';
import { loadTimedRun } from './timedPlayPersistence';
import { viewOf } from '../utils/timedPlay';
import { groupKeyOf, isFollowing, isStarterRun } from '../utils/groupRun';
import { groupByRoutine } from '../utils/routineRuns';
import { reviewRows, reviewWrites } from '../utils/timedReview';
import { PERSON_DEFAULTS, reducer, initialState } from '../context/AppStateContext';

// What builds that are ALREADY on people's phones left on the device, frozen as literal strings.
//
// The App Store app updates when its owner updates, so someone can jump from 1.0 straight to 1.8 and
// open the new build against whatever 1.0 wrote -- skipping every format change in between, with no
// web deploy's few hours of overlap to smooth it over (checklist 7.4, api-compatibility.md). Each
// fixture below is exactly what a shipped build persisted. A change that can no longer read one of
// them fails here, before it strands an installed app on a white screen or the login page.
//
// ⚠️ Never edit a fixture to make a test pass. Add a new one for the new shape and keep the old:
// both are on someone's device. outboxCompatibility.test.js does the same for queued writes.
const SHIPPED = {
  // Auth snapshot v1: before member logins (no `membership`) and before the App Store build floor
  // (no `client`). Adopted, never discarded -- see authSnapshot.js.
  authV1: JSON.stringify({
    v: 1,
    user: { id: 7, email: 'nate@example.com' },
    account: { id: 3, name: 'Starner' },
    people: [{ id: 11, name: 'Nate', isPrimary: true }],
  }),
  // Auth snapshot v2 as the first App Store build writes it.
  authV2: JSON.stringify({
    v: 2,
    user: { id: 7, email: 'nate@example.com' },
    account: { id: 3, name: 'Starner' },
    people: [{ id: 11, name: 'Nate', isPrimary: true }],
    membership: { role: 'OWNER', personId: 11, status: 'ACTIVE' },
    client: { minSupportedNativeBuild: 0, appStoreUrl: null },
  }),
  // App state, schema version 1, with a slice holding only the fields an early build knew about.
  appState: JSON.stringify({
    version: 1,
    activePersonId: 11,
    byPerson: { 11: { lastTab: '/app/history' } },
  }),
  // App state with a routine running, as builds before routine runs (phase 1d, Dec 2026) wrote it:
  // no `routineRun`. The provider gives it one after hydrating (AppStateContext.routineRun.test).
  appStateRoutineBeforeRuns: JSON.stringify({
    version: 1,
    activePersonId: 11,
    byPerson: { 11: { activeRoutineId: 4, routineIndex: 1, routineLoggedSteps: [0] } },
  }),
  // The same, as phase 1d writes it.
  appStateRoutineRun: JSON.stringify({
    version: 1,
    activePersonId: 11,
    byPerson: {
      11: {
        activeRoutineId: 4,
        routineIndex: 1,
        routineLoggedSteps: [0],
        routineRun: { key: 'run-1', routineId: 4, routineName: 'Push Day', startedAt: '2026-12-04T10:00:00.000Z' },
      },
    },
  }),
  pendingCheckout: JSON.stringify({ sessionId: 'cs_shipped', at: Date.parse('2026-10-21T12:00:00Z') }),
  endedSessions: JSON.stringify(['901', '902']),
  // The timed routine player's run (phase 4, version 1), a family run part-way through: Nate and Max,
  // the first step done, resting. Frozen as the first build to write it does.
  timedRunV1: JSON.stringify({
    v: 1,
    key: 'group-1',
    routineId: 4,
    routineName: 'Intervals',
    startedAt: 1765130400000,
    steps: [
      { stepId: 41, exerciseId: 21, exerciseName: 'Row', stepMode: 'countdown', durationSeconds: 60, restAfterSeconds: 30, note: null, targets: { 11: { weight: 50, unit: 'lb', reps: 10, own: true } } },
      { stepId: 42, exerciseId: 22, exerciseName: 'Plank', stepMode: 'until_done', durationSeconds: null, restAfterSeconds: null, note: 'Hold', targets: {} },
    ],
    people: [
      { personId: 11, runKey: 'run-11', groupKey: 'group-1', startedAt: '2026-12-07T18:00:00.000Z', freshWorkout: true, from: 0, to: null },
      { personId: 12, runKey: 'run-12', groupKey: 'group-1', startedAt: '2026-12-07T18:00:00.000Z', freshWorkout: false, from: 0, to: null },
    ],
    seg: 2,
    segStartedAt: 1765130470000,
    pausedAt: 1765130475000,
    extra: 0,
    results: { 0: { 11: { seconds: 60, skipped: false, endedAt: 1765130470000, clockTimed: true, set: null }, 12: { seconds: 60, skipped: false, endedAt: 1765130470000, clockTimed: true, set: null } } },
    status: 'playing',
    endedAt: null,
    lastActionAt: 1765130475000,
  }),
  // A phone following a family routine started on someone else's (phase 6): Sam (12) on his own
  // phone, in step with Nate's, a step after he joined. `group` is the follower's record, and the
  // step results are rebuilt from the starter's log. Frozen as the first build to write it does.
  timedFollowerRunV1: JSON.stringify({
    v: 1,
    key: 'group-2',
    routineId: 4,
    routineName: 'Intervals',
    startedAt: 1765130400000,
    steps: [
      { stepId: 41, exerciseId: 21, exerciseName: 'Row', stepMode: 'countdown', durationSeconds: 60, restAfterSeconds: 30, note: null, targets: {} },
      { stepId: 42, exerciseId: 22, exerciseName: 'Plank', stepMode: 'until_done', durationSeconds: null, restAfterSeconds: null, note: 'Hold', targets: {} },
    ],
    rounds: 1,
    roundRest: null,
    checks: [],
    pausedMs: 0,
    people: [
      { personId: 12, runKey: 'run-12', groupKey: 'group-2', startedAt: '2026-12-07T18:00:00.000Z', freshWorkout: true, from: 0, to: null },
    ],
    seg: 2,
    segStartedAt: 1765130470000,
    pausedAt: null,
    extra: 0,
    results: { 0: { 12: { seconds: 60, skipped: false, endedAt: 1765130470000, clockTimed: true, set: null } } },
    status: 'playing',
    endedAt: null,
    lastActionAt: 1765130471000,
    group: { key: 'group-2', role: 'follower', personId: 12, starterName: 'Nate', own: false, left: false, gaps: [], rejoinFrom: null, followedAt: 1765130410000 },
  }),
  // With alternatives (2.5): Max chose the knee version, and Nate swapped to it at the first step.
  timedRunSwapped: JSON.stringify({
    v: 1,
    key: 'group-3',
    routineId: 4,
    routineName: 'Intervals',
    startedAt: 1765130400000,
    steps: [
      { stepId: 41, exerciseId: 21, exerciseName: 'Push-up', trackingType: 'strength', stepMode: 'until_done', durationSeconds: null, restAfterSeconds: null, note: null, targets: { 11: { weight: 50, unit: 'lb', reps: 10, own: true } }, alternatives: [{ exerciseId: 23, exerciseName: 'Knee Push-up', trackingType: 'strength', note: null }], chosen: { 12: { exerciseId: 23, exerciseName: 'Knee Push-up', trackingType: 'strength' } }, otherTargets: { 12: { 23: { weight: null, unit: null, reps: 15 } } } },
    ],
    people: [
      { personId: 11, runKey: 'run-11', groupKey: 'group-3', startedAt: '2026-12-07T18:00:00.000Z', freshWorkout: true, from: 0, to: null },
      { personId: 12, runKey: 'run-12', groupKey: 'group-3', startedAt: '2026-12-07T18:00:00.000Z', freshWorkout: false, from: 0, to: null },
    ],
    swaps: { 11: { 0: { exerciseId: 23, exerciseName: 'Knee Push-up', trackingType: 'strength' } } },
    keep: { 11: { 41: { exerciseId: 23, exerciseName: 'Knee Push-up', trackingType: 'strength' } } },
    seg: 1,
    segStartedAt: 1765130470000,
    pausedAt: null,
    extra: 0,
    results: { 0: { 11: { seconds: 60, skipped: false, endedAt: 1765130470000, clockTimed: false, set: null }, 12: { seconds: 60, skipped: false, endedAt: 1765130470000, clockTimed: false, set: null } } },
    status: 'review',
    endedAt: 1765130480000,
    lastActionAt: 1765130475000,
  }),
};

beforeEach(() => localStorage.clear());

describe('state persisted by shipped builds still reads', () => {
  it('auth snapshot v1 (no membership, no client)', () => {
    localStorage.setItem('worktrac-auth-snapshot', SHIPPED.authV1);
    const snapshot = loadAuthSnapshot();
    expect(snapshot.user.id).toBe(7);
    expect(snapshot.membership).toBeNull();
    expect(snapshot.client).toBeNull();
  });

  it('auth snapshot v2 with the App Store build floor', () => {
    localStorage.setItem('worktrac-auth-snapshot', SHIPPED.authV2);
    expect(loadAuthSnapshot().client).toEqual({ minSupportedNativeBuild: 0, appStoreUrl: null });
  });

  // Every field added to PERSON_DEFAULTS since the slice was written must hydrate as its default,
  // never undefined (docs/incidents/2026-08-08-trends-hover-blank-page.md).
  it('an app-state slice missing every field added since', async () => {
    localStorage.setItem('worktrac-appstate-3:7', SHIPPED.appState);
    const restored = await loadAppState(3, 7);
    expect(restored.activePersonId).toBe(11);

    const state = reducer(initialState, { type: 'HYDRATE', ...restored });
    const slice = state.byPerson[11];
    expect(slice.lastTab).toBe('/app/history');
    for (const key of Object.keys(PERSON_DEFAULTS)) {
      expect(slice[key], `PERSON_DEFAULTS.${key}`).not.toBeUndefined();
    }
  });

  it('a routine running before routine runs, and one with its run', async () => {
    localStorage.setItem('worktrac-appstate-3:7', SHIPPED.appStateRoutineBeforeRuns);
    let state = reducer(initialState, { type: 'HYDRATE', ...(await loadAppState(3, 7)) });
    expect(state.byPerson[11]).toMatchObject({ activeRoutineId: 4, routineIndex: 1, routineRun: null });

    localStorage.setItem('worktrac-appstate-3:7', SHIPPED.appStateRoutineRun);
    state = reducer(initialState, { type: 'HYDRATE', ...(await loadAppState(3, 7)) });
    expect(state.byPerson[11].routineRun).toEqual({
      key: 'run-1',
      routineId: 4,
      routineName: 'Push Day',
      startedAt: '2026-12-04T10:00:00.000Z',
    });
  });

  it('the hosted-checkout note', () => {
    localStorage.setItem('worktrac-pending-checkout', SHIPPED.pendingCheckout);
    expect(readPendingCheckout(Date.parse('2026-10-21T13:00:00Z'))).toBe('cs_shipped');
  });

  it('the ended-workout marker', () => {
    localStorage.setItem('worktrac-ended-session:11', SHIPPED.endedSessions);
    expect(isSessionEnded(11, 902)).toBe(true);
  });

  // History held in the query cache: the flat array from before the month-by-month sync, and the
  // synced shape (format 2). Both must render.
  it('History in both cached shapes', () => {
    const flat = [{ id: 2, startedAt: '2026-10-02T10:00:00Z' }, { id: 1, startedAt: '2026-09-01T10:00:00Z' }];
    expect(flattenHistory(flat)).toBe(flat);
    expect(
      flattenHistory({
        format: 2,
        months: {
          '2026-09': { fp: 'a', sessions: [flat[1]] },
          '2026-10': { fp: 'b', sessions: [flat[0]] },
        },
        checked: {},
        fullSyncedAt: 0,
      }).map((s) => s.id),
    ).toEqual([2, 1]);
  });

  // Cached by builds before and after exercises named their routine (2026-12-23). The older one is what
  // an installed app holds until its next sync, or for as long as it stays offline.
  it('History cached before an exercise said which routine it was in', () => {
    const before = JSON.parse('{"id":1,"routineName":"Push Day","entries":[{"exerciseId":5,"exerciseName":"Bench","sets":[],"note":null}]}');
    expect(groupByRoutine(before, before.entries)).toEqual([{ kind: 'plain', name: 'Push Day', entries: before.entries }]);
    const after = JSON.parse(
      '{"id":1,"routineName":"Push Day","entries":[{"exerciseId":5,"exerciseName":"Bench","sets":[],"note":null,"routineName":"Push Day"},{"exerciseId":6,"exerciseName":"Curl","sets":[],"note":null,"routineName":null}]}',
    );
    expect(groupByRoutine(after, after.entries).map((g) => g.kind)).toEqual(['routine', 'added']);
  });

  it("the timed routine player's run", () => {
    localStorage.setItem('worktrac-timedplay-3:7', SHIPPED.timedRunV1);
    const run = loadTimedRun(3, 7);
    expect(run).not.toBeNull();
    const view = viewOf(run, 1765130475000 + 60_000);
    expect(view).toMatchObject({ kind: 'rest', paused: true, remainingMs: 25_000, nextStepIndex: 1 });
    expect(run.results[0][12].seconds).toBe(60);
  });

  it('a timed run from before the review (no `review` edits) opens in the review as it was', () => {
    // Phase 5 adds run.review (the person's edits) and run.results[..][..].set; a run a phase-4 build
    // wrote has neither, and its review must still list every step with the defaults.
    const ended = { ...JSON.parse(SHIPPED.timedRunV1), status: 'review', endedAt: 1765130480000 };
    localStorage.setItem('worktrac-timedplay-3:7', JSON.stringify(ended));
    const run = loadTimedRun(3, 7);
    const rows = reviewRows(run, 11, { exerciseOf: () => ({ trackingType: 'duration' }) });
    expect(rows.map((r) => [r.index, r.ticked, r.saved])).toEqual([[0, true, false], [1, false, false]]);
    expect(reviewWrites(run, 11, rows)).toHaveLength(1);
  });

  it('a family run from before phase 6 reads as the starter\'s run of its group', () => {
    localStorage.setItem('worktrac-timedplay-3:7', SHIPPED.timedRunV1);
    const run = loadTimedRun(3, 7);
    expect(groupKeyOf(run)).toBe('group-1');
    expect(isStarterRun(run)).toBe(true);
    expect(isFollowing(run)).toBe(false);
  });

  it("a follower's run (phase 6) reads as following, and its review lists the person's steps", () => {
    localStorage.setItem('worktrac-timedplay-3:7', SHIPPED.timedFollowerRunV1);
    const run = loadTimedRun(3, 7);
    expect(isFollowing(run)).toBe(true);
    expect(isStarterRun(run)).toBe(false);
    expect(viewOf(run, 1765130475000)).toMatchObject({ kind: 'rest', nextStepIndex: 1 });
    const ended = { ...run, status: 'review', endedAt: 1765130480000 };
    const rows = reviewRows(ended, 12, { exerciseOf: () => ({ trackingType: 'duration' }) });
    expect(rows.map((r) => [r.index, r.ticked])).toEqual([[0, true], [1, false]]);
  });

  it('a run with a swap in it, and one person who chose an alternative', () => {
    localStorage.setItem('worktrac-timedplay-3:7', SHIPPED.timedRunSwapped);
    const run = loadTimedRun(3, 7);
    const row = (personId) => reviewRows(run, personId, { exerciseOf: () => ({ trackingType: 'strength' }) })[0];
    expect(row(11)).toMatchObject({ exerciseId: 23, insteadOf: 'Push-up', reps: 10 });
    expect(row(12)).toMatchObject({ exerciseId: 23, reps: 15 });
  });
});
