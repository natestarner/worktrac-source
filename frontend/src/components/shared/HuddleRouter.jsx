import { useLayoutEffect, useState } from 'react';
import { Router } from 'react-router-dom';
import { SheetHistoryContext } from '../../hooks/useBackCloses';

// React Router's BrowserRouter, on a history where Back closes an open sheet first (lib/sheetHistory.js).
//
// useTransitions={false}: a navigation renders in the SAME update as the state changes around it, as in React Router 6.
// The open exercise is a route (/app/log/exercise/<id>), and as a transition it rendered frames later than the writes
// beside it: creating an exercise painted the Log page for a few frames before the exercise, a temp id swapping to its
// real one unmounted the screen mid-set, and switching exercises showed the previous weight -- all caught by
// frame-sampling e2e specs. The app has no lazy routes or Suspense for a transition to help with.
export default function HuddleRouter({ history, children }) {
  const [{ action, location }, setMove] = useState({ action: history.action, location: history.location });
  useLayoutEffect(() => history.listen(setMove), [history]);
  useLayoutEffect(() => {
    // The browser takes no go() from a page it is still loading.
    if (document.readyState === 'complete') {
      history.check();
      return undefined;
    }
    const loaded = () => setTimeout(history.check);
    window.addEventListener('load', loaded, { once: true });
    return () => window.removeEventListener('load', loaded);
  }, [history]);
  return (
    <SheetHistoryContext.Provider value={history}>
      <Router location={location} navigationType={action} navigator={history} useTransitions={false}>
        {children}
      </Router>
    </SheetHistoryContext.Provider>
  );
}
