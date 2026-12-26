import { useEffect, useLayoutEffect, useRef } from 'react';
import { useLocation, useNavigate, useNavigationType } from 'react-router-dom';

// Leaving a long page for one of its details, and coming Back to the same place in it.
//
// Nothing in the app restores scroll on its own, and the page is one long document, so: before leaving, the
// scroll position goes into the page's OWN history entry's state (a replace, so Back returns to an entry that
// carries it); the detail opens at the top; and the page, once it is drawn again, scrolls back to it.

// Call it right before navigating away. `more` is anything else to find again on the way back (what was picked).
export function useKeepPlace() {
  const navigate = useNavigate();
  const location = useLocation();
  return (more) =>
    navigate(`${location.pathname}${location.search}`, {
      replace: true,
      state: { ...(location.state ?? {}), ...more, listScrollY: window.scrollY },
    });
}

// The way back: once `ready` (the page is drawn), scroll to where it was left, once.
export function useRestoreListScroll(ready) {
  const location = useLocation();
  const done = useRef(false);
  const target = location.state?.listScrollY;
  useEffect(() => {
    if (done.current || !ready || typeof target !== 'number') return;
    done.current = true;
    window.scrollTo(0, target);
  }, [ready, target]);
}

// Both ends at once, for a detail that has details of its own: opened, it starts at its top; come Back to, it
// returns to its place.
export function useOpensAtTop(ready) {
  const navigationType = useNavigationType();
  useLayoutEffect(() => {
    if (navigationType !== 'POP') window.scrollTo(0, 0);
    // Only on opening: keeping this entry's state is a navigation too.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useRestoreListScroll(navigationType === 'POP' && ready);
}
