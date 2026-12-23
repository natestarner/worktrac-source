import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../api/routineGroups', () => ({
  publishRoutineGroup: vi.fn(),
  checkInRoutineGroup: vi.fn(),
}));

import { checkInRoutineGroup, publishRoutineGroup } from '../api/routineGroups';
import { FOLLOW_INTERVAL_MS, SYNC_INTERVAL_MS, clockOffset, closeRun, publishRun, watchRun } from './groupRunSync';

beforeEach(() => {
  vi.useFakeTimers();
  publishRoutineGroup.mockReset();
  checkInRoutineGroup.mockReset();
});
afterEach(() => vi.useRealTimers());

describe('clockOffset', () => {
  it('is server time minus device time at the middle of the round trip', () => {
    expect(clockOffset({ serverNow: new Date(10_500).toISOString() }, 10_000, 10_200)).toBe(400);
    expect(clockOffset({}, 0, 0)).toBe(0);
  });
});

describe('publishRun / watchRun', () => {
  it('sends the body as it is at each send, every interval, until stopped', async () => {
    publishRoutineGroup.mockResolvedValue({ serverNow: new Date().toISOString() });
    let n = 0;
    const onView = vi.fn();
    const stop = publishRun('g1', () => ({ n: (n += 1) }), onView);
    await vi.advanceTimersByTimeAsync(0);
    expect(publishRoutineGroup).toHaveBeenLastCalledWith('g1', { n: 1 });
    expect(onView).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(SYNC_INTERVAL_MS);
    expect(publishRoutineGroup).toHaveBeenLastCalledWith('g1', { n: 2 });
    stop();
    await vi.advanceTimersByTimeAsync(SYNC_INTERVAL_MS * 3);
    expect(publishRoutineGroup).toHaveBeenCalledTimes(2);
  });

  it('a failed exchange is tried again at the next interval, never thrown', async () => {
    checkInRoutineGroup.mockRejectedValueOnce(new Error('offline')).mockResolvedValue({ serverNow: null });
    const onView = vi.fn();
    const onError = vi.fn();
    const stop = watchRun('g1', () => ({ seg: 1 }), onView, { onError });
    await vi.advanceTimersByTimeAsync(0);
    expect(onError).toHaveBeenCalledTimes(1);
    expect(onView).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(FOLLOW_INTERVAL_MS);
    expect(onView).toHaveBeenCalledTimes(1);
    stop();
  });

  it('a null body skips that exchange', async () => {
    const stop = watchRun('g1', () => null, vi.fn());
    await vi.advanceTimersByTimeAsync(SYNC_INTERVAL_MS * 2);
    expect(checkInRoutineGroup).not.toHaveBeenCalled();
    stop();
  });

  it('a following phone asks every FOLLOW_INTERVAL_MS, the starter every SYNC_INTERVAL_MS', async () => {
    checkInRoutineGroup.mockResolvedValue({ serverNow: null });
    publishRoutineGroup.mockResolvedValue({ serverNow: null });
    const stopWatch = watchRun('g1', () => ({}), vi.fn());
    const stopPublish = publishRun('g1', () => ({}), vi.fn());
    await vi.advanceTimersByTimeAsync(SYNC_INTERVAL_MS);
    expect(FOLLOW_INTERVAL_MS).toBeLessThan(SYNC_INTERVAL_MS);
    expect(checkInRoutineGroup).toHaveBeenCalledTimes(1 + SYNC_INTERVAL_MS / FOLLOW_INTERVAL_MS);
    expect(publishRoutineGroup).toHaveBeenCalledTimes(2);
    stopWatch();
    stopPublish();
  });

  it('now() sends at once instead of waiting out the interval (Duet, Dec 17)', async () => {
    publishRoutineGroup.mockResolvedValue({ serverNow: null });
    let n = 0;
    const stop = publishRun('g1', () => ({ n: (n += 1) }), vi.fn());
    await vi.advanceTimersByTimeAsync(0);
    expect(publishRoutineGroup).toHaveBeenCalledTimes(1);
    stop.now();
    await vi.advanceTimersByTimeAsync(0);
    expect(publishRoutineGroup).toHaveBeenCalledTimes(2);
    expect(publishRoutineGroup).toHaveBeenLastCalledWith('g1', { n: 2 });
    // ...and the heartbeat counts from that send.
    await vi.advanceTimersByTimeAsync(SYNC_INTERVAL_MS - 1);
    expect(publishRoutineGroup).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(1);
    expect(publishRoutineGroup).toHaveBeenCalledTimes(3);
    stop();
  });

  it('now() while one is out sends once more as soon as it lands, however many taps', async () => {
    let resolve;
    publishRoutineGroup.mockImplementationOnce(() => new Promise((r) => (resolve = r))).mockResolvedValue({ serverNow: null });
    let n = 0;
    const stop = publishRun('g1', () => ({ n: (n += 1) }), vi.fn());
    await vi.advanceTimersByTimeAsync(0);
    stop.now();
    stop.now();
    stop.now();
    expect(publishRoutineGroup).toHaveBeenCalledTimes(1);
    resolve({ serverNow: null });
    await vi.advanceTimersByTimeAsync(0);
    expect(publishRoutineGroup).toHaveBeenCalledTimes(2);
    expect(publishRoutineGroup).toHaveBeenLastCalledWith('g1', { n: 2 });
    stop();
  });

  it('a following phone says which run it holds, and is handed back its copy when the answer leaves it out', async () => {
    checkInRoutineGroup
      .mockResolvedValueOnce({ version: 5, state: '{"seg":1}', serverNow: null })
      .mockResolvedValueOnce({ version: 5, state: null, serverNow: null })
      .mockResolvedValueOnce({ version: 6, state: '{"seg":2}', serverNow: null });
    const onView = vi.fn();
    const stop = watchRun('g1', () => ({ seg: 0 }), onView);
    await vi.advanceTimersByTimeAsync(0);
    expect(checkInRoutineGroup).toHaveBeenLastCalledWith('g1', { seg: 0 });
    await vi.advanceTimersByTimeAsync(FOLLOW_INTERVAL_MS);
    expect(checkInRoutineGroup).toHaveBeenLastCalledWith('g1', { seg: 0, have: 5 });
    expect(onView.mock.calls[1][0]).toMatchObject({ version: 5, state: '{"seg":1}' });
    await vi.advanceTimersByTimeAsync(FOLLOW_INTERVAL_MS);
    expect(checkInRoutineGroup).toHaveBeenLastCalledWith('g1', { seg: 0, have: 5 });
    expect(onView.mock.calls[2][0]).toMatchObject({ version: 6, state: '{"seg":2}' });
    stop();
  });

  it('an answer that lands after stop is dropped', async () => {
    let resolve;
    publishRoutineGroup.mockReturnValue(new Promise((r) => (resolve = r)));
    const onView = vi.fn();
    const stop = publishRun('g1', () => ({}), onView);
    stop();
    resolve({});
    await vi.advanceTimersByTimeAsync(0);
    expect(onView).not.toHaveBeenCalled();
  });
});

describe('closeRun', () => {
  const body = { status: 'review', version: 9 };

  it('sends the last word again until the group has it, then stops', async () => {
    publishRoutineGroup
      .mockRejectedValueOnce(new Error('no signal'))
      .mockResolvedValueOnce({ status: 'review', serverNow: null });
    closeRun('g1', body);
    await vi.advanceTimersByTimeAsync(SYNC_INTERVAL_MS * 4);
    expect(publishRoutineGroup.mock.calls).toEqual([['g1', body], ['g1', body]]);
  });

  it('stops at a definitive answer', async () => {
    publishRoutineGroup.mockRejectedValue(Object.assign(new Error('gone'), { status: 404 }));
    closeRun('g1', body);
    await vi.advanceTimersByTimeAsync(SYNC_INTERVAL_MS * 4);
    expect(publishRoutineGroup).toHaveBeenCalledTimes(1);
  });
});
