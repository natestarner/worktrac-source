import { renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { useMultiTapGuard } from './useMultiTapGuard';

const click = (props) => ({ nativeEvent: { detail: 1, pointerType: 'touch', timeStamp: 0, ...props } });
const guard = () => renderHook(() => useMultiTapGuard()).result.current;

describe('useMultiTapGuard', () => {
  // iPhone Safari gives every tap a detail of 1.
  it('ignores a second tap right after the first, then takes the next', () => {
    const isRepeat = guard();
    expect(isRepeat(click({ timeStamp: 1000 }))).toBe(false);
    expect(isRepeat(click({ timeStamp: 1250 }))).toBe(true);
    expect(isRepeat(click({ timeStamp: 1450 }))).toBe(false);
  });

  it('ignores the second click of a double click', () => {
    expect(guard()(click({ pointerType: 'mouse', detail: 2 }))).toBe(true);
  });

  it('never holds back separate mouse clicks or a keyboard', () => {
    const isRepeat = guard();
    for (const timeStamp of [1000, 1050]) {
      expect(isRepeat(click({ pointerType: 'mouse', timeStamp }))).toBe(false);
      expect(isRepeat(click({ pointerType: '', detail: 0, timeStamp }))).toBe(false);
    }
  });
});
