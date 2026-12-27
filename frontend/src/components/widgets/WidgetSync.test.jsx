import { act, render } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { NOW, lift, statsReady } from '../../test/trendsHistory';

const ctx = vi.hoisted(() => ({ native: true, stats: {}, useStats: vi.fn(), self: null, closed: null }));
vi.mock('../../context/AuthContext', () => ({
  useAuth: () => ({ people: [{ id: 7, name: 'Alex' }, { id: 8, name: 'Sam' }, { id: 9, name: 'Jordan' }] }),
}));
vi.mock('../../hooks/useAccountAccess', () => ({
  useAccountAccess: () => ({ canWritePerson: (id) => id !== ctx.closed, selfPersonId: ctx.self }),
}));
vi.mock('../../hooks/useStatsFromHistory', () => ({
  VIEWER_ZONE: Intl.DateTimeFormat().resolvedOptions().timeZone,
  useStatsFromHistory: ctx.useStats,
}));
vi.mock('../../lib/native', async (original) => ({ ...(await original()), hasWidgets: () => ctx.native, setWidgetWeeks: vi.fn() }));

import { setWidgetWeeks } from '../../lib/native';
import WidgetSync from './WidgetSync';

const trained = (...daysAgo) => statsReady(Object.fromEntries(daysAgo.map((day) => [day, { 1: [lift(100, 10)] }])));
const show = async () => {
  let view;
  await act(async () => {
    view = render(<WidgetSync />);
  });
  await act(async () => vi.advanceTimersByTimeAsync(2000));
  return view;
};
const lastSent = () => setWidgetWeeks.mock.lastCall[0].map(({ name, days }) => [name, days.length]);

beforeEach(() => {
  vi.useFakeTimers({ now: NOW });
  vi.clearAllMocks();
  Object.assign(ctx, { native: true, self: null, closed: null, stats: { 7: trained(1, 3), 8: trained(2), 9: trained() } });
  ctx.useStats.mockImplementation((id) => ctx.stats[id]);
});
afterEach(() => vi.useRealTimers());

it('hands over everyone’s week at once, somebody new included', async () => {
  await show();
  expect(lastSent()).toEqual([['Alex', 2], ['Sam', 1], ['Jordan', 0]]);
  expect(setWidgetWeeks.mock.lastCall[0][0]).toMatchObject({ id: '7', color: '#b8552f', sets: 2, streak: 1 });
});

it('puts the login’s own person first, and leaves out anyone it can’t log for', async () => {
  Object.assign(ctx, { self: 9, closed: 7 });
  await show();
  expect(lastSent().map(([name]) => name)).toEqual(['Jordan', 'Sam']);
});

it('waits for everyone, and leaves out only a person this device has no History for', async () => {
  ctx.stats[8] = { status: 'loading', digests: [] };
  const { rerender } = await show();
  expect(setWidgetWeeks).not.toHaveBeenCalled();
  ctx.stats[8] = { status: 'unavailable', digests: [] };
  await act(async () => rerender(<WidgetSync />));
  await act(async () => vi.advanceTimersByTimeAsync(2000));
  expect(lastSent().map(([name]) => name)).toEqual(['Alex', 'Jordan']);
});

it('says nothing again when nothing changed, and says a new set', async () => {
  const { rerender } = await show();
  const times = setWidgetWeeks.mock.calls.length;
  ctx.stats = { ...ctx.stats, 8: trained(2) };
  await act(async () => rerender(<WidgetSync />));
  await act(async () => vi.advanceTimersByTimeAsync(2000));
  expect(setWidgetWeeks).toHaveBeenCalledTimes(times);
  ctx.stats = { ...ctx.stats, 8: trained(0, 2) };
  await act(async () => rerender(<WidgetSync />));
  await act(async () => vi.advanceTimersByTimeAsync(2000));
  expect(lastSent()[1]).toEqual(['Sam', 2]);
});

it('reads nothing on the web', async () => {
  ctx.native = false;
  await show();
  expect(ctx.useStats).not.toHaveBeenCalled();
  expect(setWidgetWeeks).not.toHaveBeenCalled();
});
