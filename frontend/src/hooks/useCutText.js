import { useLayoutEffect, useRef, useState } from 'react';

// Whether a note clamped to a few lines (-webkit-line-clamp) has more to it, so "More" is only offered
// when there is. Measured, and again on every resize: how many lines a note takes is the screen's
// business. `open` stops the measuring, since an open note is never cut.
export function useCutText(text, open) {
  const ref = useRef(null);
  const [cut, setCut] = useState(false);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || open) return undefined;
    const measure = () => setCut(el.scrollHeight > el.clientHeight + 1);
    measure();
    if (typeof ResizeObserver === 'undefined') return undefined;
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [text, open]);

  return [ref, cut];
}
