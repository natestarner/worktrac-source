import { useLayoutEffect, useRef } from 'react';

// Coming Back from a page opened out of a sheet finds the sheet open where it was left: picking one thing after another
// off a long list is what these pages have instead of a picker of their own (Nate, 2026-12-30).
//
// `ref` goes on anything inside the sheet; `leave` is what to keep of it, to hand to whoever opens the page (TrendsTab
// puts it in the page's own history entry); `place` is that, given back.
export function useSheetPlace(place) {
  const ref = useRef(null);
  const panel = () => ref.current?.closest('[data-modal-panel]');
  useLayoutEffect(() => {
    if (place.scroll) panel().scrollTop = place.scroll;
    // Once, as it opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return { ref, leave: (more) => ({ ...more, scroll: panel()?.scrollTop ?? 0 }) };
}
