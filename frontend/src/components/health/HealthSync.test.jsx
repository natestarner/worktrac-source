import { act, render } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const ctx = vi.hoisted(() => ({ history: [], people: [{ id: 7 }, { id: 8 }], useHistory: vi.fn() }));
vi.mock('../../context/AuthContext', () => ({ useAuth: () => ({ account: { id: 1 }, user: { id: 2 }, people: ctx.people }) }));
vi.mock('../../hooks/useAccountAccess', () => ({ useAccountAccess: () => ({ canWritePerson: () => true }) }));
vi.mock('../../hooks/useHistory', () => ({ useHistory: ctx.useHistory }));
vi.mock('../../lib/native', () => ({ saveToHealth: vi.fn() }));

import { chooseHealthPerson } from '../../lib/healthSaving';
import { saveToHealth } from '../../lib/native';
import HealthSync from './HealthSync';

const at = (minutes) => new Date(Date.now() + minutes * 60_000).toISOString();
const show = async () => {
  let view;
  await act(async () => {
    view = render(<HealthSync />);
  });
  return view;
};

beforeEach(() => {
  vi.useFakeTimers();
  vi.clearAllMocks();
  localStorage.clear();
  ctx.useHistory.mockImplementation(() => ({ history: ctx.history }));
  ctx.history = [{ id: 5, manual: false, startedAt: at(-30), endedAt: at(0) }];
  saveToHealth.mockResolvedValue('saved');
});
afterEach(() => vi.useRealTimers());

it('does nothing until it is turned on, then saves a workout once', async () => {
  const { rerender } = await show();
  expect(ctx.useHistory).not.toHaveBeenCalled();
  await act(async () => chooseHealthPerson('1:2', 7, Date.now() - 1));
  expect(ctx.useHistory).toHaveBeenLastCalledWith(7);
  expect(saveToHealth).toHaveBeenCalledExactlyOnceWith({
    id: 'huddle-workout-5', from: Date.parse(ctx.history[0].startedAt), to: Date.parse(ctx.history[0].endedAt),
  });
  ctx.history = [...ctx.history];
  await act(async () => rerender(<HealthSync />));
  expect(saveToHealth).toHaveBeenCalledTimes(1);
});

it('tries again while the Watch is still recording, and stops once the Watch has it', async () => {
  chooseHealthPerson('1:2', 7, Date.now() - 1);
  saveToHealth.mockResolvedValueOnce('later').mockResolvedValueOnce('onWatch');
  await show();
  await act(async () => vi.advanceTimersByTimeAsync(30_000));
  expect(saveToHealth).toHaveBeenCalledTimes(2);
  await act(async () => vi.advanceTimersByTimeAsync(300_000));
  expect(saveToHealth).toHaveBeenCalledTimes(2);
});

it('takes in a History that changed while iOS was answering, one save at a time', async () => {
  chooseHealthPerson('1:2', 7, Date.now() - 1);
  let answer;
  saveToHealth.mockImplementationOnce(() => new Promise((resolve) => { answer = resolve; }));
  const { rerender } = await show();
  ctx.history = [{ id: 6, manual: false, startedAt: at(-5), endedAt: at(1) }, ...ctx.history];
  await act(async () => rerender(<HealthSync />));
  expect(saveToHealth).toHaveBeenCalledTimes(1);
  await act(async () => answer('saved'));
  expect(saveToHealth.mock.calls.map(([w]) => w.id)).toEqual(['huddle-workout-5', 'huddle-workout-6']);
});

it('saves nothing for someone who has left the account', async () => {
  chooseHealthPerson('1:2', 99, Date.now() - 1);
  await show();
  expect(saveToHealth).not.toHaveBeenCalled();
});
