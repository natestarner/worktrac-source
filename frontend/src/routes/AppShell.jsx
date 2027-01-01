import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Outlet, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { useAppState } from '../context/AppStateContext';
import { useUI } from '../context/UIContext';
import { DEFAULT_REST_TARGET_SECONDS, isRestTimerExpired } from '../utils/restTarget';
import { migrateLegacyRestTimerPrefs } from '../lib/restTimerMigration';
import { tryForceUpdate } from '../lib/swUpdate';
import { clearOnboardingPending, isOnboardingPending } from '../lib/onboardingPending';
import { usePutAwayOldRuns } from '../hooks/usePutAwayOldRuns';
import { useOfflineCacheWarming } from '../hooks/useOfflineCacheWarming';
import { useAccountAccess } from '../hooks/useAccountAccess';
import { usePhoneLayout } from '../hooks/usePhoneLayout';
import { isAccountPage, screenTitleFor, showsItsTitle } from '../utils/screenTitle';
import Header from '../components/layout/Header';
import PersonPillBar from '../components/layout/PersonPillBar';
import SessionBar from '../components/layout/SessionBar';
import TabsNav from '../components/layout/TabsNav';
import { EXERCISE_SEARCH_PATH, LOG_PATH, exerciseIdFromPath, isLogScreenPath, keepsPastWorkoutOpen, logPathNow } from '../components/log/searchRoute';

import { builderRouteFromPath, sharedRoutinePath } from '../components/routines/routineRoutes';
import { programBuilderFromPath } from '../components/programs/programRoutes';
import { isPlayPath, pathOnSwitch } from '../components/timed/playRoutes';
import { useTimedPlay } from '../context/TimedPlayContext';
import Toast from '../components/shared/Toast';
import ConfirmDialog from '../components/shared/ConfirmDialog';
import PRCelebration from '../components/shared/PRCelebration';
import OfflineBanner from '../components/shared/OfflineBanner';
import ConnectionTroubleBanner from '../components/shared/ConnectionTroubleBanner';
import UpdateAppBanner from '../components/shared/UpdateAppBanner';
import { useLostEditNotice } from '../hooks/useLostEditNotice';
import { useLiveActivity } from '../hooks/useLiveActivity';
import { useRestNotifications } from '../hooks/useRestNotifications';
import { installBottomBarsWait } from '../lib/bottomBarsWait';
import { useStoreTransactions } from '../hooks/useStoreTransactions';
import ErrorBoundary from '../components/shared/ErrorBoundary';
import ReadOnlyPersonNotice from '../components/shared/ReadOnlyPersonNotice';
import NoActivePersonScreen from '../components/shared/NoActivePersonScreen';
import PausedLoginScreen from '../components/shared/PausedLoginScreen';
import { REFRESH_INDICATOR_SLOT_ID } from '../components/shared/RefreshIndicator';
import LockedRoutine from '../components/timed/LockedRoutine';
import ProgramReminders from '../components/programs/ProgramReminders';
import VoiceStarts from '../components/routines/VoiceStarts';
import WatchSync from '../components/watch/WatchSync';
import HealthSync from '../components/health/HealthSync';
import WidgetSync from '../components/widgets/WidgetSync';
import { isPillFlying, onPillFlight } from '../components/auth/pillIntoApp';
import WelcomeModal from '../components/onboarding/WelcomeModal';
import ProductTour from '../components/onboarding/ProductTour';
import { usePushRegistration } from '../hooks/usePushRegistration';
import { EARLY_ACCESS, hasEarlyAccess } from '../utils/earlyAccess';

// Screens a person switch keeps you on rather than taking you to the new person's last tab. A shared routine or
// program is nobody's yet: whoever is picked at the top is who it is added for.
const STAY_ON_PERSON_SWITCH = ['/app/check-ins', '/app/body-weight'];
const SHARED_PAGES = sharedRoutinePath(''); // and, under it, a program's
const staysOnPersonSwitch = (pathname) => STAY_ON_PERSON_SWITCH.includes(pathname) || pathname.startsWith(SHARED_PAGES);

export default function AppShell() {
  const { people, refreshPeople, account } = useAuth();
  const { activePersonId, selectPerson, lastTab, lastLogPath: lastLeftLog, lastLogAt, setLastTab, editingSession, doneEditingSession, restTimersByPerson, setRestTimer } =
    useAppState();
  const lastLogPath = logPathNow(lastLeftLog, lastLogAt);
  const { restTimers, startRestTimer, tour, startTour, onboardingDeferred, releaseOnboarding, exerciseSearchOpen } =
    useUI();
  const { selfPersonId, isMember, isPaused } = useAccountAccess();
  const play = useTimedPlay();
  const phone = usePhoneLayout();
  useLostEditNotice();
  // "Rest's up" while the app is in the background -- the App Store app only; a no-op on the web.
  useRestNotifications();
  // The workout's clock on the Lock Screen and in the Dynamic Island -- the App Store app only.
  useLiveActivity();
  // This device's push address, for the invitation to follow a family routine; a no-op on the web.
  usePushRegistration();
  // App Store purchases, renewals and Ask to Buy approvals that arrive with no purchase screen open,
  // and any whose confirmation never reached us; a no-op on the web.
  useStoreTransactions();
  const [showWelcome, setShowWelcome] = useState(false);
  const pillFlying = useSyncExternalStore(onPillFlight, isPillFlying);
  const accountId = account?.id;

  useEffect(installBottomBarsWait, []);

  // New-registrations-only, one-shot: the flag is armed at email confirmation
  // (AuthContext.confirmEmail / lib/onboardingPending.js), never by an ordinary login. Re-checked
  // whenever the active account changes, so a shared device switching between two households
  // shows each account's own first-run welcome exactly once, never the other's.
  useEffect(() => {
    // onboardingDeferred is set when a household registers via marketing's "Go Plus" and is routed
    // straight to /app/billing -- the tour must not interrupt a purchase. BillingTab releases it
    // once that decision resolves (paid, or "Start with Free", or simply leaving the screen), and
    // listing it as a dependency is what makes the modal appear at that moment with no further
    // plumbing. See UIContext for why the gate is in memory rather than persisted.
    if (onboardingDeferred) return;
    // The name pill is on its way up from the sign-up page (pillIntoApp.js), and one thing moves at a time.
    if (pillFlying) return;
    if (isOnboardingPending(accountId)) setShowWelcome(true);
  }, [accountId, onboardingDeferred, pillFlying]);


  function handleAcceptWelcome() {
    clearOnboardingPending(accountId);
    setShowWelcome(false);
    startTour();
  }

  function handleDismissWelcome() {
    clearOnboardingPending(accountId);
    setShowWelcome(false);
  }
  // Mirrors restTimers so the resume effect can ask "is this one already running?" without taking
  // the map as a dependency -- it changes identity every tick, which would re-run the effect once a
  // second for the whole rest period.
  const restTimersRef = useRef(restTimers);
  restTimersRef.current = restTimers;
  const location = useLocation();
  // null on a screen that renders its own <h1> -- see the <main> below.
  const screenTitle = screenTitleFor(location.pathname);
  // The routine builder (New / Edit routine and its Add exercises screen) is a full page, like the
  // Log search, and hides the chrome the same way (the class below). Only the add screen did until
  // the lower test pass (Dec 4), so a phone showed a few steps under the header, person bar, tabs and
  // workout bar. "← Routines" is the way out; with no person bar a person switch can't land here.
  // The timed routine player is one too (phase 4); its chevron is the way out.
  // So are the account menu's pages about the login (Profile, App settings...), so no name sits over them.
  const accountPage = isAccountPage(location.pathname);
  // A past workout being edited is a page of its own too: with the names and the tabs up it looked like logging a new
  // one, and a tap on either closed it (Nate, 2026-12-30).
  const editingPast = !!editingSession && isLogScreenPath(location.pathname);
  const searching = accountPage || editingPast || exerciseSearchOpen || !!builderRouteFromPath(location.pathname) || !!programBuilderFromPath(location.pathname) || isPlayPath(location.pathname);
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const prevPersonIdRef = useRef(activePersonId);
  const prevPathRef = useRef(location.pathname);
  const migratedRestTimerRef = useRef(false);

  usePutAwayOldRuns();

  // Proactively warms every person's logging-essentials data into the offline cache (not just
  // whichever person/tab is on screen), so a device hand-off mid-outage still has something to
  // render. See useOfflineCacheWarming.js for the full trigger list.
  useOfflineCacheWarming(people, { selfPersonId, activePersonId, isMember, programsOn: hasEarlyAccess(account, EARLY_ACCESS.PROGRAMS) });

  // Which person the app opens on when nothing is persisted for this login yet.
  //
  // WARNING: `isPrimary` is the HOUSEHOLD's primary person, not the viewer. For a member that is
  // somebody else, so their very first sign-in on a device -- which is every member's first
  // sign-in, and every one after the app-state re-key scoped that store per login -- landed them
  // on the owner's screen with every write control greyed out. The app read as broken before it
  // read as read-only.
  //
  // Their own person first, then the household's primary. Nothing changes for an owner: the
  // backfill points their membership at the primary person, and a membership without one (or a v1
  // snapshot, where useAccountAccess reports null) falls through to exactly the old expression.
  useEffect(() => {
    if (!activePersonId && people.length > 0) {
      const self =
        selfPersonId == null ? null : people.find((p) => String(p.id) === String(selfPersonId));
      const primary = self || people.find((p) => p.isPrimary) || people[0];
      selectPerson(primary.id);
    }
  }, [activePersonId, people, selectPerson, selfPersonId]);

  // One-time migration of the legacy per-device rest-timer localStorage flag to the account-side
  // preference, so anyone who'd turned it off before doesn't have it silently reset.
  useEffect(() => {
    if (migratedRestTimerRef.current || people.length === 0) return;
    migratedRestTimerRef.current = true;
    migrateLegacyRestTimerPrefs(people).then((changed) => {
      if (changed) refreshPeople();
    });
  }, [people, refreshPeople]);

  // Resume a rest timer that was running when the document died. UIContext is in-memory, so only
  // the persisted timestamp survives `swUpdate.js`'s silent post-deploy reload; recomputing elapsed
  // from it is also what makes the timer immune to iOS suspending interval callbacks while the
  // screen is locked. Mirrors ExerciseDetail's hold-timer resume exactly, including reading (not
  // tracking) the in-memory map so re-adopting can't fight the timer that was just started.
  //
  // A start already past the ceiling is DISCARDED, not restored: close the app on Friday, reopen on
  // Monday, and a naive resume computes three days of elapsed and lights the ring for a workout that
  // ended before the weekend. Clearing the persisted copy is what stops it being reconsidered on
  // every subsequent mount.
  //
  // EVERY person's timer, not just the active one's. Resuming only the active person is what a
  // reload used to do, and it blanked exactly the rings this feature exists for: the person holding
  // the device reads the bar, while the rings answer "is anyone ELSE ready to go". Their ring only
  // reappeared if you happened to switch to them, which restored their timer incidentally.
  useEffect(() => {
    for (const [key, persisted] of Object.entries(restTimersByPerson)) {
      const personId = Number(key);
      // Read, don't track -- re-adopting must not fight a timer that was just started.
      if (restTimersRef.current[personId]) continue;
      if (isRestTimerExpired(persisted.startedAt)) {
        setRestTimer({ personId });
        continue;
      }
      startRestTimer(personId, persisted.targetSeconds ?? DEFAULT_REST_TARGET_SECONDS, persisted.startedAt);
    }
  }, [restTimersByPerson, setRestTimer, startRestTimer]);

  // The deferral lifts once the household is no longer ON the billing screen. Keyed on the ROUTE
  // rather than BillingTab's unmount: StrictMode double-invokes effects (mount -> cleanup ->
  // mount), so an unmount cleanup fires while the screen is still up and lets the welcome modal
  // appear over the very decision it exists to protect. Route state is what is actually true at
  // any moment, so it cannot be fooled by a lifecycle replay.
  //
  // Covers every exit that isn't a payment -- "Start with Free", a tab tap, the back button --
  // with one condition rather than a handler on each. Paying releases it explicitly in BillingTab,
  // so the modal lands over the success screen instead of waiting for them to navigate away.
  //
  // A new account that signed up from a shared routine's link (Duet loop 2, C) holds it the same way
  // while it is on that routine (/app/shared/<code>): Add opens the copy, which is another route, so
  // the welcome lands after Add with no handler of its own.
  useEffect(() => {
    const held = location.pathname === '/app/billing' || location.pathname.startsWith('/app/shared/');
    if (onboardingDeferred && !held) releaseOnboarding();
  }, [location.pathname, onboardingDeferred, releaseOnboarding]);

  // A past workout being edited lasts only as long as the Log screens it was opened on. Every other way
  // out closes it: a tab, App settings, a link, and a reload (the first run here). Left open, Log came
  // back to the old day and the next set went into it (Duet, 2026-12-25). Switching person closes it in
  // the reducer.
  const shellOpenedRef = useRef(false);
  useLayoutEffect(() => {
    const opening = !shellOpenedRef.current;
    shellOpenedRef.current = true;
    if (!editingSession || (!opening && keepsPastWorkoutOpen(location))) return;
    doneEditingSession();
    // Asked on arriving somewhere, not when editing starts: Edit opens the editor a beat before Log.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [location.key]);

  // A relaunch reopens the exercise that was open. The App Store app always starts on /app/log
  // (and a Home Screen web app on its start URL), so a cold start there goes on to this person's
  // last Log screen, as the persisted selection used to. Once, on mount: any later arrival on the
  // Log page is a choice. Replace, so Back does not return to a Log page nobody saw.
  const relaunchRestoredRef = useRef(false);
  useEffect(() => {
    if (relaunchRestoredRef.current) return;
    relaunchRestoredRef.current = true;
    // Unless a past workout was being edited, just closed above: the exercise belonged to that day, and
    // still up it would quietly take today's sets. So a reload there goes to the Log page.
    if (editingSession) {
      if (exerciseIdFromPath(location.pathname) != null) navigate(LOG_PATH, { replace: true });
      return;
    }
    if (location.pathname === LOG_PATH && lastLogPath && lastLogPath !== LOG_PATH && isLogScreenPath(lastLogPath)) {
      navigate(lastLogPath, { replace: true });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- a cold start, once
  }, []);

  // Keep the active person's slice (`byPerson[id].lastTab`, and `lastLogPath` for a Log screen) in
  // sync with whichever tab they're on, so switching to someone else and back resumes on the same
  // tab too.
  // The Log tab's search screen is not a place to come back to (only a tap can raise its keyboard),
  // so it is remembered as the Log page.
  //
  // ⚠️ Only for a path this person is ON, never on the switch itself. A person switch re-runs this
  // with the PREVIOUS person's path still in the URL (the effect below then navigates to the new
  // person's lastTab), and recording it would file that path under the new person. lastTab was
  // corrected by the navigation that follows, but lastLogPath is not when the new person's last tab
  // is not a Log screen: their Log tab would open the other person's exercise.
  const recordedTabRef = useRef({ personId: activePersonId, pathname: location.pathname });
  useEffect(() => {
    const previous = recordedTabRef.current;
    recordedTabRef.current = { personId: activePersonId, pathname: location.pathname };
    const isSwitch = previous.personId != null && previous.personId !== activePersonId && previous.pathname === location.pathname;
    // Nor for an account page: nobody's, and the names are gone from it.
    if (!activePersonId || isSwitch || isAccountPage(location.pathname)) return;
    setLastTab(location.pathname === EXERCISE_SEARCH_PATH ? LOG_PATH : location.pathname);
  }, [location.pathname, activePersonId, setLastTab]);

  // Only navigate when the active person actually changes (not on the initial
  // auto-select above, which must never steal a directly-loaded/refreshed URL). Also the "switch
  // person" forced-reload trigger: a person switch is a natural pause point, checked against
  // whichever person is being LEFT (they're the one who might have a write still in flight) -- see
  // swUpdate.js/pendingWrites.js. A no-op when no update is pending.
  useEffect(() => {
    if (prevPersonIdRef.current && activePersonId && prevPersonIdRef.current !== activePersonId) {
      tryForceUpdate(queryClient, prevPersonIdRef.current);
      // A trainer going down the person bar on Check-ins is checking in on each client in turn, so
      // the screen stays and becomes the new person's last tab. Jumping to each person's own last
      // tab broke that walk (Pro test pass, 2026-12-05).
      if (staysOnPersonSwitch(location.pathname)) {
        setLastTab(location.pathname);
      } else {
        const path = pathOnSwitch(play, activePersonId, lastTab, lastLogPath);
        navigate(path, { state: { switchedTo: true } }); // useGoBack.js
        // Somebody with nothing open starts at the top of their Log page, where "Working out now" is: it kept the
        // last person's scroll, and on a small phone the card was above the screen. An exercise keeps the scroll,
        // so Log set stays under the thumb when two people take turns.
        if (path === LOG_PATH) window.scrollTo(0, 0);
      }
    }
    prevPersonIdRef.current = activePersonId;
    // location.pathname is read, not watched: this acts only when the person changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activePersonId, lastTab, navigate, queryClient]);

  // "Switch section" and "switch exercise" forced-reload trigger: location.pathname changes on a
  // tab change (Log/History/PRs/Routines/Trends/...) and, since an open exercise is a route
  // (/app/log/exercise/<id>), on opening, leaving or switching an exercise too. Switching exercise
  // is the riskiest of the automatic triggers -- logging a set and immediately moving to the next
  // exercise (mid-superset, mid-routine) is core, frequent usage -- which is exactly why
  // tryForceUpdate's in-flight-write guard exists: it skips applying if the just-logged set's write
  // hasn't reached a durable (paused-or-settled) state yet.
  useEffect(() => {
    if (prevPathRef.current !== location.pathname) {
      // Not while a past workout is open: the reload would close it under the person adding to it.
      if (!editingSession) tryForceUpdate(queryClient, activePersonId);
      prevPathRef.current = location.pathname;
    }
  }, [location.pathname, activePersonId, queryClient, editingSession]);

  // "Tab regains visibility" forced-reload trigger -- the moment someone returns to a backgrounded
  // tab (laptop wake, app-switch back) is a low-risk pause point, and often coincides with the
  // longest idle gap (so the most likely time an update has been sitting available for a while).
  useEffect(() => {
    function onVisibilityChange() {
      if (document.visibilityState === 'visible' && !editingSession) tryForceUpdate(queryClient, activePersonId);
    }
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => document.removeEventListener('visibilitychange', onVisibilityChange);
  }, [queryClient, activePersonId, editingSession]);

  // ⚠️ BEFORE the no-active-person check, and before any chrome. A paused login is refused on
  // every route, so rendering the normal app would draw a screen whose every control fails --
  // and it would do so while firing requests the server has already decided to refuse. It also
  // must not depend on `people`: that list comes from /me, which still answers, but a paused
  // member has no reason to wait on person selection to be told why nothing works.
  //
  // /me is the single authority for this (it keeps answering 200 while paused), so the client
  // never infers it from a failed request. Offline, it comes from the auth snapshot's last-known
  // value -- the only truth available, and the correct degradation.
  //
  // <Toast/> comes with it: the screen's Download button is a gated action whose only way to say
  // "that failed" or "that needs a connection" is a toast, and the normal render below (which
  // mounts the one Toast) never happens while paused.
  if (isPaused) {
    return (
      <>
        <PausedLoginScreen />
        <Toast />
      </>
    );
  }

  // NEVER `return null` here. That is a literally empty #root, which boot-watchdog.js reports as
  // "Huddle couldn't load" after seven seconds -- see NoActivePersonScreen for the full mechanism
  // and why the two cases behind "no active person" need different answers.
  if (!activePersonId) {
    return <NoActivePersonScreen people={people} />;
  }

  // See the chrome comment below. Read straight off `people` rather than held in state, so a
  // household that grows or shrinks re-lays-out on the same render as the pill row itself.
  const personBarSticks = phone || people.length >= 2;

  return (
    <div
      // While the Log tab's search screen is up, the chrome (header, person bar, tab bar, SessionBar)
      // is hidden by CSS so the search field is the top of the page. A class, not conditional
      // rendering: the chrome keeps its local state and tree position, and the sticky tab bar must
      // not be wrapped (a wrapper would become its sticky containing block). See index.css.
      className={`app-shell${searching ? ' app-shell--searching' : ''}`}
      style={{ minHeight: 'var(--viewport-min-height)', background: 'var(--color-bg)' }}
    >
      {/* The first thing a keyboard reaches, and invisible until it is focused. Without it,
          getting to the log form meant tabbing through the account menu, every person pill and
          all five tab links on every single screen. Targets the <main> below. */}
      <a href="#main-content" className="skip-link">
        Skip to main content
      </a>
      {/* Not on the timed player and its review, a full page sized to exactly one screen: banners
          above it pushed its controls and the review's Save below the fold (Duet run, Dec 8). It is
          the route, not connectivity, and nothing is hidden for long: they are back the moment the
          player is minimized or closed, and the player itself logs nothing. */}
      {!isPlayPath(location.pathname) && (
        <>
          <OfflineBanner />
          <ConnectionTroubleBanner />
          <UpdateAppBanner />
        </>
      )}
      {/* Only what is doing real work stays on screen. All three bars used to travel together as
          one sticky unit, which cost 218px portrait / 178px landscape of permanent chrome -- on an
          iPhone held sideways mid-set that is ~46% of the viewport spent on navigation. So:

            - The tab bar always sticks. It is the one thing that is navigation rather than
              context, and losing it off the top mid-workout was the original complaint that made
              all of this sticky in the first place (#151).
            - The person bar sticks only for a household of two or more, where it is a switcher.
              With one person it is a single always-active pill showing your own name, so it
              scrolls away like any other content.
            - The Huddle lockup never sticks. It is branding; the account menu it carries is not
              something you reach for between sets.

          On a phone (usePhoneLayout) the tabs are at the bottom instead: same place in this box,
          moved by CSS alone (index.css, "Phone chrome"). There is no logo row there, and the person
          bar always sticks, one person or five, because it is the whole top of the app: it carries
          the account button, and the refresh slot below hangs from it.

          Note the person bar MOVES between the two positions rather than toggling a CSS class.
          That keeps the sticky region a contiguous suffix of the chrome in both cases, so it stays
          one sticky box at top:0 -- no measured height for a second sticky element to offset
          against, and the refresh slot and hairline below stay anchored to the one box that is
          always stuck. Crossing 1->2 people therefore remounts PersonPillBar, which is fine: its
          only local state is `showAddPerson`, and the add flow that triggers the crossing calls
          onClose() itself (AddPersonModal.jsx). */}
      {!phone && <Header />}
      {!personBarSticks && <PersonPillBar />}
      <div className="app-chrome" ref={publishChromeHeight}>
        {personBarSticks && <PersonPillBar withAccount={phone} />}
        <TabsNav logPath={lastLogPath} />
        {/* The background-refresh bar's home. Empty until a tab's RefreshIndicator portals into
            it, and absolutely positioned on the chrome's bottom edge either way -- so a refetch
            starting and finishing cannot move a single pixel of the tab below. Rendering the slot
            here rather than per-tab is what lets it live in the one piece of the app that is
            always on screen; see RefreshIndicator.jsx. */}
        <div id={REFRESH_INDICATOR_SLOT_ID} className="refresh-indicator-slot" />
      </div>
      {/* Padding lives on .tab-panel in index.css, not here -- an inline `padding`
          shorthand would override the class's top value. */}
      {/* A real <main>, not a div. axe's landmark-one-main flagged the whole app: there was no
          main landmark anywhere, so a screen reader had nothing to jump to and six regions of
          content sat outside any landmark at all. The class stays, so the CSS and the e2e specs
          that measure `.tab-panel` are untouched.

          The <h1> is visually hidden and names the screen. It is the app's ONLY h1 outside the
          Handbook -- every other screen title is a styled div -- so without it a screen reader
          landed on a new screen with no announcement of which one. Keyed on the route so the five
          tabs and the six account-menu screens all resolve, from one derivation rather than eleven
          separate headings that could drift.

          `screenTitleFor` returns null for a screen that draws its own <h1> (today only the
          Handbook), and then this renders NOTHING. Rendering it unconditionally put a hidden
          "Huddle Handbook" heading immediately above the visible one -- announced twice, and a
          strict-mode violation for the two Handbook e2e specs. The account-menu screens show theirs
          (PageTitle.jsx), so there it is only the browser tab's name. */}
      {/* tabIndex -1: focusable from script but never a Tab stop, so the skip link and a dialog
          whose opener has gone (Modal.jsx) can move focus here. */}
      <main className="tab-panel" id="main-content" tabIndex={-1} style={{ margin: '0 auto' }}>
        {screenTitle && !showsItsTitle(location.pathname) ? <h1 className="sr-only">{screenTitle}</h1> : null}
        {/* The browser tab and the screen reader's page name, from the same derivation as the h1
            (React 19 hoists <title> into <head>; index.html's "Huddle" is the fallback). A screen
            with its own heading names its own title too (HelpTab). */}
        {screenTitle ? <title>{`${screenTitle} · Huddle`}</title> : null}
        {/* Mounted once here rather than on each tab, so a member looking at someone else's data
            gets the same explanation on every screen and no tab can forget it. Renders null for
            an owner, and for a member looking at their own data. Not on an account page, which shows
            nobody's workouts. */}
        {!accountPage && <ReadOnlyPersonNotice />}
        {/* Scoped to the tab panel, not the whole shell, so a crashing tab leaves the header,
            person pills and tab nav usable -- the person can switch away and keep working
            instead of losing the app. `resetKey` (not `key`) clears a previous tab's error on
            navigation without remounting the subtree every time -- see ErrorBoundary.jsx. */}
        <ErrorBoundary resetKey={location.pathname}>
          <Outlet />
        </ErrorBoundary>
      </main>

      <SessionBar />
      {/* "Hey Siri, start Upper Push in Huddle", in the iPhone and iPad app; nothing on the web. */}
      <VoiceStarts />
      <WatchSync />
      {/* Finished workouts to Apple Health, for whoever turned it on; nothing on the web. */}
      <HealthSync />
      {/* The "This week" widget, in the iPhone and iPad app; nothing on the web. */}
      <WidgetSync />
      {/* Training days' reminders, in the iPhone and iPad app; nothing on the web. */}
      <ProgramReminders />
      {/* Keeps the Lock Screen card moving through a routine on a locked iPhone; nothing on the web. */}
      <LockedRoutine />
      <Toast />
      <PRCelebration />
      <ConfirmDialog />
      {/* Conditional AT THE CALL SITE, unlike Toast/PRCelebration/ConfirmDialog (which mount
          unconditionally and self-guard) -- ProductTour mounts two catalog hooks of its own (see
          its header comment), and gating here is what keeps them alive for only the life of an
          actual tour instead of becoming a permanent observer History/PRs/Trends never asked
          for. */}
      {showWelcome && <WelcomeModal name={ownName(people, selfPersonId)} onAccept={handleAcceptWelcome} onDismiss={handleDismissWelcome} />}
      {tour && <ProductTour />}
    </div>
  );
}

// Who just registered: the login's own person, else the household's first.
function ownName(people, selfPersonId) {
  const self = selfPersonId == null ? null : people.find((p) => String(p.id) === String(selfPersonId));
  return (self ?? people.find((p) => p.isPrimary) ?? people[0])?.name?.trim();
}

// Publishes the sticky chrome's real height on the root element as --app-chrome-height, which
// --sticky-chrome-clearance (index.css) is built from: everything scrolled to under the chrome --
// History's jump, the Handbook's anchors, Billing's and Trends' anchors, a focused field the app
// reveals -- lands just below it. That value used to be a fixed 132px guess, and with two or more
// people the chrome is ~141px, so what was scrolled to (and its orange focus border) was left under
// the tab bar. The height depends on the household size and the safe-area insets, so it is
// measured, never guessed.
// Module scope keeps the callback ref's identity stable (React 19 runs the returned cleanup when
// the node goes); without ResizeObserver (jsdom) the CSS fallback stands.
function publishChromeHeight(el) {
  if (!el || typeof ResizeObserver === 'undefined') return undefined;
  const root = document.documentElement;
  const publish = () => root.style.setProperty('--app-chrome-height', `${el.offsetHeight}px`);
  publish();
  const observer = new ResizeObserver(publish);
  observer.observe(el);
  return () => {
    observer.disconnect();
    root.style.removeProperty('--app-chrome-height');
  };
}
