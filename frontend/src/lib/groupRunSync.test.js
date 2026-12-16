import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../api/routineGroups', () => ({
  publishRoutineGroup: vi.fn(),
  checkInRoutineGroup: vi.fn(),
}));

import { checkInRoutineGroup, publishRoutineGroup } from '../api/routineGroups';
import { SYNC_INTERVAL_MS, clockOffset, publishRun, watchRun } from './groupRunSync';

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
    await vi.advanceTimersByTimeAsync(SYNC_INTERVAL_MS);
    expect(onView).toHaveBeenCalledTimes(1);
    stop();
  });

  it('a null body skips that exchange', async () => {
    const stop = watchRun('g1', () => null, vi.fn());
    await vi.advanceTimersByTimeAsync(SYNC_INTERVAL_MS * 2);
    expect(checkInRoutineGroup).not.toHaveBeenCalled();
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
