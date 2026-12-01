import { useEffect, useRef } from 'react';
import { useLocation } from 'react-router-dom';
import { pageNameFor } from '../../lib/pageNames';
import { sendPageView } from '../../lib/native';

// Counts each page opened, anonymously (lib/native/pageViews.js). Renders nothing and holds no state
// anybody reads, so it cannot affect a screen. One beacon per change of PAGE, not of path: moving
// between two exercises is the same page and is counted once, and a re-render counts nothing.
export default function PageViewBeacon() {
  const { pathname } = useLocation();
  const page = pageNameFor(pathname);
  const lastSent = useRef(null);

  useEffect(() => {
    if (!page || page === lastSent.current) return;
    lastSent.current = page;
    sendPageView(page);
  }, [page]);

  return null;
}
