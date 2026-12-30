import { useLayoutEffect, useRef } from 'react';
import { playMotion } from '../lib/motion';

// Something that moves into place once, when it is first shown: `const ref = useArrival((play, el) => ...)`. Set up
// before the first paint, stopped if it leaves. `on` false shows it in place at once.
export function useArrival(compose, { slower = 1, on = true } = {}) {
  const ref = useRef(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!on || !el) return undefined;
    return playMotion((play) => compose(play, el), { slower });
    // Once, on arriving. What it moves is read from the page, so nothing here goes stale.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return ref;
}
