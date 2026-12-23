import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { loadTypeOf } from '../../utils/exerciseLoad';
import SectionLabel from '../shared/SectionLabel';
import { useLocation, useNavigate, useNavigationType } from 'react-router-dom';
import { useExerciseScreen } from './useExerciseScreen';
import ExerciseSearchScreen from './ExerciseSearchScreen';
import { EXERCISE_SEARCH_PATH, LOG_PATH, keptSearchState } from './searchRoute';
import { queryClient, refreshHistoryForEveryone, isUnsyncedWrite, CREATE_EXERCISE_MUTATION_KEY } from '../../lib/queryClient';
import { buildHistoryPrFlags } from '../../utils/historyPrFlags';
import { useAppState } from '../../context/AppStateContext';
import { useUI } from '../../context/UIContext';
import { useExercises } from '../../hooks/useExercises';
import { usePersonExercises } from '../../hooks/usePersonExercises';
import { useTags } from '../../hooks/useTags';
import { useRoutines } from '../../hooks/useRoutines';
import { useLiveSession } from '../../hooks/useLiveSession';
import { useHistory } from '../../hooks/useHistory';
import { useAccountAccess } from '../../hooks/useAccountAccess';
import { useSessionEntries } from '../../hooks/useSessionEntries';
import { isTempExerciseId, resolveExerciseId } from '../../lib/exerciseIdMap';
import { formatTime } from '../../utils/datetime';
import { progressOfRun, routineQuestion } from '../../utils/routineProgress';
import { isTimedRoutine, restAfter } from '../../utils/timedSteps';
import ExercisePicker from './ExercisePicker';
import ExerciseDetail from './ExerciseDetail';
import SessionSummary from './SessionSummary';
import PastSessionTimes from './PastSessionTimes';
import AddEditExerciseModal from '../settings/AddEditExerciseModal';
import { useRoutineStart } from '../routines/useRoutineStart';
import { useJoinableGroups } from '../routines/useJoinableGroups';
import { useAuth } from '../../context/AuthContext';
import { EARLY_ACCESS, hasEarlyAccess } from '../../utils/earlyAccess';
import BackLink, { ForwardLink } from '../shared/BackLink';
import Button from '../shared/Button';
import IconButton from '../shared/IconButton';
import { IconCheck, IconClose } from '../shared/icons';
import Card from '../shared/Card';
import { NEW_ROUTINE_PATH } from '../routines/routineRoutes';
import { isDraftDirty } from '../routines/routineDraft';
import { exerciseMuscles } from '../../utils/muscles';
import { exerciseVideo } from '../../utils/exerciseVideo';
import { useTimedPlay } from '../../context/TimedPlayContext';
import { markStepSaved } from '../../utils/timedReview';
import { viewOf } from '../../utils/timedPlay';
import { useOpenRoutinePage, useRestoreListScroll } from '../routines/routinePageNav';

function routineBannerDismissKey(personId) {
  return `workout-tracker-routine-banner-dismissed-${personId}`;
}

// One stable empty list: the picker memoizes nothing on it, but a fresh [] per render is the shape
// frontend-core.md warns about.
const NO_ROUTINES = Object.freeze([]);

export default function LogTab() {
  const navigate = useNavigate();
  // The past-session frame's field holding a time that can't be saved, or null (PastSessionTimes).
  const timesProblemRef = useRef(null);
  const noteTimesProblem = useCallback((element) => {
    timesProblemRef.current = element;
  }, []);
  const { setEndSheet, endSheet } = useUI();
  const { canWritePerson } = useAccountAccess();
  const {
    activePersonId,
    activeRoutineId,
    routineIndex,
    routineLoggedSteps,
    routineRun,
    editingSession,
    jumpToRoutineIndex,
    nextExerciseInRoutine,
    endRoutine,
    recordRoutineStepLogged,
    forgetRoutineStepsLogged,
    doneEditingSession,
    updateEditingSession,
    clearVolumePrCelebrated,
    routineDraft,
  } = useAppState();

  const {
    exercises: personExercises,
    loading: personExercisesLoading,
    refetch: refetchPersonExercises,
  } = usePersonExercises(activePersonId);
  const { tags, refetch: refetchTags } = useTags();
  // The full catalog powers search and lets us resolve a search-selected exercise that isn't
  // in the person's list yet.
  const { exercises: catalog, loading: catalogLoading, unavailable: catalogUnavailable, refetch: refetchCatalog } = useExercises();
  const {
    routines,
    loading: routinesLoading,
    unavailable: routinesUnavailable,
    isFetching: routinesFetching,
    fetchedAfterMount: routinesFetchedAfterMount,
  } = useRoutines(activePersonId);
  const canWriteActive = canWritePerson(activePersonId);
  // A family routine running on someone else's phone that this person could join: Join above "Start a
  // routine", as on the Routines tab (Duet, 2026-12-18, F4). Asked only where there is a family routine
  // in this person's list to join, so a household without one polls nothing from the Log page.
  const { account } = useAuth();
  const joinableGroups = useJoinableGroups({
    enabled: hasEarlyAccess(account, EARLY_ACCESS.FAMILY_ROUTINES) && canWriteActive && routines.some((r) => r.family === true),
    personId: activePersonId,
  });
  // Which exercise is open is the URL (/app/log/exercise/<id>); every open, switch and close goes
  // through this hook, so Back is the browser's own (useExerciseScreen.js).
  const { exerciseId: selectedExerciseId, openExercise, switchExercise, closeExercise, leaveDeletedExercise } =
    useExerciseScreen();
  const { session: liveSession, refetch: refetchLiveSession } = useLiveSession(activePersonId);
  const activeSessionId = editingSession?.id || liveSession?.id || null;
  // A provisional offline liveSession ({ id: null }, seeded in ExerciseDetail.jsx while genuinely
  // offline) has no server id to key history on, but it IS an active session -- the summary list
  // below must still show for it, sourced from pending mutations instead (see useSessionEntries).
  const hasActiveSession = !!editingSession || !!liveSession;
  // Fetched only once there is a server session to show, but READ from the person's cache always:
  // sessionPrFlags below folds the live workout against every earlier one, and a workout that has
  // not synced yet (no id -- the whole of an offline stretch) must still be measured against the
  // history already warmed. Keying on a null person here used to hide that cache entirely, so an
  // offline workout's records were compared against nothing.
  const {
    history,
    loading: historyLoading,
    refetch: refetchHistory,
  } = useHistory(activePersonId, { fetch: !!activeSessionId });
  const [addExerciseName, setAddExerciseName] = useState(null); // null = closed; string = create modal prefilled with this name
  const [routineBannerDismissed, setRoutineBannerDismissed] = useState(false);
  const routinePillRefs = useRef({});

  // ---- The exercise search screen (ExerciseSearchScreen.jsx) ------------------------------------
  // Opened by the Log page's search "field" (a button), it replaces the page until Cancel, Back or
  // a choice. The page stays MOUNTED underneath (hidden), so lists stay expanded and the
  // past-session frame keeps its tree position (log-screen.md). The full story of why it is a
  // screen: docs/architecture/exercise-search-history.md.
  //
  // State is UIContext's `exerciseSearchOpen`, because it must change synchronously inside the tap
  // (see openSearch) and AppShell hides its chrome off the same value. The route
  // (EXERCISE_SEARCH_PATH) FOLLOWS the state, only so the browser's Back closes the screen.
  const { exerciseSearchOpen: searchOpen, setExerciseSearchOpen } = useUI();
  const location = useLocation();
  // A routine card on the picker opens the routine's page; Back comes back to the same place here
  // (routinePageNav.js).
  const openRoutinePage = useOpenRoutinePage('log');
  useRestoreListScroll(routines.length > 0);
  const onSearchRoute = location.pathname === EXERCISE_SEARCH_PATH;
  const searchFieldRef = useRef(null);
  // Where the Log page was scrolled when the search opened, so Cancel lands back there.
  const pageScrollRef = useRef(0);
  const restoreScrollRef = useRef(false);
  // Set once the route has reached the search path after an open: from then on, leaving that path
  // (Back) is what closes the screen.
  const searchRouteReachedRef = useRef(false);
  // Set when openSearch pushed the search entry onto the history: Cancel then pops it. Not the same
  // as "reached": the push happens at once, the route renders after the tap handler returns.
  const searchEntryPushedRef = useRef(false);
  // What is typed on the screen, as the screen reports it (ExerciseSearchScreen's `onTermChange`), so a
  // choice can keep it in the search's history entry for the way back.
  const searchTermRef = useRef('');
  // Results being reopened by Back ({ term, scrollY }), handed to the screen as it mounts; null for a
  // search opened by a tap, which always starts empty.
  const [keptSearch, setKeptSearch] = useState(null);

  // The tap. Everything that matters happens synchronously, inside the click, in this order:
  //   0. the route is pushed, while the page is still where the person left it: the browser saves an
  //      entry's scroll at the push, so its own Back restore puts the Log page back there on
  //      Cancel/Back. Pushed last (until 2026-11-30) it saved 0, the scrollTo below, and restored
  //      that over the app's own restore (1.5 test pass: Cancel always left the page at the top);
  //   1. the screen renders (flushSync) -- with the chrome hidden, so the field is at the top;
  //   2. the page is scrolled to the top, where the screen now is;
  //   3. the screen's field is focused. Inside a click handler that is a user gesture, so iOS
  //      raises the keyboard; and the field is already where it will stay, so neither Safari nor
  //      the App Store app's window resize has anything to chase.
  function openSearch() {
    if (searchOpen) return;
    pageScrollRef.current = window.scrollY;
    searchTermRef.current = '';
    searchRouteReachedRef.current = false;
    navigate(EXERCISE_SEARCH_PATH);
    searchEntryPushedRef.current = true;
    flushSync(() => {
      setKeptSearch(null);
      setExerciseSearchOpen(true);
    });
    window.scrollTo(0, 0);
    searchFieldRef.current?.focus({ preventScroll: true });
    // One line of evidence for Maestro flow 09 and Safari's Web Inspector: the field must have the
    // focus at the end of the tap, or iOS raises no keyboard.
    console.info(`[search] screen open, field focused ${document.activeElement === searchFieldRef.current}`);
  }

  // Close without navigating (the route is handled by the caller). `restoreScroll`: put the Log
  // page back where it was (Cancel, Back) rather than at the top (a choice, which opens an exercise).
  function closeSearch({ restoreScroll }) {
    restoreScrollRef.current = restoreScroll;
    searchRouteReachedRef.current = false;
    searchEntryPushedRef.current = false;
    setExerciseSearchOpen(false);
  }

  // Cancel (and Escape) = Back: the search entry is popped, and Back's own handling (below) closes
  // the screen. With no entry pushed there is nothing to pop, so it closes directly. What was typed
  // goes with the screen (ExerciseSearchScreen's own state): Cancel means "never mind".
  function cancelSearch() {
    searchFieldRef.current?.blur();
    if (searchEntryPushedRef.current) navigate(-1);
    else closeSearch({ restoreScroll: true });
  }

  // Choosing an exercise (or creating one) leaves the search for that exercise's screen, and Back
  // from the exercise comes back to these results (Nate, 2026-11-29: "clicking back should take you
  // back to the screen which you came from"). So the search's own entry is first REPLACED with what
  // the screen was showing (keptSearchState: the term and the scroll), and the exercise's route is
  // pushed on top of it. Back pops to the search entry, and the route effect below reopens it.
  function leaveSearchForExercise(exerciseId) {
    // Read before closeSearch clears it: the entry exists from the push, whether or not the route
    // has rendered yet. The scroll too: the screen is still the page until closeSearch renders.
    const onSearchEntry = searchEntryPushedRef.current || onSearchRoute;
    const kept = keptSearchState(searchTermRef.current, window.scrollY);
    closeSearch({ restoreScroll: false });
    if (!onSearchEntry) {
      openExercise(exerciseId);
      return;
    }
    navigate(EXERCISE_SEARCH_PATH, { replace: true, state: kept });
    openExercise(exerciseId);
  }

  const navigationType = useNavigationType();

  // The route following the state, both ways:
  //   - arriving on the search path marks it reached;
  //   - leaving it while the screen is open (Back, or Cancel's navigate(-1)) closes the screen;
  //   - arriving on a search entry that kept its results (Back from an exercise chosen there, or a
  //     reload on it) reopens them as they were, without the keyboard: there was no tap to raise it,
  //     and none is needed to read a list. Not on the replace leaveSearchForExercise makes, which
  //     is not a move back to it;
  //   - being ON it with the screen closed and nothing kept (a restored lastTab, a deep link) goes
  //     back to the Log page: only a tap can raise the keyboard, so an empty search never opens by
  //     itself.
  useEffect(() => {
    if (onSearchRoute) {
      if (searchOpen) searchRouteReachedRef.current = true;
      else if (typeof location.state?.searchTerm !== 'string') navigate(LOG_PATH, { replace: true });
      else if (navigationType === 'POP') reopenSearch(location.state);
      return;
    }
    if (searchOpen && searchRouteReachedRef.current) closeSearch({ restoreScroll: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only the route's moves matter here
  }, [onSearchRoute]);

  // Back onto the kept results. The entry is the current one and the Log page's is below it, so
  // Cancel and Back pop to the Log page exactly as after a tap.
  function reopenSearch({ searchTerm, scrollY }) {
    searchTermRef.current = searchTerm;
    setKeptSearch({ term: searchTerm, scrollY: typeof scrollY === 'number' ? scrollY : 0 });
    searchRouteReachedRef.current = true;
    searchEntryPushedRef.current = true;
    setExerciseSearchOpen(true);
  }

  // Back in a browser, straight from the history. The route above can miss it: React Router renders
  // a navigation after the event that caused it, so a Back pressed before the search route has rendered leaves the
  // route at /app/log throughout -- it never "left" anything, and the screen stayed up with the URL
  // already back on the Log page (WebKit e2e, 2026-11-26). popstate fires for every Back, whatever
  // has rendered. (MemoryRouter has no popstate; the route effect covers it there.)
  useEffect(() => {
    if (!searchOpen) return undefined;
    function onPopState() {
      if (window.location.pathname !== EXERCISE_SEARCH_PATH) closeSearch({ restoreScroll: true });
    }
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- closeSearch only touches refs and a setter
  }, [searchOpen]);

  // Back on the Log page after Cancel/Back: where it was. Layout effect, so the first frame the page
  // is visible is already at its old position.
  useLayoutEffect(() => {
    if (searchOpen || !restoreScrollRef.current) return;
    restoreScrollRef.current = false;
    window.scrollTo(0, pageScrollRef.current);
  }, [searchOpen]);

  // The screen never outlives the Log tab: leaving it some other way (a tab tap is not possible
  // while the chrome is hidden, but a deep link or the tour can navigate) must not leave the chrome
  // hidden on the next screen.
  useEffect(() => () => setExerciseSearchOpen(false), [setExerciseSearchOpen]);

  const activeRoutine = activeRoutineId ? routines.find((r) => r.id === activeRoutineId) : null;
  // A timed routine in the player (phase 4) is the player's: its card, pills and Target line are the
  // player and the playing bar, so this screen draws none of them. A set logged here meanwhile still
  // joins the run, at the step the player is on when it is for that step's exercise.
  const timedPlay = useTimedPlay();
  const inPlayer = timedPlay.includes(activePersonId) && timedPlay.run?.key != null && routineRun?.key != null;
  // The player has let go of the run (its review was just saved) and the routine's end question is
  // up for this person: the routine is over, whatever they choose, so its old step card would only
  // show "1 of 3" behind the question (Duet, Dec 16).
  const routineSavedInPlayer = !!endSheet?.routine?.saved && String(endSheet.personId) === String(activePersonId);
  // A reload within a second of a create landing restores lists saved before it (the query cache is
  // written at most once a second), while the URL already names the real id. They may still hold the
  // exercise under its temp id, so a row whose temp id resolves to the open one is it, handed on under
  // the real id. Memoized, or that rewritten row would be a new object every render (#651).
  const selectedExercise = useMemo(() => {
    if (!selectedExerciseId) return null;
    const lists = [personExercises, catalog];
    for (const list of lists) {
      const row = list.find((e) => e.id === selectedExerciseId);
      if (row) return row;
    }
    for (const list of lists) {
      const row = list.find((e) => resolveExerciseId(e.id) === selectedExerciseId);
      if (row) return { ...row, id: selectedExerciseId };
    }
    return null;
  }, [selectedExerciseId, personExercises, catalog]);

  // Or the restored lists predate the exercise altogether. They look fresh, so nothing would fetch them
  // for up to a minute and the Log page stood in for the exercise: fetch both, once per exercise.
  // Never while a create is waiting to sync: its row lives only in these lists and a fetch would drop
  // it (offline-internals.md). That create refreshes them itself when it lands.
  const listsLoaded = !personExercisesLoading && !catalogLoading && !catalogUnavailable;
  const lookedForExerciseRef = useRef(null);
  useEffect(() => {
    if (!selectedExerciseId || selectedExercise || !listsLoaded || isTempExerciseId(selectedExerciseId)) return;
    if (lookedForExerciseRef.current === selectedExerciseId) return;
    const createWaiting = queryClient
      .getMutationCache()
      .findAll({ mutationKey: CREATE_EXERCISE_MUTATION_KEY })
      .some((m) => isUnsyncedWrite({ status: m.state.status, errorStatus: m.state.error?.status }));
    if (createWaiting) return;
    lookedForExerciseRef.current = selectedExerciseId;
    refetchPersonExercises();
    refetchCatalog();
  }, [selectedExerciseId, selectedExercise, listsLoaded, refetchPersonExercises, refetchCatalog]);
  const serverSessionEntries = activeSessionId ? history.find((s) => s.id === activeSessionId)?.entries ?? [] : [];
  // The live workout's entries leave out sets still queued from a workout already ended (liveOnly):
  // offline neither workout has a server id, so the next one counted them -- a routine started again
  // came up with every step ticked and the last workout's sets in it (Duet run, Dec 8). A past
  // workout being edited keeps everything, as before.
  const sessionEntries = useSessionEntries({
    personId: activePersonId,
    serverEntries: serverSessionEntries,
    exercises: catalog,
    liveOnly: !editingSession,
  });

  // Which routine steps are done / skipped, and where "Next exercise" goes -- see
  // utils/routineProgress.js. sessionEntries already includes still-queued sets, so a step logged
  // with no signal turns green at once, by the same path as online.
  const progress = activeRoutine ? progressOfRun(activeRoutine, routineIndex, routineLoggedSteps, sessionEntries) : null;

  // Record marks for the workout in progress, from the SAME fold History uses -- so an exercise
  // row in "Session exercises" and the same row on History cannot disagree about which records
  // fell. `sessionEntries` already merges still-queued writes off the MutationCache, and the fold
  // keys an unsynced session under LIVE_SESSION_FLAG_KEY, so this works with no signal by one code
  // path. Deliberately not a connectivity branch: nothing here reads useOnlineStatus.
  const sessionPrFlags = useMemo(
    () =>
      buildHistoryPrFlags(history, {
        liveSession: { id: activeSessionId, startedAt: liveSession?.startedAt, entries: sessionEntries },
      }),
    [history, activeSessionId, liveSession?.startedAt, sessionEntries],
  );

  useEffect(() => {
    if (activeSessionId && !selectedExerciseId) refetchHistory();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeSessionId, selectedExerciseId]);

  // Reconcile a persisted "in a routine" against reality: if the routine was deleted (on this or
  // another device) since it was last active, drop the stale routine state rather than showing an
  // empty routine banner.
  //
  // Trustworthiness of `routines` for this DESTRUCTIVE decision cannot come from
  // `routinesLoading`/`isFetching` -- both read as "settled" (false) in states where `routines` is
  // NOT trustworthy: (a) right after a reload, before `activePersonId` itself has resolved, the
  // query is simply `enabled: false` -- neither loading nor fetching, `data` still `undefined` ->
  // `routines` defaults to `[]`, indistinguishable from "genuinely empty and settled"; (b) once
  // enabled, the query-cache persister is throttled (writes at most once/second, see
  // queryClient.js's `queryPersister`), so a reload shortly after creating a routine can restore a
  // STALE snapshot that predates it -- `isLoading` is already false because `data` isn't
  // `undefined`, it's just wrong.
  //
  // It cannot come from `dataUpdatedAt` either, which is what this gate used to read and is why it
  // is being replaced. That timestamp SURVIVES the persist/hydrate round trip, so a restored entry
  // reports itself freshly fetched -- the exact axis-D trap in
  // docs/incidents/2026-08-08-restored-cache-looks-fresh.md. The gate only ever held because
  // `routinesFetching` happened to already be true by the time this effect first ran: AppShell
  // (and with it useOfflineCacheWarming's boot warm) mounted a frame BEFORE LogTab, since
  // ProtectedRoute let <Outlet/> through early. That was an accident of render ordering, and
  // closing the empty-#root hole in that gate removed it -- at which point this effect ended a
  // live routine on every reload, from a restored list that predated it
  // (docs/incidents/2026-09-02-cold-backend-login-strands-the-device.md).
  //
  // `isFetchedAfterMount` is the signal that actually answers the question: it counts fetches
  // completed since THIS observer mounted, so hydrated data reads false until the network confirms
  // it. It also fixes the same bug offline, where the old gate would fire on a restored list that
  // could not possibly be revalidated (a paused query reports `isFetching: false`). Not ending a
  // routine whose deletion we cannot confirm is the correct degradation; the next online mount
  // reconciles it. `!routinesFetching` still guards against acting on data about to be superseded.
  useEffect(() => {
    if (!routinesFetchedAfterMount || routinesFetching) return;
    if (activeRoutineId && !routines.some((r) => r.id === activeRoutineId)) {
      endRoutine();
    }
  }, [routinesFetchedAfterMount, routinesFetching, activeRoutineId, routines, endRoutine]);

  // Returning to the picker refreshes the person's list so a just-logged exercise (or a
  // favorite/tag change made on the detail screen) shows up.
  useEffect(() => {
    if (!selectedExerciseId) refetchPersonExercises();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedExerciseId]);

  // The "create a routine" nudge banner's dismissal is a permanent-per-person preference,
  // not in-progress UI state, so it's kept in localStorage (not AppStateContext/UIContext)
  // and re-read whenever the active person changes.
  useEffect(() => {
    setRoutineBannerDismissed(localStorage.getItem(routineBannerDismissKey(activePersonId)) === 'true');
  }, [activePersonId]);

  function dismissRoutineBanner() {
    localStorage.setItem(routineBannerDismissKey(activePersonId), 'true');
    setRoutineBannerDismissed(true);
  }

  async function refreshPersonalization() {
    // History too, and for EVERY person: this is also how ConfigureExerciseModal reports a rename,
    // and History carries each entry's exercise name for everyone who logged it. Not awaited --
    // History is not what this screen is waiting on -- and cheap when nothing changed, since the
    // sync then sends fingerprints and gets nothing back. The app's own client, as for the outbox
    // subscription below.
    refreshHistoryForEveryone(queryClient);
    await Promise.all([refetchPersonExercises(), refetchTags(), refetchCatalog()]);
  }

  // When an exercise created offline finally syncs, its temp id is replaced by the real server id.
  // If the active person is still viewing that temp exercise, migrate the selection to the real id so
  // the screen seamlessly picks up the synced exercise (and its now server-backed sets) instead of
  // falling back to the picker when the temp row disappears from the refreshed catalog. Subscribes to
  // the app's singleton mutation cache (the outbox lives there), so no query-context dependency here.
  useEffect(() => {
    // Catch-up before subscribing: the subscription below only ever sees mappings recorded from
    // NOW on, and a create can sync while this component is unmounted -- another tab, or during
    // boot before this effect runs -- so a temp selection restored from persisted state may
    // already have a real id waiting in the map. Resolving the OPEN id here rather than in the
    // `selectedExercise` lookup above is deliberate: the map is a mutable module singleton that
    // triggers no re-render, so reading it during render would paint a stale answer. (The lookup
    // resolves the ROWS' ids, for an open id that is already real, whose mapping came first.)
    if (isTempExerciseId(selectedExerciseId)) {
      const resolved = resolveExerciseId(selectedExerciseId);
      if (resolved !== selectedExerciseId) switchExercise(resolved);
    }
    return queryClient.getMutationCache().subscribe((event) => {
      const mutation = event?.mutation;
      if (!mutation || mutation.options.mutationKey?.[0] !== CREATE_EXERCISE_MUTATION_KEY[0]) return;
      if (mutation.state.status !== 'success') return;
      const tempId = mutation.state.variables?.tempId;
      const realId = mutation.state.data?.id;
      if (tempId && realId && selectedExerciseId === tempId) {
        switchExercise(realId);
      }
    });
  }, [queryClient, selectedExerciseId, switchExercise]);

  // Select the new exercise SYNCHRONOUSLY, off the optimistic row the modal just wrote. There is
  // deliberately no refetch here, and re-adding one is the bug:
  //
  //   - It is redundant. insertOptimisticExercise (AddEditExerciseModal) has already written the
  //     new exercise into BOTH queryKeys.exercises() and queryKeys.personExercises(), so it is
  //     selectable and searchable immediately; and CREATE_EXERCISE's onSettled (queryClient.js)
  //     invalidates those same two keys once the server confirms -- the only moment a refetch can
  //     actually return the real row.
  //   - It is destructive. Awaiting an invalidation of the very keys holding the optimistic row
  //     evicts that row milliseconds before this line names it, so selectedExercise resolves to
  //     null and the person lands back on the picker. See the cache-warming table in
  //     .claude/rules/offline-internals.md ("refetching deletes it from the picker mid-flight") --
  //     same invariant, different call site -- and
  //     docs/incidents/2026-08-19-exercise-create-navigation-lost-online.md.
  //
  // Staying synchronous is also what makes this behave identically in every connectivity mode: the
  // await only ever resolved instantly while paused offline, which is why the bug was online-only
  // and why it hung for the full retry backoff under lie-fi.
  function handleExerciseCreated(created) {
    setAddExerciseName(null);
    if (!created?.id) return;
    if (searchOpen) leaveSearchForExercise(created.id);
    else openExercise(created.id);
  }

  // The routine prompt's Start: the one start every routine goes through, which asks "Who's doing
  // this?" first for a family routine (phase 2b, routines/useRoutineStart.jsx).
  const { startRoutine: handleStartRoutine, whoSheet } = useRoutineStart();

  // A routine step's exercise. Stepping replaces the exercise screen rather than adding to it, so
  // Back leaves the routine instead of walking back through its steps (the pills are how you move
  // between steps); from the Log page (a pill, or Next, with no exercise open) it opens one.
  function showRoutineStep(exerciseId) {
    if (exerciseId == null) return;
    if (selectedExerciseId != null) switchExercise(exerciseId);
    else openExercise(exerciseId);
  }

  // Keep the current exercise's pill visible in the horizontally-scrolling strip as the
  // routine advances -- with enough exercises in a routine, "Next exercise" would otherwise
  // move the current pill off-screen with nothing scrolling it back into view.
  useEffect(() => {
    const pill = routinePillRefs.current[routineIndex];
    // jsdom (unit tests) doesn't implement scrollIntoView -- guard rather than skip the effect
    // entirely so real browsers still get it.
    if (pill?.scrollIntoView) pill.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });
  }, [routineIndex, activeRoutineId]);

  // "Finish routine" (Next with nothing left ahead) and "End routine" open the SAME question --
  // the end-workout sheet in its routine form, rendered by SessionBar (EndWorkoutSheet's
  // RoutineActions). Both used to end the routine on the spot with a toast, which said nothing
  // about the workout carrying on: people finished a routine and left the session open for hours.
  // "3 of 5 done · 1 skipped" is utils/routineProgress.js#routineQuestion, which the session bar's
  // End workout during a routine asks through too (useRoutineQuestion).
  function askToEndRoutine() {
    setEndSheet({ personId: activePersonId, ended: false, routine: routineQuestion(activeRoutine, progress) });
  }

  function handleNextExercise() {
    if (!activeRoutine) return;
    if (progress.nextIndex == null) {
      askToEndRoutine();
      return;
    }
    nextExerciseInRoutine(progress.nextIndex);
    showRoutineStep(activeRoutine.exercises[progress.nextIndex]?.exerciseId);
  }

  // Marks the current step as logged -- but only when the set is for the current step's exercise.
  // A set logged off-script from the picker leaves routineIndex where it was, and must not be
  // credited to a step it has nothing to do with.
  function handleSetLogged(logged) {
    if (inPlayer) {
      // A set logged here while the player runs this person's routine is that step's set: the review
      // shows it as saved and never logs it a second time (phase 5).
      const index = playerStepIndexFor(timedPlay.run, logged?.exerciseId);
      if (index != null && logged?.routineRun?.key) {
        // What was logged rides along, so the review's sheet can show it ("Saved during the workout").
        const set = {
          tempId: logged.tempId,
          weight: logged.weight,
          reps: logged.reps,
          durationSeconds: logged.durationSeconds ?? null,
          unit: logged.unit,
        };
        timedPlay.replace((run) => run && markStepSaved(run, index, activePersonId, set));
      }
      return;
    }
    if (activeRoutine?.exercises[routineIndex]?.exerciseId === selectedExercise?.id) {
      recordRoutineStepLogged(routineIndex);
    }
  }

  // Bailing out of a routine partway through asks the same question as finishing it. It was a bare
  // END_ROUTINE plus a toast, on the grounds that a dialog taxes every deliberate use of an action
  // with nothing to undo. What changed that (Nate, 2026-12-03) is that the dialog now offers a real
  // choice -- end the workout too, or keep training -- rather than "are you sure?". "End routine
  // only" is still END_ROUTINE, which leaves the open exercise alone.
  function handleEndRoutine() {
    if (!activeRoutine) return;
    askToEndRoutine();
  }

  return (
    <div>
      {/* The Log page. Hidden, never unmounted, while the search screen is up: lists keep their
          expanded state and the past-session frame keeps its tree position (log-screen.md). */}
      <div hidden={searchOpen || undefined}>
      {/* On the Log landing only, never over an exercise or its sheets (Duet loop 5, N29). */}
      {!selectedExerciseId && !routinesLoading && routines.length === 0 && !routineBannerDismissed && (
        <div
          style={{
            background: 'var(--color-surface)',
            border: '1px solid var(--color-border)',
            borderRadius: 'var(--radius-lg)',
            padding: 'var(--space-3) var(--space-5)',
            marginBottom: 'var(--space-4)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 'var(--space-3)',
          }}
        >
          {routinesUnavailable ? (
            // Never loaded on this device and no way to load them now: "create a routine" would
            // say there are none (resilience.md's register).
            <div style={{ fontSize: 'var(--text-sm)' }}>Routines need a connection the first time.</div>
          ) : (
          <div style={{ fontSize: 'var(--text-sm)' }}>
            For faster exercise logging,{' '}
            {/* Was a bare <span onClick>: not focusable, not keyboard-operable and
                announced as plain text. A real button with the link styling instead. */}
            <button
              onClick={() => navigate(NEW_ROUTINE_PATH)}
              className="pressable"
              style={{
                background: 'none',
                border: 'none',
                padding: 0,
                font: 'inherit',
                color: 'var(--color-accent-text)',
                fontWeight: 'var(--weight-semibold)',
                textDecoration: 'underline',
                cursor: 'pointer',
              }}
            >
              create a routine
            </button>
            .
          </div>
          )}
          <IconButton onClick={dismissRoutineBanner} label="Dismiss" icon={IconClose} size={16} />
        </div>
      )}

      {/* While adding to or editing a PAST session, everything below is framed, with the date/time
          card as the frame's header -- so a backfill can't be mistaken for a live workout even
          after the header has scrolled away. The wrapper and body are ALWAYS rendered, only their
          classes change: toggling a wrapper element in and out would change the tree position of
          ExercisePicker/ExerciseDetail below and remount them, dropping their local state. */}
      <section
        className={editingSession ? 'past-session-frame' : undefined}
        aria-labelledby={editingSession ? 'past-session-frame-title' : undefined}
      >
        {editingSession && (
          <div className="past-session-frame__header">
            <div className="past-session-frame__title-row">
              {/* "Adding/editing", not "Editing": "Log a past workout" lands here with a brand-new,
                  empty session, where nothing is being edited yet. */}
              <SectionLabel id="past-session-frame-title" className="past-session-frame__title">
                Adding/editing past session
              </SectionLabel>
              <button
                className="past-session-frame__done pressable"
                onClick={() => {
                  // A typed time that can't be saved stays on screen with its reason; leaving now
                  // would throw it away (PastSessionTimes). Back to the field instead.
                  if (timesProblemRef.current?.isConnected) {
                    timesProblemRef.current.focus();
                    return;
                  }
                  // Back to History AT this workout (HistoryTab's historyRevealSessionId), not at
                  // its top with only the newest page drawn.
                  const sessionId = editingSession.id;
                  doneEditingSession();
                  navigate('/app/history', { state: { historyRevealSessionId: sessionId } });
                }}
              >
                Done
              </button>
            </div>
            <PastSessionTimes
              session={editingSession}
              personId={activePersonId}
              onSaved={updateEditingSession}
              onProblem={noteTimesProblem}
            />
          </div>
        )}

        <div className={editingSession ? 'past-session-frame__body' : undefined}>
          {/* A timed routine waiting for its review (phase 5): it is never saved without the person,
              and only one waits at a time (useRoutineStart refuses another timed start). Shown on the
              Log page of everyone in it; Review opens the player's review. */}
          {timedPlay.inReview && timedPlay.includes(activePersonId) && !editingSession && (
            <Card as="section" size="dense" className="routine-draft-card" aria-label="Routine to review">
              <div className="routine-draft-text">
                <div className="routine-draft-label">
                  Unsaved routine from {formatTime(new Date(timedPlay.run.startedAt).toISOString())}
                </div>
                <div className="routine-draft-name">{timedPlay.run.routineName ?? 'Routine'}</div>
              </div>
              <div className="routine-draft-actions">
                <Button size="sm" onClick={timedPlay.openPlayer}>
                  Review
                </Button>
              </div>
            </Card>
          )}
          {/* The "Session in progress" card used to render HERE, above everything else in the tab. It
              mounted the instant a set was logged (at onMutate, so in every connectivity mode) and cost
              ~66px in flow, shoving the primary "Log set" button down out from under the thumb that had
              just pressed it. It now lives in SessionBar -- fixed bottom chrome, mounted app-wide, which
              reserves its own space rather than displacing anything. The past-session header
              above stays in flow deliberately: that one is a form, not a status. */}

          {/* Above the routine card, not inside ExerciseDetail below it: these two links are how you
              leave this screen, so they lead it, and a routine's card is part of the screen they
              leave. With no routine running, this lands in the same place it always did.
              "← Log", not "← All exercises" (Nate, 2026-11-29): it goes to the Log page, and "All
              exercises" is the search screen's A-Z list, a different place. It always opens the Log
              page (useExerciseScreen's closeExercise), so Back from there returns to this exercise.
              The arrow stays a text entity, like the stepper's +/-, and is part of "← Log"'s
              accessible name, which e2e specs select by. The history link's visible label is short
              so the pair fits one line down to a 320px phone at --text-base; its aria-label keeps
              "View exercise history for <name>", which still contains the visible words (voice
              control needs that) and is what e2e selects by. It deep-links into History filtered to
              this exercise; fromLog:true is what makes History show its "Back to {exercise}" link,
              and its "Back to" steps back to this exercise's own route, so it lands on this exact screen. */}
          {selectedExercise && (
            <BackLink
              onClick={closeExercise}
              aside={
                <ForwardLink
                  aria-label={`View exercise history for ${selectedExercise.name}`}
                  onClick={() =>
                    navigate('/app/history', {
                      state: {
                        historyExerciseFilter: {
                          exerciseId: selectedExercise.id,
                          exerciseName: selectedExercise.name,
                          fromLog: true,
                        },
                      },
                    })
                  }
                >
                  Exercise history &rarr;
                </ForwardLink>
              }
            >
              &larr; Log
            </BackLink>
          )}

          {activeRoutine && !inPlayer && !routineSavedInPlayer && (
            <Card size="dense" style={{ marginBottom: 16 }}>
              {/* "End routine" lives up here, in the one piece of chrome that's on screen for the
                  whole life of a routine (this card renders above BOTH the picker and the exercise
                  screen). Before it, the only exit was "Finish routine" below -- which appears solely
                  on the last step, and only while an exercise is open -- so leaving a routine early
                  meant scrubbing the pill strip to its end and tapping in. Muted rather than the
                  `ghost` variant's accent text: it sits beside the accent-coloured "n of m" counter,
                  and two accent items in one row blur into each other. */}
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 'var(--space-2)', marginBottom: 12 }}>
                <SectionLabel>
                  {activeRoutine.name}
                </SectionLabel>
                <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)' }}>
                  <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--color-accent-text)' }}>
                    {Math.min(routineIndex + 1, activeRoutine.exercises.length)} of {activeRoutine.exercises.length}
                  </div>
                  {/* The negative block margin keeps the 40px touch target while stopping it from
                      becoming the ROW's height. This is a row of small text -- an 12px uppercase
                      label and a 13px counter -- and .btn-sm's min-height was defining it at 40px,
                      so the label rode centred with 11px of dead space above it. Added to the card's
                      own 16px that read as 28px of gap above the label and looked unfinished.
                      Nothing paints here to look cramped: .btn-ghost has no hover background, so the
                      overflowing target is invisible, and .card sets no overflow, so the focus ring
                      is not clipped. Same trade, and the same -px shape, as Modal.jsx's close button. */}
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={handleEndRoutine}
                    style={{ color: 'var(--color-muted)', marginTop: -10, marginBottom: -10 }}
                  >
                    End routine
                  </Button>
                </div>
              </div>
              {/* .hscroll, not an inline overflowX: this strip gets a deliberately thick, always-
                  visible scrollbar so it can be scrubbed mid-workout. See index.css. */}
              <div className="hscroll" data-testid="routine-pills" style={{ display: 'flex', gap: 'var(--space-2)' }}>
                {/* Green means a set was logged at that step, not that it is behind you -- see
                    utils/routineProgress.js. A step passed over with nothing logged gets a dashed
                    outline instead, so a skip reads as a skip. The check mark and the aria-label's
                    status carry the same meaning without relying on colour. Every pill has a 1px
                    border (transparent unless skipped) so changing state never changes its size. */}
                {activeRoutine.exercises.map((rc, idx) => {
                  const isCurrent = idx === routineIndex;
                  const isDone = progress.done[idx];
                  const isSkipped = progress.skipped[idx];
                  return (
                    <button
                      key={`${rc.exerciseId}-${idx}`}
                      ref={(el) => {
                        routinePillRefs.current[idx] = el;
                      }}
                      onClick={() => {
                        jumpToRoutineIndex(idx);
                        showRoutineStep(activeRoutine.exercises[idx]?.exerciseId);
                      }}
                      aria-current={isCurrent ? 'step' : undefined}
                      aria-label={isDone ? `${rc.exerciseName}, done` : isSkipped ? `${rc.exerciseName}, skipped` : undefined}
                      style={{
                        flexShrink: 0,
                        display: 'flex',
                        alignItems: 'center',
                        gap: 'var(--space-1)',
                        padding: '8px 13px',
                        borderRadius: 'var(--radius-md)',
                        border: isSkipped ? '1px dashed var(--color-faint)' : '1px solid transparent',
                        fontSize: 13,
                        fontWeight: 700,
                        cursor: 'pointer',
                        background: isCurrent ? 'var(--color-accent)' : isDone ? 'var(--color-success-bg)' : 'var(--color-subtle-bg)',
                        color: isCurrent ? '#fff' : isDone ? 'var(--color-success)' : 'var(--color-muted)',
                      }}
                    >
                      {isDone && <IconCheck size={14} />}
                      {rc.exerciseName}
                    </button>
                  );
                })}
              </div>

              {/* Not gated on `selectedExercise`. That condition was carried over verbatim in #64 when
                  this button moved up here out of ExerciseDetail (which only ever renders WITH an
                  exercise open), so it was incidental rather than a decision -- and it meant backing
                  out to the picker mid-routine hid the only way to advance. The label stays honest on
                  both screens: from the picker, "Next exercise" advances a step and opens it. */}
              {/* The design system's `dark` variant, which it keeps for routine progress: the same
                  look this hand-built copy had, plus the primitive's focus, press and disabled
                  states. */}
              <Button onClick={handleNextExercise} variant="dark" fullWidth style={{ marginTop: 'var(--space-3)' }}>
                {progress.nextIndex == null ? 'Finish routine' : 'Next exercise'}
              </Button>
            </Card>
          )}

          {hasActiveSession && !selectedExercise && (
            <SessionSummary
              entries={sessionEntries}
              prFlags={sessionPrFlags}
              loading={activeSessionId ? historyLoading : false}
              sessionId={activeSessionId}
              // Load-bearing: the durable DELETE_SET write's reconcileSetChange invalidates
              // history/prs/summary/trends by personId. Without it those invalidations target
              // `undefined`, nothing refetches, and a removed exercise stays on screen forever even
              // though its sets were really deleted server-side.
              personId={activePersonId}
              onSelectExercise={(id) => openExercise(id)}
              onChanged={(removedExerciseId) => {
                // See PERSON_DEFAULTS.volumePrCelebrated: removing an entry's sets lowers that
                // exercise's session-volume record, so the latch holding the last celebrated value
                // has to be re-armed or it suppresses every later record below it.
                if (removedExerciseId != null) clearVolumePrCelebrated(removedExerciseId);
                // Removing an exercise from the session is saying it wasn't done, so its routine
                // steps stop reading as done -- see utils/routineProgress.js for why this is explicit.
                if (removedExerciseId != null && activeRoutine) {
                  forgetRoutineStepsLogged(
                    activeRoutine.exercises
                      .map((e, idx) => (e.exerciseId === removedExerciseId ? idx : -1))
                      .filter((idx) => idx >= 0),
                  );
                }
                refetchHistory();
              }}
            />
          )}

          {!selectedExercise && (
            <ExercisePicker
              // Remount on person switch, for the same reason ExerciseDetail below carries this key:
              // the picker holds local "I expanded this section" state, and unlike ExerciseDetail it
              // is NOT unmounted by a person switch on its own (AppShell just navigates to that
              // person's lastTab, which is usually this one). Without the key, one person's expanded
              // Favorites list would be showing on the next person's screen.
              key={activePersonId}
              personExercises={personExercises}
              // Starting a routine is the front door to a write for this person, so a login that may
              // only look at them is offered none -- as on Routines, where Start is ReadOnlyWrapped
              // (Duet run, Dec 8: a member started a sibling's routine that could log nothing).
              routines={canWriteActive ? routines : NO_ROUTINES}
              // Starting a routine runs its SAVED version, so one with unsaved edits says so.
              unsavedRoutineId={isDraftDirty(routineDraft) ? routineDraft.routineId : null}
              loading={personExercisesLoading}
              catalog={catalog}
              catalogLoading={catalogLoading}
              onSelectExercise={(id) => openExercise(id)}
              onAddExercise={(term) => setAddExerciseName((term || '').trim())}
              onOpenSearch={openSearch}
              onStartRoutine={handleStartRoutine}
              onOpenRoutine={openRoutinePage}
              hasActiveRoutine={!!activeRoutine}
              joinableGroups={joinableGroups}
              personId={activePersonId}
            />
          )}

          {selectedExercise && (
            <ExerciseDetail
              // Remount on person switch so no local component state (keypad, editing-set, just-added
              // highlight) can bleed from one person to the next -- the per-person isolation guarantee.
              key={activePersonId}
              exercise={selectedExercise}
              // Muscles live on the catalog row, not the person's picker row selectedExercise usually
              // is. Looked up by id; anything missing them answers empty lists (utils/muscles.js).
              muscles={exerciseMuscles(catalog.find((e) => e.id === selectedExercise.id) ?? selectedExercise)}
              // So is the load type (utils/exerciseLoad.js): how the weight box is labelled, and how
              // a first set asks for its weight. Unknown reads as 'external'.
              loadType={loadTypeOf(catalog.find((e) => e.id === selectedExercise.id) ?? selectedExercise)}
              // The how-to video lives on the catalog row too (library exercises only).
              video={exerciseVideo(catalog.find((e) => e.id === selectedExercise.id) ?? selectedExercise)}
              // And the picture beside the name (utils/exerciseImage.js).
              imageKey={(catalog.find((e) => e.id === selectedExercise.id) ?? selectedExercise).imageKey ?? null}
              personId={activePersonId}
              tags={tags}
              onPersonalizationChanged={refreshPersonalization}
              editingSessionId={editingSession?.id || null}
              liveSession={liveSession}
              refetchLiveSession={refetchLiveSession}
              onBack={leaveDeletedExercise}
              // What the trainer prescribed for THIS position in the routine being followed.
              //
              // ⚠️ Read by routineIndex, not by exercise id. The same exercise can legitimately appear
              // twice in one routine at different numbers (a top set and a back-off set), and matching
              // by id would show the first one's target at both positions -- which is worse than
              // showing none, because it is confidently wrong.
              //
              // Null whenever no routine is running, which is most of the time.
              prescribed={inPlayer ? null : (activeRoutine?.exercises?.[routineIndex] ?? null)}
              // A timed routine's step also shows its time, the rest after it and its step note on the
              // Target line (phase 3). The rest is as it is RUN: none after the last step.
              prescribedTimed={isTimedRoutine(activeRoutine)}
              prescribedRestSeconds={
                activeRoutine
                  ? restAfter(
                      activeRoutine.exercises?.[routineIndex],
                      routineIndex,
                      activeRoutine.exercises?.length ?? 0,
                      activeRoutine.exercises?.[routineIndex + 1],
                    )
                  : 0
              }
              // The run this set joins (phase 1d). The step only when the set is for the current
              // step's exercise -- an off-script set is in the run but at no step, the same rule
              // handleSetLogged applies to the pills.
              routineRun={
                routineRun?.key && activeRoutineId != null && !editingSession
                  ? {
                      ...routineRun,
                      stepId: inPlayer
                        ? playerStepIdFor(timedPlay.run, selectedExercise.id)
                        : activeRoutine?.exercises?.[routineIndex]?.exerciseId === selectedExercise.id
                          ? (activeRoutine.exercises[routineIndex].id ?? null)
                          : null,
                    }
                  : null
              }
              onSetLogged={handleSetLogged}
            />
          )}
        </div>
      </section>
      </div>

      {searchOpen && (
        <ExerciseSearchScreen
          fieldRef={searchFieldRef}
          catalog={catalog}
          // The screen lists the LIBRARY, so it waits for the library, not the person's own list:
          // the library often lands a beat later, and until then the screen said "No exercises yet".
          loading={catalogLoading}
          unavailable={catalogUnavailable}
          onSelectExercise={leaveSearchForExercise}
          onAddExercise={(term) => setAddExerciseName((term || '').trim())}
          onCancel={cancelSearch}
          onTermChange={(term) => {
            searchTermRef.current = term;
          }}
          initialTerm={keptSearch?.term ?? ''}
          initialScrollY={keptSearch?.scrollY ?? null}
        />
      )}

      {/* Outside the hidden page, so "+ Add your own exercise" on the search screen opens it too. */}
      {addExerciseName !== null && (
        <AddEditExerciseModal
          exercise={null}
          personId={activePersonId}
          initialName={addExerciseName}
          onClose={() => setAddExerciseName(null)}
          onSaved={handleExerciseCreated}
        />
      )}
      {whoSheet}
    </div>
  );
}

// The player's step a set logged on this screen belongs to: the one under way (or, getting ready or
// resting, the one coming) when it is for that step's exercise; otherwise none (an off-script set is
// in the run but at no step, as on any routine).
function playerStepIndexFor(run, exerciseId) {
  // Only while it plays: a run waiting for its review has no step on screen.
  if (run?.status !== 'playing') return null;
  const view = viewOf(run, Date.now());
  const index = view?.kind === 'step' ? view.stepIndex : view?.nextStepIndex;
  const step = index == null ? null : run.steps[index];
  return step && String(step.exerciseId) === String(exerciseId) ? index : null;
}

function playerStepIdFor(run, exerciseId) {
  const index = playerStepIndexFor(run, exerciseId);
  return index == null ? null : (run.steps[index].stepId ?? null);
}
