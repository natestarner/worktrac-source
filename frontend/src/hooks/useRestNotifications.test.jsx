import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { restNotificationsFor, useRestNotifications } from './useRestNotifications';
import { UIProvider, useUI } from '../context/UIContext';
import { useAuth } from '../context/AuthContext';
import {
  ensureRestNotificationPermission,
  scheduleRestNotifications,
} from '../lib/native';

vi.mock('../context/UIContext', async (real) => {
  const actual = await real();
  return { ...actual, realUseUI: actual.useUI, useUI: vi.fn() };
});
vi.mock('../context/AuthContext', () => ({ useAuth: vi.fn() }));
vi.mock('../lib/native', () => ({
  ensureRestNotificationPermission: vi.fn(),
  noteRestAlerts: vi.fn(),
  scheduleRestNotifications: vi.fn(),
}));

const NOW = Date.parse('2026-10-21T12:00:00Z');
const people = [
  { id: 1, name: 'Nate', restTimerEnabled: true },
  { id: 2, name: 'Sam', restTimerEnabled: false },
  { id: 3, name: 'Ben' },
];

describe('restNotificationsFor', () => {
  it('nudges each person whose rest is still filling, at the moment it fills', () => {
    const items = restNotificationsFor(
      { 1: { startedAt: NOW - 30_000, targetSeconds: 90, capped: false } },
      people,
      NOW
    );
    expect(items).toEqual([{ personId: '1', at: new Date(NOW + 60_000), since: NOW - 30_000, name: 'Nate' }]);
  });

  it('skips a person who turned the rest timer off, a capped timer, and one already full', () => {
    const items = restNotificationsFor(
      {
        2: { startedAt: NOW - 10_000, targetSeconds: 90, capped: false },
        3: { startedAt: NOW - 700_000, targetSeconds: 90, capped: true },
        1: { startedAt: NOW - 95_000, targetSeconds: 90, capped: false },
      },
      people,
      NOW
    );
    expect(items).toEqual([]);
  });

  // A person missing from /me's people (a stale timer, a removed person) still gets a nudge, unnamed.
  it('still nudges for a timer whose person is not in the list', () => {
    const items = restNotificationsFor({ 9: { startedAt: NOW, targetSeconds: 60 } }, people, NOW);
    expect(items).toEqual([{ personId: '9', at: new Date(NOW + 60_000), since: NOW, name: null }]);
  });
});

describe('useRestNotifications', () => {
  let visibility = 'visible';

  beforeEach(() => {
    vi.clearAllMocks();
    visibility = 'visible';
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => visibility });
    vi.spyOn(Date, 'now').mockReturnValue(NOW);
    useAuth.mockReturnValue({ people });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  const rest = (startedAt, over) => ({ 1: { startedAt, targetSeconds: 90, capped: false, ...over } });
  const last = () => scheduleRestNotifications.mock.lastCall[0].map((i) => [i.personId, i.at.getTime()]);

  // Nate, 2026-12-26: a set, the phone locked straight away, and "Rest's up" never came.
  it('leaves the alert the moment a rest starts, without waiting for the phone to lock', () => {
    useUI.mockReturnValue({ restTimers: {} });
    const { rerender } = renderHook(() => useRestNotifications());
    useUI.mockReturnValue({ restTimers: rest(NOW) });
    rerender();
    expect(last()).toEqual([['1', NOW + 90_000]]);
  });

  it('moves it with the next set, takes it back when the rest ends or they sign out, and is otherwise left alone', () => {
    useUI.mockReturnValue({ restTimers: rest(NOW) });
    const { rerender, unmount } = renderHook(() => useRestNotifications());
    scheduleRestNotifications.mockClear();
    useUI.mockReturnValue({ restTimers: rest(NOW, { elapsed: 5, next: 'Bench Press 135 lb × 8' }) });
    rerender();
    visibility = 'hidden';
    document.dispatchEvent(new Event('visibilitychange'));
    visibility = 'visible';
    document.dispatchEvent(new Event('visibilitychange'));
    expect(scheduleRestNotifications).not.toHaveBeenCalled();

    useUI.mockReturnValue({ restTimers: rest(NOW + 30_000) });
    rerender();
    expect(last()).toEqual([['1', NOW + 120_000]]);
    useUI.mockReturnValue({ restTimers: {} });
    rerender();
    expect(last()).toEqual([]);
    scheduleRestNotifications.mockClear();
    unmount();
    expect(last()).toEqual([]);
  });

  // Through the app's own timers: what each thing a person can do leaves iOS holding.
  it('follows a new set, a hold, an ended workout, the setting and signing out', async () => {
    const { realUseUI } = await import('../context/UIContext');
    useUI.mockImplementation(realUseUI);
    const { result, rerender, unmount } = renderHook(() => (useRestNotifications(), realUseUI()), { wrapper: UIProvider });
    act(() => result.current.startRestTimer(1, 90, NOW));
    act(() => result.current.startRestTimer(3, 60, NOW));
    expect(last()).toEqual([['1', NOW + 90_000], ['3', NOW + 60_000]]);
    act(() => result.current.startRestTimer(1, 120, NOW + 10)); // the next set, before the rest was over
    expect(last()).toEqual([['1', NOW + 120_010], ['3', NOW + 60_000]]);
    act(() => result.current.startHoldTimer(3, NOW)); // a hold ends that person's rest
    expect(last()).toEqual([['1', NOW + 120_010]]);
    useAuth.mockReturnValue({ people: [{ id: 1, name: 'Nate', restTimerEnabled: false }] });
    rerender();
    expect(last()).toEqual([]);
    useAuth.mockReturnValue({ people });
    rerender();
    expect(last()).toEqual([['1', NOW + 120_010]]);
    act(() => result.current.clearRestTimer(1)); // ending the workout, or starting a routine
    expect(last()).toEqual([]);
    act(() => result.current.startRestTimer(1, 90, NOW));
    unmount(); // signed out
    expect(last()).toEqual([]);
  });

  it('asks again for the first rest once iOS has its answer', async () => {
    let answer;
    ensureRestNotificationPermission.mockReturnValueOnce(new Promise((resolve) => { answer = resolve; }));
    useUI.mockReturnValue({ restTimers: rest(NOW) });
    renderHook(() => useRestNotifications());
    scheduleRestNotifications.mockClear();
    await act(async () => answer());
    expect(last()).toEqual([['1', NOW + 90_000]]);
  });

  // Asked when resting starts, never at launch.
  it('asks for permission only once a rest timer is running', () => {
    useUI.mockReturnValue({ restTimers: {} });
    const { rerender } = renderHook(() => useRestNotifications());
    expect(ensureRestNotificationPermission).not.toHaveBeenCalled();

    useUI.mockReturnValue({ restTimers: { 1: { startedAt: NOW, targetSeconds: 90, capped: false } } });
    rerender();
    expect(ensureRestNotificationPermission).toHaveBeenCalledTimes(1);
  });

  // TestFlight 1.4 build 34: the alert landed over a person's very first set, which always raises
  // the "First <exercise>" card. A rest that starts under a celebration is passed over -- not asked
  // when the card is dismissed either -- and the next set's rest asks.
  it('never asks over a celebration, nor when it is dismissed; the next rest asks', () => {
    const firstSet = { 1: { startedAt: NOW, targetSeconds: 90, capped: false } };
    useUI.mockReturnValue({ restTimers: firstSet, celebration: { firstTime: true } });
    const { rerender } = renderHook(() => useRestNotifications());
    expect(ensureRestNotificationPermission).not.toHaveBeenCalled();

    useUI.mockReturnValue({ restTimers: firstSet, celebration: null });
    rerender();
    expect(ensureRestNotificationPermission).not.toHaveBeenCalled();

    useUI.mockReturnValue({ restTimers: { 1: { startedAt: NOW + 120_000, targetSeconds: 90, capped: false } }, celebration: null });
    rerender();
    expect(ensureRestNotificationPermission).toHaveBeenCalledTimes(1);
  });
});
