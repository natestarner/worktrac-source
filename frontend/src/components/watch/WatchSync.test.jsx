import { act, render } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import WatchSync from './WatchSync';
import { useRestNotifications } from '../../hooks/useRestNotifications';

const queue = vi.hoisted(() => ({ restored: Promise.resolve() }));
const native = vi.hoisted(() => ({
  onChange: null, forgetWatchSets: vi.fn(), scheduleRestNotifications: vi.fn(), openOnWatch: vi.fn(), publishToWatch: vi.fn(),
  listenForWatch: vi.fn((fn) => { native.onChange = fn; return () => {}; }),
}));
const app = vi.hoisted(() => ({ activePersonId: 7, routinePlacesByPerson: {}, restTimersByPerson: {}, watchRunsByPerson: {}, applyWatchRoutine: vi.fn(), applyWatchRoutineSets: vi.fn(), forgetRoutineSet: vi.fn(), endRoutineFor: vi.fn(), setRestTimer: vi.fn() }));
const ui = vi.hoisted(() => ({ restTimers: {}, startRestTimer: vi.fn(), clearRestTimer: vi.fn() }));
const timed = vi.hoisted(() => ({ run: null, takeFromWatch: vi.fn(), clear: vi.fn() }));
const live = vi.hoisted(() => ({ session: null, history: [], updatedAt: 0 }));
const work = vi.hoisted(() => ({ listSessionSets: vi.fn(), takeWatchSets: vi.fn(() => []), endWorkoutNow: vi.fn(), dispatchDurableWrite: vi.fn(), useRoutines: vi.fn(() => ({ routines: [] })) }));
vi.mock('../../lib/native', async (real) => ({ ...(await real()), ...native }));
vi.mock('../../lib/watchSets', async (original) => ({ ...(await original()), takeWatchSets: work.takeWatchSets }));
vi.mock('../../lib/outboxPersistence', async (real) => ({ ...(await real()), outboxRestored: () => queue.restored }));
vi.mock('../../api/sets', async (real) => ({ ...(await real()), listSessionSets: work.listSessionSets }));
vi.mock('../../lib/endWorkout', () => ({ endWorkoutNow: work.endWorkoutNow }));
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
  expect(work.endWorkoutNow).not.toHaveBeenCalled();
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
  expect(work.endWorkoutNow).toHaveBeenCalledWith(7, expect.objectContaining({ endedAt: '2026-12-24T12:00:00.000Z' }), client);
  // What ended is forgotten at once. The one still going only after this page's plan has said where it is: native
  // tells the Watch what it holds at each forget, and without it the Watch takes the plan before as news (watchSim).
  expect(native.forgetWatchSets.mock.calls).toEqual([[['e', 'f']]]);
  act(() => vi.advanceTimersByTime(500));
  expect(native.publishToWatch).toHaveBeenCalled();
  expect(native.forgetWatchSets).toHaveBeenCalledTimes(1);
  act(() => vi.advanceTimersByTime(1500));
  expect(native.forgetWatchSets.mock.calls).toEqual([[['e', 'f']], [['m']]]);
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
  expect(native.openOnWatch).not.toHaveBeenCalled();
  app.routinePlacesByPerson = { 7: { run: { key: 'b' }, index: 0, loggedSteps: [] } };
  view.rerender(ui_());
  expect(native.openOnWatch).toHaveBeenCalledTimes(1);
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
