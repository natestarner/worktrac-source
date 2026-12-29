import { beforeEach, expect, it, vi } from 'vitest';
import { renderHook } from '@testing-library/react';

const ctx = vi.hoisted(() => ({}));
vi.mock('../context/UIContext', () => ({ useUI: () => ({ restTimers: ctx.restTimers }) }));
vi.mock('../context/AuthContext', () => ({ useAuth: () => ({ people: ctx.people }) }));
vi.mock('../context/AppStateContext', () => ({
  useAppState: () => ({ lastLogPath: '/app/log/exercise/5', restTimersByPerson: ctx.saved }),
}));
vi.mock('../context/TimedPlayContext', () => ({
  useTimedPlay: () => ({ run: ctx.run, ready: ctx.ready, following: false }),
}));
vi.mock('../lib/native', () => ({ showLiveActivity: vi.fn(), endLiveActivity: vi.fn(), setLiveActivityCards: vi.fn() }));

import { endLiveActivity, setLiveActivityCards, showLiveActivity } from '../lib/native';
import { createRun } from '../utils/timedPlay';
import { useLiveActivity } from './useLiveActivity';

const rest = () => ({ startedAt: Date.now() - 1000, targetSeconds: 90, elapsed: 1, capped: false });
const STEPS = [{ exerciseId: 1, exerciseName: 'Plank', stepMode: 'countdown', durationSeconds: 45, targets: {} }];

beforeEach(() => {
  vi.clearAllMocks();
  Object.assign(ctx, { restTimers: {}, people: [{ id: 1, name: 'Nate' }, { id: 2, name: 'Max' }], saved: {}, run: null, ready: true });
});

it('puts the card up with a rest, sends nothing for the clock, and takes it down after', () => {
  const { rerender } = renderHook(() => useLiveActivity());
  expect(endLiveActivity).toHaveBeenCalledTimes(1); // one an earlier launch left behind
  const timer = rest();
  ctx.restTimers = { 1: timer };
  rerender();
  expect(showLiveActivity).toHaveBeenCalledWith(expect.objectContaining({ title: 'Rest · Nate', path: '/app/log/exercise/5' }), []);
  ctx.restTimers = { 1: { ...timer, elapsed: 2 } };
  rerender();
  expect(showLiveActivity).toHaveBeenCalledTimes(1);
  ctx.restTimers = {};
  rerender();
  expect(endLiveActivity).toHaveBeenCalledTimes(2);
});

it('shows the routine over anyone resting', () => {
  ctx.restTimers = { 2: rest() };
  ctx.run = createRun({ key: 'k', routineId: 1, routineName: 'R', steps: STEPS, people: [{ personId: 1 }], now: Date.now() });
  renderHook(() => useLiveActivity());
  expect(showLiveActivity).toHaveBeenCalledWith(expect.objectContaining({ kind: 'routine', title: 'Get ready' }), [
    { at: expect.any(Number), content: expect.objectContaining({ title: 'Plank · 0:45' }) },
    { at: expect.any(Number), content: expect.objectContaining({ kind: 'review' }) },
  ]);
});

it('leaves out someone whose rest timer is off', () => {
  ctx.people = [{ id: 1, name: 'Nate', restTimerEnabled: false }];
  ctx.restTimers = { 1: rest() };
  renderHook(() => useLiveActivity());
  expect(showLiveActivity).not.toHaveBeenCalled();
});

it('keeps the card through a relaunch: not until the run is read, nor while a saved rest is coming back', () => {
  ctx.ready = false;
  ctx.saved = { 1: { startedAt: Date.now() - 5000, targetSeconds: 90 } };
  const { rerender } = renderHook(() => useLiveActivity());
  ctx.ready = true;
  rerender();
  expect(endLiveActivity).not.toHaveBeenCalled();
  ctx.restTimers = { 1: rest() };
  rerender();
  expect(showLiveActivity).toHaveBeenCalledTimes(1);
});

it('signing out takes it down', () => {
  ctx.restTimers = { 1: rest() };
  const { unmount } = renderHook(() => useLiveActivity());
  expect(endLiveActivity).not.toHaveBeenCalled();
  unmount();
  expect(endLiveActivity).toHaveBeenCalledTimes(1);
});

it('hands over the card of every part of a routine the Watch can move, once, and none without one', () => {
  const { rerender } = renderHook(() => useLiveActivity());
  expect(setLiveActivityCards).toHaveBeenLastCalledWith(null);
  ctx.run = createRun({ key: 'k', routineId: 1, routineName: 'R', steps: STEPS, people: [{ personId: 1, runKey: 'mine' }], now: Date.now() });
  rerender();
  expect(setLiveActivityCards).toHaveBeenCalledTimes(2);
  expect(JSON.parse(setLiveActivityCards.mock.lastCall[0])).toMatchObject({ runKey: 'mine', parts: expect.any(Array) });
  // The clock moving it on changes no card.
  ctx.run = { ...ctx.run, seg: 1, segStartedAt: ctx.run.segStartedAt + 3000 };
  rerender();
  expect(setLiveActivityCards).toHaveBeenCalledTimes(2);
  ctx.run = { ...ctx.run, people: [...ctx.run.people, { personId: 2, runKey: 'b', from: 0, to: null }] };
  rerender();
  expect(setLiveActivityCards).toHaveBeenLastCalledWith(null);
});
