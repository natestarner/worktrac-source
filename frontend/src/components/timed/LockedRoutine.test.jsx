import { beforeEach, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';

const ctx = vi.hoisted(() => ({}));
vi.mock('../../context/TimedPlayContext', () => ({
  useTimedPlay: () => ({ run: ctx.run, following: ctx.following, pause: ctx.pause, resume: ctx.resume }),
}));
vi.mock('../../lib/native', () => ({
  keepWorkoutSession: vi.fn(async () => ctx.state),
  askForWorkoutAccess: vi.fn(async () => {}),
  endWorkoutSession: vi.fn(async () => {}),
}));

import { askForWorkoutAccess, endWorkoutSession, keepWorkoutSession } from '../../lib/native';
import { createRun, pause } from '../../utils/timedPlay';
import LockedRoutine from './LockedRoutine';

const STEPS = [{ exerciseId: 1, exerciseName: 'Plank', stepMode: 'countdown', durationSeconds: 45, targets: {} }];
const playing = () =>
  createRun({ key: 'k', routineId: 1, routineName: 'R', steps: STEPS, people: [{ personId: 1 }], now: Date.now() });
const show = async () => {
  let view;
  await act(async () => {
    view = render(<LockedRoutine />);
  });
  return view;
};

beforeEach(() => {
  vi.clearAllMocks();
  Object.assign(ctx, { run: playing(), following: false, state: 'on', pause: vi.fn(), resume: vi.fn() });
});

it('runs a workout while a routine plays, and ends it with the routine', async () => {
  const { rerender } = await show();
  expect(keepWorkoutSession).toHaveBeenCalledExactlyOnceWith('k', expect.any(Number));
  expect(screen.queryByRole('dialog')).toBeNull();
  ctx.run = null;
  await act(async () => rerender(<LockedRoutine />));
  expect(endWorkoutSession).toHaveBeenCalled();
});

it('explains once with the routine paused, then asks Apple and carries on', async () => {
  ctx.state = 'ask';
  await show();
  expect(screen.getByRole('dialog', { name: 'Your routine on the Lock Screen' })).toBeInTheDocument();
  expect(ctx.pause).toHaveBeenCalledTimes(1);
  // Apple allows one button only, leading to its own page.
  expect(screen.getAllByRole('button').map((b) => b.textContent)).toEqual(['Continue']);
  await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Continue' })));
  expect(askForWorkoutAccess).toHaveBeenCalledTimes(1);
  expect(ctx.resume).toHaveBeenCalledTimes(1);
  expect(screen.queryByRole('dialog')).toBeNull();
});

it('says nothing and touches nothing when Health was refused', async () => {
  ctx.state = 'off';
  await show();
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(ctx.pause).not.toHaveBeenCalled();
});

it('never asks over a paused routine', async () => {
  ctx.state = 'ask';
  ctx.run = pause(ctx.run, Date.now());
  await show();
  expect(screen.queryByRole('dialog')).toBeNull();
});

it('leaves a followed routine playing while it asks, then starts the workout', async () => {
  ctx.state = 'ask';
  ctx.following = true;
  await show();
  await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Continue' })));
  expect(ctx.pause).not.toHaveBeenCalled();
  expect(ctx.resume).not.toHaveBeenCalled();
  expect(keepWorkoutSession).toHaveBeenCalledTimes(2);
});

it('signing out ends it', async () => {
  const { unmount } = await show();
  expect(endWorkoutSession).not.toHaveBeenCalled();
  unmount();
  expect(endWorkoutSession).toHaveBeenCalledTimes(1);
});
