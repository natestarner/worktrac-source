import { useCallback, useEffect, useLayoutEffect, useState } from 'react';

// Where a sideways row of cards (`ref`, a native horizontal scroller) can still go, and a way to move
// it a screenful at a time. Scrolling itself stays the browser's: a swipe or a trackpad moves the row
// and this only reports it, so ScrollArrows and the row's fade are right however it was moved.
//
// `itemCount` re-measures when cards come or go, which resizes nothing a ResizeObserver sees. jsdom
// lays nothing out, so there both directions read false: no fade and no arrows.
//
// `placeKey` names the row so that leaving the page and coming back finds it where it was left, for as
// long as the app is open. Put the person's id in it, or one person's place opens another's row.
export function useSideScroll(ref, itemCount, placeKey = null) {
  const [room, setRoom] = useState(NO_ROOM);

  // Before the first paint, so the row never shows its start and then jumps.
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || !placeKey) return undefined;
    if (places.has(placeKey)) el.scrollLeft = places.get(placeKey);
    const remember = () => places.set(placeKey, el.scrollLeft);
    el.addEventListener('scroll', remember, { passive: true });
    return () => el.removeEventListener('scroll', remember);
  }, [ref, itemCount, placeKey]);

  useEffect(() => {
    const el = ref.current;
    if (!el) return undefined;
    const update = () => {
      // Hidden, as the Log page is under the exercise search, it has no size and nothing to say. Taking that for "it
      // all fits" dropped the arrows, and they came back a frame after the page did: where they wrap the row's heading,
      // Cancel left the page 21px off (lower, 2026-12-30).
      if (el.clientWidth === 0) return;
      const left = el.scrollLeft > EDGE_PX;
      const right = el.scrollWidth - el.clientWidth - el.scrollLeft > EDGE_PX;
      setRoom((prev) => (prev.left === left && prev.right === right ? prev : { left, right }));
    };
    update();
    el.addEventListener('scroll', update, { passive: true });
    const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(update) : null;
    observer?.observe(el);
    return () => {
      el.removeEventListener('scroll', update);
      observer?.disconnect();
    };
  }, [ref, itemCount]);

  // Most of a width, so the last card in view stays in view; the row's scroll-snap lands it on a card.
  const move = useCallback(
    (direction) => {
      const el = ref.current;
      if (!el) return;
      const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
      el.scrollBy({ left: direction * el.clientWidth * 0.8, behavior: reduce ? 'auto' : 'smooth' });
    },
    [ref],
  );

  return { ...room, move };
}

// Positions are fractional on a scaled screen, so an end is "within a couple of pixels of it".
const EDGE_PX = 2;
const places = new Map();
const NO_ROOM = Object.freeze({ left: false, right: false });
