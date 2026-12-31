import { act, render } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import WatchSync from './WatchSync';
import { queryKeys } from '../../api/queryKeys';
import { useRestNotifications } from '../../hooks/useRestNotifications';
import { PROGRAM_ENTRY_MUTATION_KEY } from '../../lib/queryClient';

const queue = vi.hoisted(() => ({ restored: Promise.resolve() }));
const native = vi.hoisted(() => ({
  onChange: null, forgetWatchSets: vi.fn(), scheduleRestNotifications: vi.fn(), openOnWatch: vi.fn(), publishToWatch: vi.fn(),
  listenForWatch: vi.fn((fn) => { native.onChange = fn; return () => {}; }),
}));
const app = vi.hoisted(() => ({ activePersonId: 7, routinePlacesByPerson: {}, restTimersByPerson: {}, watchRunsByPerson: {}, applyWatchRoutine: vi.fn(), applyWatchRoutineSets: vi.fn(), forgetRoutineSet: vi.fn(), endRoutineFor: vi.fn(), setRestTimer: vi.fn() }));
const ui = vi.hoisted(() => ({ restTimers: {}, startRestTimer: vi.fn(), clearRestTimer: vi.fn() }));
const timed = vi.hoisted(() => ({ run: null, takeFromWatch: vi.fn(), clear: vi.fn() }));
const live = vi.hoisted(() => ({ session: null, history: [], updatedAt: 0 }));
const work = vi.hoisted(() => ({ listSessionSets: vi.fn(), takeWatchSets: vi.fn(() => []), endWorkoutNow: vi.fn(), dispatchDurableWrite: vi.fn(), useRoutines: vi.fn(() => ({ routines: [], everyRoutine: [] })) }));
vi.mock('../../lib/native', async (real) => ({ ...(await real()), ...native }));
vi.mock('../../lib/watchSets', async (original) => ({ ...(await original()), takeWatchSets: work.takeWatchSets }));
vi.mock('../../lib/outboxPersistence', async (real) => ({ ...(await real()), outboxRestored: () => queue.restored }));
vi.mock('../../api/sets', async (real) => ({ ...(await real()), listSessionSets: work.listSessionSets }));
vi.mock('../../lib/endWorkout', () => ({ endWorkoutNow: work.endWorkoutNow }));
// The finish itself has its own tests (WatchFinish.test.jsx): here, what it is handed and that it is on the page.
const finishes = vi.hoisted(() => ({ shown: [], done: null }));
vi.mock('./WatchFinish', () => ({
  default: ({ finish, onDone }) => {
    finishes.shown.push(finish);
    finishes.done = onDone;
    return <i data-finish={finish.key} />;
  },
}));
vi.mock('../../lib/queryClient', async (real) => ({ ...(await real()), dispatchDurableWrite: work.dispatchDurableWrite }));
vi.mock('../../context/AppStateContext', () => ({ useAppState: () => app }));
vi.mock('../../context/TimedPlayContext', () => ({ useTimedPlay: () => timed }));
vi.mock('../../hooks/usePersonExercises', () => ({ usePersonExercises: () => ({ exercises: [] }) }));
vi.mock('../../context/UIContext', () => ({ useUI: () => ui }));
vi.mock('../../context/AuthContext', () => ({
  useAuth: () => ({ account: { id: 1, defaultUnit: 'kg' }, user: { id: 2 }, people: [{ id: 7, name: 'Sam' }, { id: 8, name: 'Max' }] }),
}));
vi.mock('../../hooks/useAccountAccess', () => ({ useAccountAccess: () => ({ canWritePerson: (id) => id === 7 }) }));
vi.mock('../../hooks/useRoutines', () => ({ useRoutines: work.useRoutines }));
vi.mock('../../hooks/useExercises', () => ({ useExercises: () => ({ exercises: [] }) }));
vi.mock('../../hooks/useHistory', () => ({ useHistory: () => ({ history: live.history, updatedAt: live.updatedAt }) }));
vi.mock('../../hooks/useLiveSession', () => ({ useLiveSession: () => ({ session: live.session }) }));

const client = new QueryClient();
const ui_ = () => <QueryClientProvider client={client}><WatchSync /></QueryClientProvider>;
const held = (over) => act(async () => native.onChange({ installed: true, login: '1:2', sets: [], routines: [], finished: [], ...over }));

beforeEach(() => {
  vi.useFakeTimers();
  vi.clearAllMocks();
  finishes.shown = [];
  app.routinePlacesByPerson = {};
  app.watchRunsByPerson = {};
  queue.restored = Promise.resolve();
  timed.run = null;
  Object.assign(live, { session: null, history: [], updatedAt: 0 });
});
afterEach(() => vi.useRealTimers());

it('reads and sends nothing without Huddle on a Watch', async () => {
  render(ui_());
  await held({ installed: false });
  act(() => vi.advanceTimersByTime(5000));
  expect(work.useRoutines).not.toHaveBeenCalled();
  expect(native.publishToWatch).not.toHaveBeenCalled();
});

it('sends the plan for the people this login can log for', async () => {
  render(ui_());
  await held();
  act(() => vi.advanceTimersByTime(500));
  const sent = native.publishToWatch.mock.lastCall[0];
  expect(sent).toMatchObject({ login: '1:2', maySend: true, plan: { unit: 'kg', activePersonId: 7 } });
  expect(sent.plan.people.map((p) => p.id)).toEqual([7]);
});

it('takes the sets, has native forget them once they are on disk, and carries on the rest', async () => {
  const now = Date.now();
  work.takeWatchSets.mockReturnValueOnce(['k']);
  render(ui_());
  await held({ sets: [{ key: 'k', personId: 7, loggedAt: now - 20000 }] });
  expect(native.forgetWatchSets).not.toHaveBeenCalled();
  act(() => vi.advanceTimersByTime(2000));
  expect(native.forgetWatchSets).toHaveBeenCalledWith(['k']);
  expect(ui.startRestTimer).toHaveBeenCalledWith(7, 90, now - 20000);
});

it('ends the rest of a set taken back there, and no other', async () => {
  const at = Date.now() - 20_000;
  app.restTimersByPerson = { 7: { startedAt: at, targetSeconds: 90 } };
  render(ui_());
  await held({ sets: [{ key: 'k', personId: 7, loggedAt: at - 60_000, undone: true }] });
  expect(ui.clearRestTimer).not.toHaveBeenCalled();
  await held({ sets: [{ key: 'k', personId: 7, loggedAt: at, undone: true }] });
  expect(ui.clearRestTimer).toHaveBeenCalledWith(7);
  expect(app.setRestTimer).toHaveBeenCalledWith({ personId: 7 });
  app.restTimersByPerson = {};
});

// watchSim, 2026-12-29: the Watch went back to the rest of the set before, and the iPhone showed none, or went on
// counting from the set that was taken back.
it('goes back to the rest of the set before, in the same routine, when the last one is taken back there', async () => {
  const now = Date.now();
  const run = { key: 'r' };
  const first = { key: 'a', personId: 7, loggedAt: now - 30_000, routineRun: run };
  const second = { key: 'b', personId: 7, loggedAt: now - 10_000, routineRun: run };
  const { rerender } = render(ui_());
  await held({ sets: [first] });
  app.restTimersByPerson = { 7: { startedAt: second.loggedAt, targetSeconds: 90 } };
  rerender(ui_());
  ui.startRestTimer.mockClear();
  // Native has forgotten the first by now: only this page still knows when it was.
  await held({ sets: [{ ...second, undone: true }] });
  expect(ui.clearRestTimer).toHaveBeenCalledWith(7);
  expect(ui.startRestTimer).toHaveBeenCalledWith(7, 90, first.loggedAt);
  expect(app.setRestTimer).toHaveBeenLastCalledWith({ personId: 7, startedAt: first.loggedAt, targetSeconds: 90 });
  app.restTimersByPerson = {};
});

it('ends the rest when the set before was in another routine, went straight on in a superset, or was taken back too', async () => {
  const now = Date.now();
  const second = { key: 'b', personId: 7, loggedAt: now - 10_000, routineRun: { key: 'r' }, undone: true };
  app.restTimersByPerson = { 7: { startedAt: second.loggedAt, targetSeconds: 90 } };
  render(ui_());
  for (const before of [
    { key: 'a', personId: 7, loggedAt: now - 30_000, routineRun: { key: 'other' } },
    { key: 'a', personId: 7, loggedAt: now - 30_000, routineRun: { key: 'r' }, noRest: true },
    { key: 'a', personId: 7, loggedAt: now - 30_000, routineRun: { key: 'r' }, undone: true },
    { key: 'a', personId: 8, loggedAt: now - 30_000, routineRun: { key: 'r' } },
  ]) {
    ui.startRestTimer.mockClear();
    app.setRestTimer.mockClear();
    await held({ sets: [before, second] });
    expect(ui.startRestTimer).not.toHaveBeenCalledWith(7, expect.anything(), expect.anything());
    expect(app.setRestTimer).toHaveBeenCalledWith({ personId: 7 });
    await held({ sets: [{ ...before, undone: true }] }); // forgotten again for the next one
  }
  app.restTimersByPerson = {};
});

it('starts no rest for a set that goes on to the next of a superset', async () => {
  const now = Date.now();
  render(ui_());
  await held({ sets: [{ key: 'j', personId: 7, loggedAt: now - 60_000 }, { key: 'k', personId: 7, loggedAt: now - 20_000, noRest: true }] });
  expect(ui.startRestTimer).not.toHaveBeenCalled();
  expect(ui.clearRestTimer).toHaveBeenCalledWith(7);
  expect(app.setRestTimer).toHaveBeenCalledWith({ personId: 7 });
});

it('takes nothing until this page has its own queue back, and nothing at all once signed out', async () => {
  let back;
  queue.restored = new Promise((resolve) => { back = resolve; });
  const sets = [{ key: 'k', personId: 7, loggedAt: Date.now() }];
  const view = render(ui_());
  await held({ sets });
  expect(work.takeWatchSets).not.toHaveBeenCalled();
  await act(async () => back());
  expect(work.takeWatchSets).toHaveBeenCalledTimes(1);

  queue.restored = new Promise((resolve) => { back = resolve; });
  await held({ sets });
  view.unmount();
  await act(async () => back());
  expect(work.takeWatchSets).toHaveBeenCalledTimes(1);
});

// Nate, 2026-12-26: the Watch lay beside the iPhone with a workout running, and nothing said rest was up.
it('leaves “Rest’s up” on this phone although a workout runs on the Watch', async () => {
  const Shell = () => (useRestNotifications(), (<WatchSync />));
  ui.restTimers = { 7: { startedAt: Date.now(), targetSeconds: 90 } };
  render(<QueryClientProvider client={client}><Shell /></QueryClientProvider>);
  await held({ running: true }); // as native said it then
  const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
  act(() => document.dispatchEvent(new Event('visibilitychange')));
  expect(native.scheduleRestNotifications).toHaveBeenCalledWith([expect.objectContaining({ personId: '7' })]);
  visibility.mockRestore();
  ui.restTimers = {};
});

it('doesn’t end a workout for one that finished before it', async () => {
  render(ui_());
  const now = Date.now();
  await held({ sets: [{ key: 'k', personId: 7, loggedAt: now }], finished: [{ key: 'f', personId: 7, endedAt: now - 1000 }] });
  expect(finishes.shown).toEqual([]);
  expect(native.forgetWatchSets).toHaveBeenCalledWith(['f']); // and it is not offered again
});

it('leaves another sign-in’s sets alone', async () => {
  render(ui_());
  await held({ login: '1:3', sets: [{ key: 'k', personId: 7, loggedAt: Date.now() }] });
  expect(work.takeWatchSets).not.toHaveBeenCalled();
});

it('follows a routine, and ends one and its workout when the Watch did', async () => {
  render(ui_());
  const at = Date.parse('2026-12-24T12:00:00Z');
  const moved = { key: 'm', personId: 7, run: { key: 'a' }, index: 1, loggedSteps: [0], startedOnWatch: true };
  await held({ routines: [moved, { key: 'e', personId: 7, run: { key: 'b', routineName: 'Legs' }, ended: at }], finished: [{ key: 'f', personId: 7, endedAt: at }] });
  expect(app.applyWatchRoutine).toHaveBeenCalledWith(moved);
  expect(work.dispatchDurableWrite.mock.calls[0][2]).toEqual({ personId: 7, key: 'b', routineName: 'Legs', endedAt: '2026-12-24T12:00:00.000Z' });
  expect(app.endRoutineFor).toHaveBeenCalledWith(7, 'b');
  // The workout is ended by WatchFinish, which shows the card an End on the iPhone shows. Native keeps the finish
  // until that has happened, so closing Huddle in between loses nothing.
  expect(work.endWorkoutNow).not.toHaveBeenCalled();
  expect(finishes.shown.at(-1)).toEqual({ key: 'f', personId: 7, endedAt: at, run: null });
  // The routine that ended is forgotten at once. The one still going only after this page's plan has said where it
  // is: native tells the Watch what it holds at each forget, and without it the Watch takes the plan before as news
  // (watchSim).
  expect(native.forgetWatchSets.mock.calls).toEqual([[['e']]]);
  act(() => vi.advanceTimersByTime(500));
  expect(native.publishToWatch).toHaveBeenCalled();
  expect(native.forgetWatchSets).toHaveBeenCalledTimes(1);
  act(() => vi.advanceTimersByTime(1500));
  expect(native.forgetWatchSets.mock.calls).toEqual([[['e']], [['m']]]);
});

it('hands a finish over once however often native offers it, with the routine that ended in it', async () => {
  const view = render(ui_());
  const at = Date.parse('2026-12-24T12:30:00Z');
  const run = { key: 'b', routineName: 'Circuit', startedAt: '2026-12-24T12:00:00.000Z' };
  const ended = {
    sets: [{ key: 's', personId: 7, loggedAt: at - 60_000, routineRun: { key: 'b' } }],
    routines: [{ key: 'e', personId: 7, run, ended: at, timed: { status: 'done' }, startedOnWatch: true }],
    finished: [{ key: 'f', personId: 7, endedAt: at }],
  };
  await held(ended);
  await held(ended); // offered again before it was ended here
  expect([...document.querySelectorAll('[data-finish]')].map((el) => el.dataset.finish)).toEqual(['f']);
  // A timed routine started on the Watch began the workout too: the card counts its minutes from there.
  expect(finishes.shown.at(-1).run).toEqual({ ...run, startedBy: '2026-12-24T12:00:00.000Z' });
  // Ended: it leaves the page, and is not kept for another sign-in.
  act(() => finishes.done('f'));
  expect(document.querySelectorAll('[data-finish]')).toHaveLength(0);
  view.unmount();
});

it('never restarts a newer rest from a set the Watch sent late', async () => {
  const now = Date.now();
  app.restTimersByPerson = { 7: { startedAt: now - 5000, targetSeconds: 90 } };
  const { rerender } = render(ui_());
  await held({ sets: [{ key: 'k', personId: 7, loggedAt: now - 20000 }] });
  expect(ui.startRestTimer).not.toHaveBeenCalled();
  app.restTimersByPerson = { 7: { startedAt: now - 30000, targetSeconds: 90 } };
  rerender(ui_());
  await held({ sets: [{ key: 'k', personId: 7, loggedAt: now - 20000 }] });
  expect(ui.startRestTimer).toHaveBeenCalledWith(7, 90, now - 20000);
  app.restTimersByPerson = {};
});

it('takes a step back when its set is taken back or deleted on the Watch', async () => {
  client.setQueryData(['routines', 7], [{ exercises: [{ id: 11 }, { id: 12 }] }]);
  app.routinePlacesByPerson = { 7: { run: { key: 'a' }, index: 0, loggedSteps: [0, 1], sets: [{ id: 'optimistic-k', stepId: 11 }, { id: 71, stepId: 12 }] } };
  render(ui_());
  await held({ sets: [{ key: 'k', personId: 7, loggedAt: Date.now(), undone: true }], edits: [{ key: 'edit:71', setId: 71, personId: 7, deleted: true, done: true, at: 1 }] });
  expect(app.forgetRoutineSet.mock.calls).toEqual([['optimistic-k', 0, 7], [71, 1, 7]]);
});

it('leaves somebody else’s workout off the Watch of the one it saves to Apple Health for', async () => {
  localStorage.setItem('worktrac-health:1:2', JSON.stringify({ personId: 8 }));
  const view = render(ui_());
  await held();
  act(() => vi.advanceTimersByTime(500));
  expect(native.publishToWatch.mock.lastCall[0].plan.wearer).toBeNull(); // not one this login can log for
  localStorage.setItem('worktrac-health:1:2', JSON.stringify({ personId: 7 }));
  app.routinePlacesByPerson = { 7: { run: { key: 'z' }, index: 0, loggedSteps: [] } };
  view.rerender(ui_());
  act(() => vi.advanceTimersByTime(500));
  expect(native.publishToWatch.mock.lastCall[0].plan.wearer).toBe(7);
  expect(native.openOnWatch).toHaveBeenCalledTimes(1);
  localStorage.clear();
});

it('opens Huddle on the Watch when a routine starts here, not when one was already running', async () => {
  app.routinePlacesByPerson = { 7: { run: { key: 'a' }, index: 0, loggedSteps: [] } };
  const view = render(ui_());
  await held();
  act(() => vi.advanceTimersByTime(500));
  expect(native.openOnWatch).not.toHaveBeenCalled();
  app.routinePlacesByPerson = { 7: { run: { key: 'b' }, index: 0, loggedSteps: [] } };
  view.rerender(ui_());
  act(() => vi.advanceTimersByTime(500)); // one the Watch can't run is in no plan: it opens with the next one
  expect(native.openOnWatch).toHaveBeenCalledTimes(1);
  act(() => vi.advanceTimersByTime(5000));
  expect(native.openOnWatch).toHaveBeenCalledTimes(1);
});

// Nate, 2026-12-29: a routine started on the iPhone "launched it on the watch for a moment, then it went away, and
// then it came back up after a few seconds". The Watch was opened at the tap and the plan went 0.4 s later, so it
// came up on its list of routines.
it('sends the plan that holds a routine just started here before it opens the Watch, and without waiting', async () => {
  const routine = { id: 3, name: 'Push day', exercises: [{ id: 31, exerciseId: 1, sets: 3 }] };
  work.useRoutines.mockReturnValue({ routines: [routine], everyRoutine: [routine] });
  const view = render(ui_());
  await held();
  act(() => vi.advanceTimersByTime(500));
  native.publishToWatch.mockClear();

  app.routinePlacesByPerson = { 7: { run: { key: 'b', routineId: 3 }, index: 0, loggedSteps: [] } };
  view.rerender(ui_());
  expect(native.openOnWatch).toHaveBeenCalledTimes(1);
  const [plan] = native.publishToWatch.mock.calls.at(-1);
  expect(plan.plan.people[0].active.run.key).toBe('b');
  expect(native.publishToWatch.mock.invocationCallOrder.at(-1)).toBeLessThan(native.openOnWatch.mock.invocationCallOrder[0]);
  // And it is said once, not again a moment later.
  const said = native.publishToWatch.mock.calls.length;
  act(() => vi.advanceTimersByTime(5000));
  expect(native.publishToWatch).toHaveBeenCalledTimes(said);
  expect(native.openOnWatch).toHaveBeenCalledTimes(1);
  work.useRoutines.mockReturnValue({ routines: [], everyRoutine: [] });
});

it('opens Huddle on the Watch for a workout with no routine, once it starts', async () => {
  const view = render(ui_());
  await held();
  expect(native.openOnWatch).not.toHaveBeenCalled();
  live.session = { id: 5, startedAt: '2026-12-24T12:00:00Z' };
  live.history = [{ id: 5, startedAt: '2026-12-24T12:00:00Z', entries: [{ exerciseId: 1, sets: [{ weight: 1, reps: 1, createdAt: '2026-12-24T12:00:00Z' }] }] }];
  view.rerender(ui_());
  expect(native.openOnWatch).toHaveBeenCalledTimes(1);
});

// The Watch was opened again at the first set of a routine (its workout "started"), and for a routine that was
// started on the Watch itself. Each is one more call to watchOS in the middle of a workout that is on its screen.
it('opens the Watch once for a routine: not again at its first set, and never for one started there', async () => {
  const view = render(ui_());
  await held();
  act(() => vi.advanceTimersByTime(500));
  app.routinePlacesByPerson = { 7: { run: { key: 'b' }, index: 0, loggedSteps: [] } };
  view.rerender(ui_());
  act(() => vi.advanceTimersByTime(500));
  expect(native.openOnWatch).toHaveBeenCalledTimes(1);
  // Its first set begins the workout.
  live.session = { id: 5, startedAt: '2026-12-24T12:00:00Z' };
  live.history = [{ id: 5, startedAt: '2026-12-24T12:00:00Z', entries: [{ exerciseId: 1, sets: [{ weight: 1, reps: 1, createdAt: '2026-12-24T12:00:00Z' }] }] }];
  view.rerender(ui_());
  act(() => vi.advanceTimersByTime(5000));
  expect(native.openOnWatch).toHaveBeenCalledTimes(1);
  // The next routine in the same workout still opens it.
  app.routinePlacesByPerson = { 7: { run: { key: 'c' }, index: 0, loggedSteps: [] } };
  view.rerender(ui_());
  act(() => vi.advanceTimersByTime(500));
  expect(native.openOnWatch).toHaveBeenCalledTimes(2);
  // One started on the Watch is on its screen already.
  app.routinePlacesByPerson = { 7: { run: { key: 'w' }, index: 0, loggedSteps: [] } };
  app.watchRunsByPerson = { 7: ['w'] };
  view.rerender(ui_());
  act(() => vi.advanceTimersByTime(5000));
  expect(native.openOnWatch).toHaveBeenCalledTimes(2);
  app.watchRunsByPerson = {};
  live.session = null;
  live.history = [];
});

it('hands a timed routine to the player, and clears it once the Watch saved it', async () => {
  app.watchRunsByPerson = { 7: ['old'] };
  render(ui_());
  const run = { key: 'a', routineId: 3 };
  await held({ routines: [
    { key: 'm', personId: 7, run, timed: { seg: 2 }, startedOnWatch: true },
    { key: 'n', personId: 7, run: { key: 'old' }, timed: { seg: 1 }, startedOnWatch: true },
  ] });
  expect(timed.takeFromWatch.mock.calls.map(([x]) => [x.run.key, x.state.seg, x.isNew])).toEqual([['a', 2, true], ['old', 1, false]]);
  await held({ routines: [{ key: 'm', personId: 7, run, ended: Date.now(), startedOnWatch: true }] });
  expect(timed.clear).not.toHaveBeenCalled(); // another run is on this phone, or none
  timed.run = { people: [{ personId: 7, runKey: 'a', to: null }] };
  render(ui_());
  await held({ routines: [{ key: 'm', personId: 7, run, ended: Date.now(), startedOnWatch: true }] });
  expect(timed.clear).toHaveBeenCalledWith({ ended: true });
});

describe('a program', () => {
  const workouts = [{ id: 11, week: 1, routineId: 4, name: 'Push' }, { id: 12, week: 1, routineId: 5, name: 'Legs' }];
  const program = { id: 3, name: 'Strong Start', timesAround: 1, workouts, mine: { startedAt: '2026-12-20T10:00:00Z', entries: [] } };
  const routine = (id, programId = null) => ({ id, name: `R${id}`, programId, exercises: [{ id: id * 10, exerciseId: 1 }] });
  const slot = { programId: 3, lap: 1, week: 1, weekNumber: 1, workoutId: 11 };
  const counted = () => work.dispatchDurableWrite.mock.calls.filter(([, key]) => key[0] === PROGRAM_ENTRY_MUTATION_KEY[0]).map(([, , vars]) => vars);
  beforeEach(() => client.setQueryData(queryKeys.programs(7), [program]));
  afterEach(() => client.clear());

  it('has its next workout first on the Watch, on the list or not, and once', async () => {
    const sent = async (everyRoutine) => {
      work.useRoutines.mockReturnValue({ routines: everyRoutine.filter((r) => r.programId == null), everyRoutine });
      const view = render(ui_());
      await held();
      act(() => vi.advanceTimersByTime(500));
      view.unmount();
      return native.publishToWatch.mock.lastCall[0].plan.people[0].routines.map((r) => (r.nextIn ? [r.id, r.nextIn] : r.id));
    };
    expect(await sent([routine(6), routine(4, 3), routine(5, 3)])).toEqual([[4, 'Strong Start'], 6]);
    expect(await sent([routine(6), routine(4), routine(5)])).toEqual([[4, 'Strong Start'], 6, 5]);
    // The one on their list that it was made from would be the same workout twice.
    expect(await sent([routine(6), { ...routine(4, 3), listedRoutineId: 6 }, routine(5)])).toEqual([[4, 'Strong Start'], 5]);
    work.useRoutines.mockReturnValue({ routines: [], everyRoutine: [] });
  });

  // Started there, it counts as that workout, so it starts from that week's numbers.
  it('has its next workout’s own numbers on the Watch, and the routine’s usual ones on every other', async () => {
    const usual = { targetWeight: 135, targetUnit: 'kg', targetReps: 8, ownTarget: true };
    const everyRoutine = [4, 5].map((id) => ({ ...routine(id), exercises: [{ id: id * 10, exerciseId: 1, ...usual }] }));
    const week = (id) => ({ stepId: id * 10, targetWeight: 95, targetUnit: 'kg', targetReps: 6 });
    client.setQueryData(queryKeys.programs(7), [{ ...program, workouts: workouts.map((w) => ({ ...w, targets: [week(w.routineId)] })) }]);
    work.useRoutines.mockReturnValue({ routines: everyRoutine, everyRoutine });
    render(ui_());
    await held();
    act(() => vi.advanceTimersByTime(500));
    const sent = native.publishToWatch.mock.lastCall[0].plan.people[0].routines;
    expect(sent.map((r) => [r.programWorkoutId, r.programWeek])).toEqual([[11, 1], [undefined, undefined]]); // for a run started there
    expect(sent.map((r) => [r.id, r.steps[0].aims[0].weight])).toEqual([[4, 95], [5, 135]]);
    work.useRoutines.mockReturnValue({ routines: [], everyRoutine: [] });
  });

  it('counts its next workout when that was started on the Watch, and no other routine', async () => {
    render(ui_());
    const run = { key: 'a', routineId: 4, routineName: 'Push' };
    await held({ routines: [{ key: 'm', personId: 7, run, timed: { seg: 2 }, startedOnWatch: true }] });
    expect(app.applyWatchRoutine.mock.lastCall[0].run).toEqual({ ...run, program: slot });
    expect(timed.takeFromWatch.mock.lastCall[0].run.program).toEqual(slot);

  });

  // The main case: done wholly on the Watch with the iPhone locked, so the page hears of it once, already ended.
  const at = Date.parse('2026-12-24T12:00:00Z');
  const ended = (key, routineId, over) => ({ key: `item-${key}`, personId: 7, run: { key, routineId, startedAt: new Date(at).toISOString() }, ended: at + 1000, startedOnWatch: true, ...over });
  const set = (key, over) => ({ key: `set-${key}`, personId: 7, loggedAt: at + 500, routineRun: { key }, ...over });
  const waitInTheQueue = () => work.dispatchDurableWrite.mockImplementation((c, mutationKey, variables) => {
    c.getMutationCache().build(c, { mutationKey }, { status: 'pending', isPaused: true, variables });
  });
  afterEach(() => work.dispatchDurableWrite.mockReset());

  it('counts one started and ended there, timed or not, with a set in it', async () => {
    render(ui_());
    await held({ sets: [set('a')], routines: [ended('a', 4)] });
    await held({ sets: [set('b')], routines: [ended('b', 4, { timed: { seg: 3 } })] });
    const { weekNumber: _shown, ...entry } = slot;
    expect(counted()).toEqual([expect.objectContaining({ ...entry, key: 'a', kind: 'DONE' }), expect.objectContaining({ ...entry, key: 'b' })]);
  });

  it('counts none with nothing done in it, that wasn’t next, or that this page had and ended', async () => {
    app.watchRunsByPerson = { 7: ['c'] };
    render(ui_());
    await held({ sets: [set('a', { undone: true })], routines: [ended('a', 4)] });
    await held({ sets: [set('b')], routines: [ended('b', 5)] });
    await held({ sets: [set('c')], routines: [ended('c', 4)] });
    expect(counted()).toEqual([]);
  });

  it('counts two done one after the other, whichever order they come in, and a second offer as the same one', async () => {
    waitInTheQueue();
    render(ui_());
    const second = ended('b', 5);
    second.run.startedAt = new Date(at + 60_000).toISOString();
    await held({ sets: [set('b'), set('a')], routines: [second, ended('a', 4)] });
    expect(counted().map((e) => [e.key, e.workoutId])).toEqual([['a', 11], ['b', 12]]);
    await held({ sets: [set('a')], routines: [ended('a', 4)] });
    expect(new Set(counted().map((e) => e.key)).size).toBe(2); // the key is what counts once
  });

  it('keeps a program’s own routine on the Watch while it runs, although another is next by now', async () => {
    const everyRoutine = [routine(6), routine(4, 3), routine(5, 3)];
    work.useRoutines.mockReturnValue({ routines: [everyRoutine[0]], everyRoutine });
    client.setQueryData(queryKeys.programs(7), [{ ...program, mine: { ...program.mine, entries: [{ key: 'x', kind: 'SKIPPED', lap: 1, workoutId: 11, happenedAt: '2026-12-24T11:00:00Z' }] } }]);
    app.routinePlacesByPerson = { 7: { run: { key: 'a', routineId: 4 }, index: 0, loggedSteps: [] } };
    render(ui_());
    await held();
    act(() => vi.advanceTimersByTime(500));
    expect(native.publishToWatch.mock.lastCall[0].plan.people[0].routines.map((r) => r.id)).toEqual([5, 6, 4]);
    work.useRoutines.mockReturnValue({ routines: [], everyRoutine: [] });
  });
});

it('sends each saved set with its id and time, so the Watch knows the ones it logged', async () => {
  vi.useRealTimers();
  const at = '2026-12-24T12:00:00Z';
  work.listSessionSets.mockResolvedValue([{ id: 70, weight: 95, reps: 5, unit: 'kg', createdAt: at }]);
  Object.assign(live, { session: { id: 90, startedAt: at }, history: [{ id: 90, startedAt: at, entries: [{ exerciseId: 1, sets: [{ weight: 95, reps: 5, unit: 'kg' }] }] }] });
  render(ui_());
  await held();
  await vi.waitFor(() => expect(native.publishToWatch.mock.lastCall?.[0].plan.people[0].numbers[1].today).toEqual([{ weight: 95, reps: 5, seconds: null, at: Date.parse(at), id: 70 }]));
  expect(work.listSessionSets).toHaveBeenCalledWith(90, 1);
});

it('reads the sets again when History has one from another device, so that one can be corrected too', async () => {
  vi.useRealTimers();
  const row = (id, minute) => ({ id, weight: 95, reps: 5, unit: 'kg', createdAt: `2026-12-24T12:0${minute}:00Z` });
  const history = (count) => [{ id: 91, startedAt: '2026-12-24T12:00:00Z', entries: [{ exerciseId: 1, sets: Array(count).fill({ weight: 95, reps: 5, unit: 'kg' }) }] }];
  const ids = () => native.publishToWatch.mock.lastCall?.[0].plan.people[0].numbers[1]?.today.map((s) => s.id);
  work.listSessionSets.mockResolvedValue([row(70, 0)]);
  Object.assign(live, { session: { id: 91, startedAt: '2026-12-24T12:00:00Z' }, history: history(1) });
  const view = render(ui_());
  await held();
  await vi.waitFor(() => expect(ids()).toEqual([70]));
  work.listSessionSets.mockResolvedValue([row(70, 0), row(71, 1)]);
  Object.assign(live, { history: history(2), updatedAt: Date.now() + 1 });
  view.rerender(ui_());
  await vi.waitFor(() => expect(ids()).toEqual([70, 71]));
});
