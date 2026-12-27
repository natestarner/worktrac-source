import { useEffect, useRef, useState } from 'react';

// Long enough for the click a browser makes after the finger lifts.
const AFTER_LIFTING_MS = 400;

// Keeps what is drawn above a button as it was while that button is being tapped, for something that comes
// and goes with the numbers. Pressing the button leaves the number box, which commits what was typed; if
// that adds a line above, the button moves before the click is aimed and the tap does nothing.
//
// `hold` goes on the button's onPointerDown. `shown` is the value from then until the tap is over.
export function useHeldDuringTap(value) {
  const [held, setHeld] = useState(null);
  const stop = useRef(() => {});
  useEffect(() => () => stop.current(), []);

  function hold() {
    stop.current();
    let timer;
    const lifted = () => { timer = setTimeout(() => { stop.current(); setHeld(null); }, AFTER_LIFTING_MS); };
    window.addEventListener('pointerup', lifted);
    window.addEventListener('pointercancel', lifted);
    stop.current = () => {
      clearTimeout(timer);
      window.removeEventListener('pointerup', lifted);
      window.removeEventListener('pointercancel', lifted);
    };
    setHeld({ value });
  }

  return { shown: held ? held.value : value, hold };
}
