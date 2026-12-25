import { useCallback, useRef } from 'react';

const REPEAT_MS = 400;

// For a control that turns into the NEXT thing when tapped ("Next exercise"): a double tap is one
// intent, and its second half would land on the step after, skipping one. Returns `isRepeat(event)`,
// true for the second half.
//
// A mouse or a keyboard says so itself (`detail` counts the clicks of a double click; a key's is 0).
// iPhone Safari reports every tap as a first click, so there a tap soon after the last one is the
// second half.
export function useMultiTapGuard() {
  const lastTap = useRef(-Infinity);
  return useCallback((event) => {
    const click = event?.nativeEvent ?? event;
    if (!click) return false;
    if (click.detail > 1) return true;
    if (!click.detail || click.pointerType === 'mouse') return false;
    const repeat = click.timeStamp - lastTap.current < REPEAT_MS;
    if (!repeat) lastTap.current = click.timeStamp;
    return repeat;
  }, []);
}
