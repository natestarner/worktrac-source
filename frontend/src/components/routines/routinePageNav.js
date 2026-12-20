import { useEffect, useRef } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { routinePagePath } from './routineRoutes';

// Opening a routine's page from a list (the Routines tab, the Log page's "Start a routine"), and
// coming back to the same place in that list (Duet, loop 1: "back keeps list position").
//
// Nothing in the app restores scroll on its own, and the page is one long document, so: before
// leaving, the list's scroll position goes into ITS OWN history entry's state (a replace, so Back
// returns to an entry that carries it); the page opens at the top; and the list, once it has rows
// again, scrolls back to it. `from` names the list for the page's back link ("← My routines" or
// "← Log").
export function useOpenRoutinePage(from) {
  const navigate = useNavigate();
  const location = useLocation();
  return (routineId) => {
    navigate(`${location.pathname}${location.search}`, {
      replace: true,
      state: { ...(location.state ?? {}), listScrollY: window.scrollY },
    });
    navigate(routinePagePath(routineId), { state: { from } });
  };
}

// The list's half: once `ready` (its rows are drawn), scroll back to where it was left, once.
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
