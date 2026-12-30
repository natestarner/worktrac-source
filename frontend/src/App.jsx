import { useEffect } from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';
import { onlineManager } from '@tanstack/react-query';
import { PersistQueryClientProvider } from '@tanstack/react-query-persist-client';
import { queryClient, persistOptions, flushOutbox, saveScreensNow } from './lib/queryClient';
import { attachOutboxPersistence, restoreOutbox } from './lib/outboxPersistence';
import { showQueuedChanges } from './lib/offlineSetEdits';
// Side-effect import: applies a manually-pinned offline mode (see offlineMode.js) at module load,
// before the persist provider or any query/mutation fires -- so a device that was pinned offline
// stays pinned across a reload instead of racing the boot sequence back online for a moment.
import './lib/offlineMode';
import { loadExerciseIdMap } from './lib/exerciseIdMap';
import { loadSetIdMap } from './lib/setIdMap';
import { AuthProvider } from './context/AuthContext';
import { AppStateProvider } from './context/AppStateContext';
import { UIProvider } from './context/UIContext';
import LoginPage from './routes/LoginPage';
import WelcomePage from './routes/WelcomePage';
import RegisterPage from './routes/RegisterPage';
import ConfirmEmailPage from './routes/ConfirmEmailPage';
import ForgotPasswordPage from './routes/ForgotPasswordPage';
import ResetPasswordPage from './routes/ResetPasswordPage';
import JoinPage from './routes/JoinPage';
import SecureAccountPage from './routes/SecureAccountPage';
import ConnectPage from './routes/ConnectPage';
import CheckoutCompletePage from './routes/CheckoutCompletePage';
import BillingDonePage from './routes/BillingDonePage';
// Local development only: routed behind `import.meta.env.DEV` below, so a production or native
// build never references it and Rollup drops the module.
import DevLoginPage from './routes/DevLoginPage';
import ProtectedRoute from './routes/ProtectedRoute';
import AdminRoute from './routes/AdminRoute';
import AppShell from './routes/AppShell';
import { TimedPlayProvider } from './context/TimedPlayContext';
import FollowPage from './components/timed/FollowPage';
import TimedPlayer from './components/timed/TimedPlayer';
import ServiceWorkerUpdater from './components/shared/ServiceWorkerUpdater';
import AppLinkRouter from './components/shared/AppLinkRouter';
import FocusedFieldKeeper from './components/shared/FocusedFieldKeeper';
import ErrorBoundary from './components/shared/ErrorBoundary';
import CriticalErrorFallback from './components/shared/CriticalErrorFallback';
import LogTab from './components/log/LogTab';
import HistoryTab from './components/history/HistoryTab';
import PRsTab from './components/prs/PRsTab';
import RoutinesTab from './components/routines/RoutinesTab';
import RoutineBuilder from './components/routines/RoutineBuilder';
import DoItAgainPage from './components/routines/DoItAgainPage';
import RoutinePage from './components/routines/RoutinePage';
import ProgramBuilder from './components/programs/ProgramBuilder';
import ProgramPage from './components/programs/ProgramPage';
import SharedRoutinePage from './components/routines/SharedRoutinePage';
import SharedProgramPage from './components/programs/SharedProgramPage';
import TrendsTab from './components/trends/TrendsTab';
import TrendsExercisePage from './components/trends/TrendsExercisePage';
import TrendsRoutinePage from './components/trends/TrendsRoutinePage';
import AppSettingsTab from './components/settings/AppSettingsTab';
import ProfileTab from './components/profile/ProfileTab';
import RosterTab from './components/roster/RosterTab';
import CheckInsTab from './components/checkins/CheckInsTab';
import BodyWeightPage from './components/bodyweight/BodyWeightPage';
import FamilyPage from './components/family/FamilyPage';
import ContactTab from './components/contact/ContactTab';
// Eagerly imported like every other route. React.lazy would trim ~6KB gzipped and add the app's
// only Suspense boundary plus a second route-loading mechanism -- and in an app whose whole point
// is working with no signal, a route that has to fetch a chunk is a worse failure shape than one
// that doesn't. See the header comment in HelpTab.jsx.
import BillingTab from './components/billing/BillingTab';
import RoleGate from './components/shared/RoleGate';
import HelpTab from './components/help/HelpTab';
import PageViewBeacon from './components/shared/PageViewBeacon';
import AdminShell from './routes/admin/AdminShell';
import AdminOverview from './routes/admin/AdminOverview';
import AdminAccounts from './routes/admin/AdminAccounts';
import AdminPeople from './routes/admin/AdminPeople';
import AdminLogins from './routes/admin/AdminLogins';
import AdminPages from './routes/admin/AdminPages';
import AdminErrors from './routes/admin/AdminErrors';
import AdminPending from './routes/admin/AdminPending';
import AdminActivity from './routes/admin/AdminActivity';
import AdminContact from './routes/admin/AdminContact';
import AdminExercises from './routes/admin/AdminExercises';
import AdminVideos from './routes/admin/AdminVideos';
import AdminExplore from './routes/admin/AdminExplore';

// Until then there is nothing worth saving, and saving it would replace what is stored.
let screensAreBack = false;

async function bringBackOutbox() {
  screensAreBack = true;
  await Promise.all([loadExerciseIdMap(), loadSetIdMap()]);
  await restoreOutbox(queryClient);
  showQueuedChanges(queryClient);
  // Read again, however recent: a set that saved as the app closed is on the server and not in these.
  queryClient.invalidateQueries({ queryKey: ['session-sets'] });
  flushOutbox();
}

export default function App() {
  useEffect(() => {
    // Start capturing queued writes to the durable outbox, and replay them the moment connectivity
    // returns. (Boot-time restore+flush happens in the persist provider's onSuccess below, after
    // the query cache -- and thus the optimistic rows -- has been rehydrated.)
    const detach = attachOutboxPersistence(queryClient);
    // No `if (online)` here -- flushOutbox self-gates on connectivity (and on the auth token).
    const unsubscribeOnline = onlineManager.subscribe(() => flushOutbox());
    // A write stuck in a terminal error (exhausted retries, or a stale-session 4xx) has nothing left
    // to resume on its own -- it only gets re-dispatched by flushOutbox, which normally fires on the
    // next online transition. Regaining tab visibility while already online (background -> resume,
    // no offline/online edge to trigger the subscription above) is a second natural moment to retry,
    // so a write doesn't sit silently stuck until the next explicit reconnect or login.
    function onVisible() {
      if (document.visibilityState === 'visible') flushOutbox();
      else onAway();
    }
    function onAway() {
      if (screensAreBack) saveScreensNow();
    }
    window.addEventListener('pagehide', onAway);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      detach();
      unsubscribeOnline();
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('pagehide', onAway);
    };
  }, []);

  return (
    // BOOT boundary -- outermost, above the providers. The other two boundaries (the one around
    // <Routes> below, and AppShell's around the tab panel) both sit INSIDE AuthProvider /
    // AppStateProvider / UIProvider, so a throw while any of those restores persisted state was
    // uncontained and blanked the screen. That is the one outcome .claude/rules/resilience.md
    // forbids outright, and axis D (state restored from an earlier world) is exactly where this
    // class of throw comes from: a slice predating a schema change, a cache entry that survived
    // one, an identity snapshot from an older build.
    //
    // It presents as "the app paints, then goes white" -- the shell renders, hydration throws a
    // beat later, and React unmounts the whole tree with nothing above it to catch.
    //
    // Safe to wrap everything because the fallback depends on NOTHING it is protecting: it is a
    // class component with no hooks or context, and CriticalErrorFallback (see its own header for
    // why "Try again" alone isn't enough here) imports no context either. So it still renders when
    // every provider below has thrown.
    //
    // Deliberately NO `resetKey` here, unlike AppShell's. resetKey would need useLocation() in
    // this component, which re-renders the entire provider tree on every navigation -- a real cost
    // paid on every route change to reset an error that is not route-scoped in the first place.
    //
    // The diagnostic payoff matters as much as the screen: componentDidCatch stashes the error via
    // lib/lastClientError.js, so after recovering, Contact Us offers it in "What gets sent". A boot
    // throw previously reached us in no form whatsoever.
    <ErrorBoundary
      fallback={({ retry }) => <CriticalErrorFallback title="Huddle couldn’t finish starting up" retry={retry} />}
    >
    <PersistQueryClientProvider
      client={queryClient}
      persistOptions={persistOptions}
      onSuccess={async () => {
        // The query cache (optimistic rows included) has just been restored. Bring back the temp->real
        // exercise AND set id maps and any queued writes -- for whichever account was last known to
        // own the outbox (see outboxPersistence.js's getOutboxScope; this runs before AuthContext
        // has even confirmed identity, so it relies on that synchronous localStorage pointer, not
        // React state) -- then, if online, replay them; if offline, they stay queued and the
        // onlineManager subscription above flushes them on reconnect. Both id maps load first so a
        // set logged against an offline-created exercise, or an edit queued against a not-yet-synced
        // set, can resolve on replay.
        //
        // "First" is SEQUENTIAL, and it has to be. These were one Promise.all, which ran the maps
        // concurrently with the restore -- so a restored dependent write could reach
        // requireResolvedExerciseId/requireResolvedSetId before the mapping it needs had loaded off
        // disk. That was survivable only because an unresolved temp id retried forever and the map
        // won the race on a later attempt. It is not survivable now: a dependent whose create is
        // absent from the cache is treated as terminally undeliverable (see queryClient.js), and a
        // create that already SUCCEEDED is absent by definition -- successes are never persisted.
        // Losing that race would therefore fail a write that has a perfectly good mapping sitting
        // in IndexedDB. Awaiting the maps first removes the race rather than relying on retries to
        // paper over it.
        await bringBackOutbox();
      }}
      // The saved screens couldn't be read. The queued writes are stored apart and still come back.
      onError={bringBackOutbox}
    >
      <AuthProvider>
        <AppStateProvider>
          <UIProvider>
            <ServiceWorkerUpdater />
            <AppLinkRouter />
            <PageViewBeacon />
            <FocusedFieldKeeper />
            {/* Last-resort boundary. AppShell has a tighter one around the tab panel that keeps
                navigation alive; this one only catches a throw outside any tab -- the shell
                itself (Header, PersonPillBar, SessionBar and AppShell's own effects are NOT
                covered by the tab boundary, only <Outlet/> is), or an unauthenticated route.
                Same CriticalErrorFallback as the boot boundary, not the generic default: by the
                time something up here has thrown, the person is in the same "is any of this
                still working" position either way. */}
            <ErrorBoundary
              fallback={({ retry }) => <CriticalErrorFallback title="Huddle ran into a problem" retry={retry} />}
            >
            <Routes>
            <Route path="/" element={<Navigate to="/app/log" replace />} />
            {/* What "/" shows on a device nobody has signed in on (ProtectedRoute). */}
            <Route path="/welcome" element={<WelcomePage />} />
            <Route path="/login" element={<LoginPage />} />
            <Route path="/register" element={<RegisterPage />} />
            <Route path="/confirm-email" element={<ConfirmEmailPage />} />
            <Route path="/forgot-password" element={<ForgotPasswordPage />} />
            <Route path="/reset-password" element={<ResetPasswordPage />} />
            {/* Where an invite email lands. Unauthenticated: acquiring a session is the point. */}
            <Route path="/join" element={<JoinPage />} />
            {/* Where the "This wasn't me" button in an email-change notice lands. Unauthenticated:
                whoever changed the email holds the session, and the owner of the old address has none. */}
            <Route path="/secure-account" element={<SecureAccountPage />} />
            {/* Where an AI app sends someone to connect Huddle. Unauthenticated: it sends a
                signed-out person to sign in first, then back here (lib/afterSignIn.js). */}
            <Route path="/connect" element={<ConnectPage />} />
            {/* A routine someone shared by link (Duet loop 2). Public: signed out it shows the routine
                with Sign up / Sign in, which come back here; signed in it opens /app/shared/:code. */}
            <Route path="/r/:code" element={<SharedRoutinePage />} />
            {/* A program shared by link: the same two doors. */}
            <Route path="/p/:code" element={<SharedProgramPage />} />
            {/* Where Stripe's hosted checkout (the App Store app's US purchase) lands the BROWSER. */}
            <Route path="/checkout-complete" element={<CheckoutCompletePage />} />
            <Route path="/billing-done" element={<BillingDonePage />} />
            {import.meta.env.DEV && <Route path="/dev-login" element={<DevLoginPage />} />}
            <Route element={<ProtectedRoute />}>
              {/* The timed routine player's run is the shell's: inside the router (it navigates) and
                  around every tab, since the playing bar and the Log screen both read it. */}
              <Route
                path="/app"
                element={
                  <TimedPlayProvider>
                    <AppShell />
                  </TimedPlayProvider>
                }
              >
                <Route index element={<Navigate to="log" replace />} />
                <Route path="log" element={<LogTab />} />
                {/* The Log tab's exercise search screen. The SAME element as `log`, so switching
                    between the two keeps LogTab mounted; the route exists so Back closes the
                    search (components/log/searchRoute.js). */}
                <Route path="log/search" element={<LogTab />} />
                {/* An open exercise is a route of its own, so Back is the browser's
                    (components/log/useExerciseScreen.js). Same element: LogTab stays mounted. */}
                <Route path="log/exercise/:exerciseId" element={<LogTab />} />
                <Route path="history" element={<HistoryTab />} />
                <Route path="prs" element={<PRsTab />} />
                <Route path="routines" element={<RoutinesTab />} />
                {/* The routine builder is a page, not a dialog (components/routines/routineRoutes.js):
                    building and editing, each with its own Add exercises screen at /add. */}
                <Route path="routines/new" element={<RoutineBuilder />} />
                <Route path="routines/new/add" element={<RoutineBuilder />} />
                <Route path="routines/:routineId/edit" element={<RoutineBuilder />} />
                <Route path="routines/:routineId/edit/add" element={<RoutineBuilder />} />
                {/* One page at two addresses, so the tab it was opened from stays the one lit. */}
                <Route path="routines/:routineId/report" element={<TrendsRoutinePage />} />
                <Route path="trends/routine/:routineId" element={<TrendsRoutinePage />} />
                {/* A routine's own page (the routines list hand-off): read from the routine list this
                    device holds, so it opens offline and after a reload. */}
                <Route path="routines/:routineId" element={<RoutinePage />} />
                {/* A program's page (components/programs/programRoutes.js). */}
                <Route path="routines/program/:programId" element={<ProgramPage />} />
                {/* Making and editing one: one page across all four, as the routine builder is. */}
                <Route path="routines/program/new" element={<ProgramBuilder />} />
                <Route path="routines/program/new/add" element={<ProgramBuilder />} />
                <Route path="routines/program/:programId/edit" element={<ProgramBuilder />} />
                <Route path="routines/program/:programId/edit/add" element={<ProgramBuilder />} />
                {/* "Do it again": the last workout, as the routine Start makes of it (the Log page's shelf). */}
                <Route path="log/again/:sessionId" element={<DoItAgainPage />} />
                {/* A shared routine inside the app: a /r/ link once signed in, and Explore's cards. */}
                <Route path="shared/:code" element={<SharedRoutinePage inApp />} />
                <Route path="shared/program/:code" element={<SharedProgramPage inApp />} />
                <Route path="play" element={<TimedPlayer />} />
                {/* Following a family routine on your own phone (phase 6): an invitation's push or
                    email, and a routine's Join, open the player in step from here. */}
                <Route path="follow/:groupKey" element={<FollowPage />} />
                <Route path="trends" element={<TrendsTab />} />
                <Route path="trends/exercise/:exerciseId" element={<TrendsExercisePage />} />
                <Route path="settings" element={<AppSettingsTab />} />
                {/* A setting's own page (Duet loop 5, N14). */}
                <Route path="settings/:section" element={<AppSettingsTab />} />
                <Route path="profile" element={<ProfileTab />} />
                {/* Eagerly imported like every other route -- see frontend-core.md on why this app
                    has no React.lazy: a route that must fetch a chunk is a worse failure shape
                    than one that cannot, even when the chunk is precached. */}
                <Route path="roster" element={<RoleGate who="staff"><RosterTab /></RoleGate>} />
                <Route path="check-ins" element={<CheckInsTab />} />
                <Route path="body-weight" element={<BodyWeightPage />} />
                <Route path="family" element={<FamilyPage />} />
                <Route path="billing" element={<RoleGate who="owner"><BillingTab /></RoleGate>} />
                <Route path="help" element={<HelpTab />} />
                <Route path="contact" element={<ContactTab />} />
              </Route>
            </Route>
            <Route element={<AdminRoute />}>
              <Route path="/admin" element={<AdminShell />}>
                <Route index element={<AdminOverview />} />
                <Route path="accounts" element={<AdminAccounts />} />
                <Route path="people" element={<AdminPeople />} />
                <Route path="logins" element={<AdminLogins />} />
                <Route path="pages" element={<AdminPages />} />
                <Route path="errors" element={<AdminErrors />} />
                <Route path="pending" element={<AdminPending />} />
                <Route path="activity" element={<AdminActivity />} />
                <Route path="contact" element={<AdminContact />} />
                <Route path="exercises" element={<AdminExercises />} />
                <Route path="videos" element={<AdminVideos />} />
                <Route path="explore" element={<AdminExplore />} />
              </Route>
            </Route>
              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
            </ErrorBoundary>
          </UIProvider>
        </AppStateProvider>
      </AuthProvider>
    </PersistQueryClientProvider>
    </ErrorBoundary>
  );
}
