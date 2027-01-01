import { useLayoutEffect, useRef } from 'react';

const SETTLE_MS = 500;

// For a card that opens under a finger that may be tapping twice (Log set, End workout): the second tap closed it
// unseen. `(event) => boolean`, whether a tap comes too soon after `opened` last changed to mean the card. A keyboard
// or a screen reader (no `detail`) is never held back.
export function useSettled(opened) {
  const openedAt = useRef(0);
  useLayoutEffect(() => {
    if (opened) openedAt.current = performance.now();
  }, [opened]);
  return (event) => !!event?.detail && performance.now() - openedAt.current < SETTLE_MS;
}
