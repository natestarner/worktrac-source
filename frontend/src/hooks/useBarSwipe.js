import { useRef } from 'react';

const SWIPE_PX = 24;
const CAPTURE_PX = 8; // moved this far, the bar keeps the pointer (onPointerMove)

// A swipe on a bar at the bottom of the screen: the mini player (timed/PlayingBar.jsx) and the
// self-paced routine's bar (layout/RoutineBar.jsx). Returns the handlers for the bar's own box.
export function useBarSwipe({ onUp, onDown }) {
  const swipeFrom = useRef(null);
  const moved = useRef(false); // since the last press: the click that ends a mouse's swipe isn't a tap on the bar

  const onPointerDown = (e) => {
    swipeFrom.current = e.clientY;
    moved.current = false;
  };
  // Once a finger or the mouse has moved, the bar keeps the pointer, so letting go above it still
  // ends the swipe here (Duet loop 4 round 2: a mouse drag up released off the bar and did nothing).
  // Not at pointerdown: a captured pointer's click goes to the bar, and a tap on its button would
  // stop reaching the button.
  const onPointerMove = (e) => {
    const from = swipeFrom.current;
    if (from == null || Math.abs(e.clientY - from) < CAPTURE_PX) return;
    moved.current = true;
    if (!e.currentTarget.hasPointerCapture?.(e.pointerId)) e.currentTarget.setPointerCapture?.(e.pointerId);
  };
  const onPointerCancel = () => {
    swipeFrom.current = null;
  };
  const onPointerUp = (e) => {
    const from = swipeFrom.current;
    swipeFrom.current = null;
    if (from == null) return;
    const dy = e.clientY - from;
    if (dy <= -SWIPE_PX) onUp();
    else if (dy >= SWIPE_PX) onDown?.();
  };

  const onClickCapture = (e) => {
    if (moved.current) e.stopPropagation();
    moved.current = false;
  };

  return { onPointerDown, onPointerMove, onPointerUp, onPointerCancel, onClickCapture };
}
