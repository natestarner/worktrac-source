import { useLayoutEffect, useRef } from 'react';
import { Link, NavLink, useLocation } from 'react-router-dom';
import { TOUR_ANCHORS } from '../onboarding/tourSteps';
import { IconClipboardList, IconClock, IconDumbbell, IconTrendingUp, IconTrophy } from '../shared/icons';

const TABS = [
  // tourAnchor is undefined on every tab but Log -- spread as data-tour-anchor={tab.tourAnchor}
  // below, so `undefined` simply renders no attribute at all and no per-tab branch is needed.
  { path: '/app/log', label: 'Log', icon: IconDumbbell, tourAnchor: TOUR_ANCHORS.LOG_TAB },
  { path: '/app/history', label: 'History', icon: IconClock },
  { path: '/app/prs', label: 'PRs', icon: IconTrophy },
  { path: '/app/routines', label: 'Routines', icon: IconClipboardList },
  { path: '/app/trends', label: 'Trends', icon: IconTrendingUp },
];

// Drawn on phones only (index.css, "Phone chrome"): the tabs across the top of a wider screen are words
// alone. Decoration, so the label stays the tab's whole accessible name.
function TabIcon({ icon: Icon }) {
  return (
    <span className="tab-icon" aria-hidden="true">
      <Icon size={23} />
    </span>
  );
}

// Shares the .seg/.seg-item classes with SegmentedToggle. These were two separate
// implementations of the same control (same track, same active pill, same shadow, but
// mismatched radii), and this is the app's primary navigation -- at its old '9px 18px'
// padding it computed to roughly 35px tall, under the 44px touch target on the iPad this
// app is built around. The shared class carries a min-height that fixes that.
//
// `logPath`: where the Log tab goes -- the last Log screen this person was on (AppShell passes
// `lastLogPath`: the Log page, or the exercise they had open), as a tab bar does. An open exercise is
// a route of its own, so a plain link to /app/log would close it every time someone checked History
// mid-set. The boot skeleton passes nothing: its tabs are pixels, not behaviour.
//
// The Log tab is lit on every Log screen (the Log page, the search, an exercise), as when it linked
// to /app/log. Not by its own link: that is the LAST Log screen, which for a moment after leaving an
// exercise still names it, and NavLink lights a tab only when the URL is under its link. So the Log
// tab is a plain Link carrying the same classes and aria-current a NavLink would.
//
// A routine's page opened from the Log page's "Start a routine" list (`state.from === 'log'`, the
// same flag its "← Log" reads) is still the Log tab's, so Log stays lit there and Routines doesn't
// (Duet, round 1).
//
// One nav, two places: across the top of the page, or fixed along the bottom of a phone. Only CSS moves
// it (index.css, "Phone chrome"), so its place in the page, its links and its reading order are the same
// in both. Keep `display` out of an inline style here: it would beat the rule that hides the tabs while
// the keyboard is up.
//
// Tapping the lit Log tab goes back to the Log page from an exercise, as every other tab already goes to
// its own first page.
export default function TabsNav({ logPath = '/app/log' }) {
  const location = useLocation();
  const { pathname, state } = location;
  // The page is one long document, so a tab opened as far down as the last one had been scrolled. Only
  // from a tap on a tab: Back to a list returns to its place in it (routinePageNav.js). ⚠️ And only once
  // the new route is in: the browser saves the page being left's scroll at the push, so scrolling in the
  // tap itself made Back open that page at its top (same trap as the search screen's, log-screen.md).
  const tapped = useRef(false);
  const openAtTop = (e) => {
    // Opening it in a new browser tab or window leaves this page where it is.
    tapped.current = !(e.metaKey || e.ctrlKey || e.shiftKey || e.altKey);
  };
  useLayoutEffect(() => {
    if (!tapped.current) return;
    tapped.current = false;
    window.scrollTo(0, 0);
  }, [location]);
  const routineFromLog = pathname.startsWith('/app/routines/') && state?.from === 'log';
  const onLog = pathname === '/app/log' || pathname.startsWith('/app/log/') || routineFromLog;
  return (
    <div className="tabs-nav-bar">
      <nav className="seg" aria-label="Sections">
        {TABS.map((tab) =>
          tab.path === '/app/log' ? (
            <Link
              key={tab.path}
              to={onLog && !routineFromLog ? '/app/log' : logPath}
              data-tour-anchor={tab.tourAnchor}
              aria-current={onLog ? 'page' : undefined}
              onClick={openAtTop}
              className={['seg-item', onLog && 'is-active', 'pressable'].filter(Boolean).join(' ')}
            >
              <TabIcon icon={tab.icon} />
              {tab.label}
            </Link>
          ) : (
            <NavLink
              key={tab.path}
              to={tab.path}
              data-tour-anchor={tab.tourAnchor}
              onClick={openAtTop}
              className={({ isActive }) =>
                ['seg-item', isActive && !routineFromLog && 'is-active', 'pressable'].filter(Boolean).join(' ')
              }
              aria-current={routineFromLog && tab.path === '/app/routines' ? false : undefined}
            >
              <TabIcon icon={tab.icon} />
              {tab.label}
            </NavLink>
          ),
        )}
      </nav>
    </div>
  );
}
