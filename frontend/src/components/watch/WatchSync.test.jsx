import { act, render } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { watchRunsWorkout } from '../../lib/watchRunning';
import WatchSync from './WatchSync';

const native = vi.hoisted(() => ({
  onChange: null, forgetWatchSets: vi.fn(), openOnWatch: vi.fn(), publishToWatch: vi.fn(),
  listenForWatch: vi.fn((fn) => { native.onChange = fn; return () => {}; }),
}));
const app = vi.hoisted(() => ({ activePersonId: 7, routinePlacesByPerson: {}, restTimersByPerson: {}, applyWatchRoutine: vi.fn(), endRoutineFor: vi.fn(), setRestTimer: vi.fn() }));
const ui = vi.hoisted(() => ({ startRestTimer: vi.fn(), clearRestTimer: vi.fn() }));
const work = vi.hoisted(() => ({ takeWatchSets: vi.fn(() => []), endWorkoutNow: vi.fn(), dispatchDurableWrite: vi.fn(), useRoutines: vi.fn(() => ({ routines: [] })) }));
vi.mock('../../lib/native', async (real) => ({ ...(await real()), ...native }));
vi.mock('../../lib/watchSets', () => ({ takeWatchSets: work.takeWatchSets }));
vi.mock('../../lib/endWorkout', () => ({ endWorkoutNow: work.endWorkoutNow }));
vi.mock('../../lib/queryClient', async (real) => ({ ...(await real()), dispatchDurableWrite: work.dispatchDurableWrite }));
vi.mock('../../context/AppStateContext', () => ({ useAppState: () => app }));
vi.mock('../../context/UIContext', () => ({ useUI: () => ui }));
vi.mock('../../context/AuthContext', () => ({
  useAuth: () => ({ account: { id: 1, defaultUnit: 'kg' }, user: { id: 2 }, people: [{ id: 7, name: 'Sam' }, { id: 8, name: 'Max' }] }),
}));
vi.mock('../../hooks/useAccountAccess', () => ({ useAccountAccess: () => ({ canWritePerson: (id) => id === 7 }) }));
vi.mock('../../hooks/useRoutines', () => ({ useRoutines: work.useRoutines }));
vi.mock('../../hooks/useExercises', () => ({ useExercises: () => ({ exercises: [] }) }));
vi.mock('../../hooks/useHistory', () => ({ useHistory: () => ({ history: [], updatedAt: 0 }) }));
vi.mock('../../hooks/useLiveSession', () => ({ useLiveSession: () => ({ session: null }) }));

const client = new QueryClient();
const ui_ = () => <QueryClientProvider client={client}><WatchSync /></QueryClientProvider>;
const held = (over) => act(() => native.onChange({ installed: true, login: '1:2', sets: [], routines: [], finished: [], ...over }));

beforeEach(() => {
  vi.useFakeTimers();
  vi.clearAllMocks();
  app.routinePlacesByPerson = {};
});
afterEach(() => vi.useRealTimers());

it('reads and sends nothing without Huddle on a Watch', () => {
  render(ui_());
  held({ installed: false });
  act(() => vi.advanceTimersByTime(5000));
  expect(work.useRoutines).not.toHaveBeenCalled();
  expect(native.publishToWatch).not.toHaveBeenCalled();
});

it('sends the plan for the people this login can log for', () => {
  render(ui_());
  held();
  act(() => vi.advanceTimersByTime(500));
  const sent = native.publishToWatch.mock.lastCall[0];
  expect(sent).toMatchObject({ login: '1:2', maySend: true, plan: { unit: 'kg', activePersonId: 7 } });
  expect(sent.plan.people.map((p) => p.id)).toEqual([7]);
});

it('takes the sets, has native forget them once they are on disk, and carries on the rest', () => {
  const now = Date.now();
  work.takeWatchSets.mockReturnValueOnce(['k']);
  render(ui_());
  held({ sets: [{ key: 'k', personId: 7, loggedAt: now - 20000 }] });
  expect(native.forgetWatchSets).not.toHaveBeenCalled();
  act(() => vi.advanceTimersByTime(2000));
  expect(native.forgetWatchSets).toHaveBeenCalledWith(['k']);
  expect(ui.startRestTimer).toHaveBeenCalledWith(7, 90, now - 20000);
});

it('leaves the wrist tap to the Watch while it runs the workout', () => {
  render(ui_());
  held({ running: true });
  expect(watchRunsWorkout()).toBe(true);
  held({ running: false });
  expect(watchRunsWorkout()).toBe(false);
});

it('doesn’t end a workout for one that finished before it', () => {
  render(ui_());
  const now = Date.now();
  held({ sets: [{ key: 'k', personId: 7, loggedAt: now }], finished: [{ key: 'f', personId: 7, endedAt: now - 1000 }] });
  expect(work.endWorkoutNow).not.toHaveBeenCalled();
});

it('leaves another sign-in’s sets alone', () => {
  render(ui_());
  held({ login: '1:3', sets: [{ key: 'k', personId: 7, loggedAt: Date.now() }] });
  expect(work.takeWatchSets).not.toHaveBeenCalled();
});

it('follows a routine, and ends one and its workout when the Watch did', () => {
  render(ui_());
  const at = Date.parse('2026-12-24T12:00:00Z');
  const moved = { key: 'm', personId: 7, run: { key: 'a' }, index: 1, loggedSteps: [0], startedOnWatch: true };
  held({ routines: [moved, { key: 'e', personId: 7, run: { key: 'b', routineName: 'Legs' }, ended: at }], finished: [{ key: 'f', personId: 7, endedAt: at }] });
  expect(app.applyWatchRoutine).toHaveBeenCalledWith(moved);
  expect(work.dispatchDurableWrite.mock.calls[0][2]).toEqual({ personId: 7, key: 'b', routineName: 'Legs', endedAt: '2026-12-24T12:00:00.000Z' });
  expect(app.endRoutineFor).toHaveBeenCalledWith(7, 'b');
  expect(work.endWorkoutNow).toHaveBeenCalledWith(7, expect.objectContaining({ endedAt: '2026-12-24T12:00:00.000Z' }), client);
  expect(native.forgetWatchSets).toHaveBeenCalledWith(['m', 'e', 'f']);
});

it('opens Huddle on the Watch when a routine starts here, not when one was already running', () => {
  app.routinePlacesByPerson = { 7: { run: { key: 'a' }, index: 0, loggedSteps: [] } };
  const view = render(ui_());
  held();
  expect(native.openOnWatch).not.toHaveBeenCalled();
  app.routinePlacesByPerson = { 7: { run: { key: 'b' }, index: 0, loggedSteps: [] } };
  view.rerender(ui_());
  expect(native.openOnWatch).toHaveBeenCalledTimes(1);
});
