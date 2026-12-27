import { act, renderHook } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { deviceTimeZone } from '../utils/datetime';
import { useViewerZone } from './useViewerZone';

const deviceIn = (timeZone) =>
  vi.spyOn(Intl.DateTimeFormat.prototype, 'resolvedOptions').mockReturnValue({ timeZone });
const comeBack = () => act(() => document.dispatchEvent(new Event('visibilitychange')));

afterEach(() => vi.restoreAllMocks());

it('is the device\'s zone, and the new one once the app comes back after a flight', () => {
  deviceIn('America/New_York');
  const { result } = renderHook(() => useViewerZone());
  expect(result.current).toBe('America/New_York');
  deviceIn('Asia/Tokyo');
  comeBack();
  expect(result.current).toBe('Asia/Tokyo');
});

it('draws nothing again when the zone is the same', () => {
  deviceIn('America/New_York');
  let draws = 0;
  renderHook(() => {
    draws += 1;
    return useViewerZone();
  });
  comeBack();
  expect(draws).toBe(1);
});

it('a device whose zone the browser can\'t name says nothing, and stops nothing', () => {
  vi.spyOn(Intl.DateTimeFormat.prototype, 'resolvedOptions').mockImplementation(() => {
    throw new RangeError('Invalid time zone');
  });
  expect(deviceTimeZone()).toBeNull();
});
