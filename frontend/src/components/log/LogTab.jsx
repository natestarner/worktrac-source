import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { loadTypeOf } from '../../utils/exerciseLoad';
import { distanceStyleOf } from '../../utils/distance';
import { useLocation, useNavigate, useNavigationType } from 'react-router-dom';
import { useExerciseScreen } from './useExerciseScreen';
import ExerciseSearchScreen from './ExerciseSearchScreen';
import { EXERCISE_SEARCH_PATH, LOG_PATH, exerciseIdFromPath, keptSearchState } from './searchRoute';
import { queryClient, refreshHistoryForEveryone, isUnsyncedWrite, CREATE_EXERCISE_MUTATION_KEY } from '../../lib/queryClient';
import { buildHistoryPrFlags } from '../../utils/historyPrFlags';
import { useAppState } from '../../context/AppStateContext';
import { useUI } from '../../context/UIContext';
import { useExercises } from '../../hooks/useExercises';
import { usePersonExercises } from '../../hooks/usePersonExercises';
import { useTags } from '../../hooks/useTags';
import { useRoutines } from '../../hooks/useRoutines';
import { usePrograms } from '../../hooks/usePrograms';
import { changedSinceSeen, changingHere } from '../../lib/routineSeen';
import { routineForSlot } from '../../utils/programNumbers';
import { planOf, programWorkoutOf } from '../../utils/programPlan';
import { alsoInText } from '../../utils/programWords';
import { useLiveSession } from '../../hooks/useLiveSession';
import { useHistory } from '../../hooks/useHistory';
import { useAccountAccess } from '../../hooks/useAccountAccess';
import { useSessionEntries } from '../../hooks/useSessionEntries';
import { isTempExerciseId, resolveExerciseId } from '../../lib/exerciseIdMap';
import { resolveSetId } from '../../lib/setIdMap';
import { raiseTarget } from '../../lib/raiseTarget';
import { keepStepChoice } from '../../lib/stepChoice';
import { asInstead, doingAt, routineAsDone, stepAsDone, stepOptions } from '../../utils/stepAlternatives';
import { formatTime } from '../../utils/datetime';
import { sessionMatchesDateRange } from '../../utils/exerciseFilter';
import { shortPersonName } from '../../utils/shortPersonName';
import { isHeaviestStep } from '../../utils/suggestedTarget';
import { progressOfRun, routineQuestion, stepForOutsideSet } from '../../utils/routineProgress';
import { restsAfter, targetAt } from '../../utils/routineLoops';
import { WARMUP, isTimedRoutine, restAfter, sectionOf } from '../../utils/timedSteps';
import ExercisePicker from './ExercisePicker';
import WorkingOutNow from './WorkingOutNow';
import ExerciseDetail from './ExerciseDetail';
import ReadyMadeShelf from './ReadyMadeShelf';
import { useReadyMade } from './useReadyMade';
import LogSwapSheet from './LogSwapSheet';
import SessionSummary from './SessionSummary';
import PastWorkoutHeader from './PastWorkoutHeader';
import AddEditExerciseModal from '../settings/AddEditExerciseModal';
import RoutineRunCard from './RoutineRunCard';
import { useRoutineStart } from '../routines/useRoutineStart';
import { useJoinableGroups } from '../routines/useJoinableGroups';
import { useAuth } from '../../context/AuthContext';
import { EARLY_ACCESS, hasEarlyAccess } from '../../utils/earlyAccess';
import BackLink, { ForwardLink } from '../shared/BackLink';
import Button from '../shared/Button';
import IconButton from '../shared/IconButton';
import { IconClose } from '../shared/icons';
import Card from '../shared/Card';
import { NEW_ROUTINE_PATH } from '../routines/routineRoutes';
import { isDraftDirty } from '../routines/routineDraft';
import { exerciseMuscles } from '../../utils/muscles';
import { exerciseVideo } from '../../utils/exerciseVideo';
import { useTimedPlay } from '../../context/TimedPlayContext';
import { markStepSaved } from '../../utils/timedReview';
import { viewOf } from '../../utils/timedPlay';
import { useOpenRoutinePage } from '../routines/routinePageNav';
import ProgramNext from '../programs/ProgramNext';
import { trendsExercisePath } from '../trends/trendsRoutes';
import { useOpenProgram } from '../programs/programRoutes';
import { useRestoreListScroll } from '../../hooks/useListScroll';

function routineBannerDismissKey(personId) {
  return `workout-tracker-routine-banner-dismissed-${personId}`;
}

// One stable empty list: the picker memoizes nothing on it, but a fresh [] per render is the shape
// frontend-core.md warns about.
const NO_ROUTINES = Object.freeze([]);

export default function LogTab() {
  const navigate = useNavigate();
  const { setEndSheet } = useUI();
  const { canWritePerson } = useAccountAccess();
  const {
    activePersonId,
    activeRoutineId,
    routineIndex,
    routineLoggedSteps,
    routineSets,
    routineLeftAt,
    routineMovedFrom,
    draftExerciseId,
    draftSource,
    holdStartedAt,
    routineSwaps,
    routineRun,
    editingSession,
    editingFrom,
    jumpToRoutineIndex,
    nextExerciseInRoutine,
    endRoutine,
    recordRoutineStepLogged,
    swapRoutineStep,
    forgetRoutineStepsLogged,
    forgetRoutineSet,
    markRoutineSet,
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
  const catalogById = useMemo(() => new Map(catalog.map((e) => [e.id, e])), [catalog]);
  const {
    routines,
    everyRoutine,
    loading: routinesLoading,
    unavailable: routinesUnavailable,
    isFetching: routinesFetching,
    fetchedAfterMount: routinesFetchedAfterMount,
  } = useRoutines(activePersonId);
  const canWriteActive = canWritePerson(activePersonId);
  const { active: program, programs, loading: programsLoading } = usePrograms(activePersonId);
  // A family routine running on someone else's phone that this person could join: Join above "Start a
  // routine", as on the Routines tab (Duet, 2026-12-18, F4). Asked only where there is a family routine
  // this person has, a program's own included (Duet, 2026-12-31, F04: on nobody's list, so nobody was offered
  // Join and Start saved the workout twice), so a household without one polls nothing from the Log page.
  const { account, people } = useAuth();
  const joinableGroups = useJoinableGroups({
    enabled: hasEarlyAccess(account, EARLY_ACCESS.FAMILY_ROUTINES) && canWriteActive && everyRoutine.some((r) => r.family === true),
    personId: activePersonId,
  });
  // Which exercise is open is the URL (/app/log/exercise/<id>); every open, switch and close goes
  // through this hook, so Back is the browser's own (useExerciseScreen.js).
  const { exerciseId: selectedExerciseId, openExercise, switchExercise, closeExercise, leaveDeletedExercise } =
    useExerciseScreen();
  const inPrograms = useMemo(() => everyRoutine.filter((r) => r.programId != null), [everyRoutine]);
  const { session: liveSession, refetch: refetchLiveSession } = useLiveSession(activePersonId, { openExercise: selectedExerciseId });
  const activeSessionId = editingSession?.id || liveSession?.id || null;
  // A provisional offline liveSession ({ id: null }, seeded in ExerciseDetail.jsx while genuinely
  // offline) has no server id to key history on, but it IS an active session -- the summary list
  // below must still show for it, sourced from pending mutations instead (see useSessionEntries).
  const hasActiveSession = !!editingSession || !!liveSession;
  // Someone with no routine of their own is offered a way to one at the top of the Log landing (Duet loop 5, N29),
  // until they have one or close it. Not mid-workout: "This workout" and the search lead then. Not while they are
  // doing a program: its next workout leads. That their routines never reached this device is said whatever else
  // is going on.
  const [routineNudgeClosedFor, setRoutineNudgeClosedFor] = useState(null);
  const routineNudgeClosed = useMemo(
    () => routineNudgeClosedFor === activePersonId || localStorage.getItem(routineBannerDismissKey(activePersonId)) === 'true',
    [routineNudgeClosedFor, activePersonId],
  );
  const noRoutines = !selectedExerciseId && !editingSession && !routinesLoading && routines.length === 0 && !routineNudgeClosed;
  const offersRoutines =
    noRoutines && !routinesUnavailable && canWriteActive && !hasActiveSession && !program && !programsLoading;
  // Fetched only once there is a server session to show, or for the shelf's "Do it again", but READ from the person's cache always:
  // sessionPrFlags below folds the live workout against every earlier one, and a workout that has
  // not synced yet (no id -- the whole of an offline stretch) must still be measured against the
  // history already warmed. Keying on a null person here used to hide that cache entirely, so an
  // offline workout's records were compared against nothing.
  const {
    history,
    loading: historyLoading,
    held: historyHeld,
    refetch: refetchHistory,
  } = useHistory(activePersonId, { fetch: !!activeSessionId || offersRoutines });
  const readyMade = useReadyMade({ enabled: offersRoutines, history, catalog });
  const showShelf = offersRoutines && !readyMade.empty;
  const [addExerciseName, setAddExerciseName] = useState(null); // null = closed; string = create modal prefilled with this name
  // Not offered by a login that may only look at this person: it goes on their list, which only they can change.
  const addOwn = canWriteActive ? (term) => setAddExerciseName((term || '').trim()) : null;
  const [swapping, setSwapping] = useState(false);

  // ---- The exercise search screen (ExerciseSearchScreen.jsx) ------------------------------------
  // Opened by the Log page's search "field" (a button), it replaces the page until Cancel, Back or
  // a choice. The page stays MOUNTED underneath (hidden), so lists stay expanded and the
  // past-workout wrapper keeps its tree position (log-screen.md). The full story of why it is a
  // screen: docs/architecture/exercise-search-history.md.
  //
  // State is UIContext's `exerciseSearchOpen`, because it must change synchronously inside the tap
  // (see openSearch) and AppShell hides its chrome off the same value. The route
  // (EXERCISE_SEARCH_PATH) FOLLOWS the state, only so the browser's Back closes the screen.
  const { exerciseSearchOpen: searchOpen, setExerciseSearchOpen } = useUI();
  const location = useLocation();
  // A routine card on the picker opens the routine's page; Back comes back to the same place here
  // (useListScroll.js).
  const openRoutinePage = useOpenRoutinePage('log');
  const openProgram = useOpenProgram('log');
  useRestoreListScroll(!routinesLoading);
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
  //     and none is needed to read a list. So does a link here from another tab, which brings an empty
  //     term (prs/WhereToStart.jsx). Not on the replace leaveSearchForExercise makes, which is not a
  //     move back to it;
  //   - being ON it with the screen closed and nothing kept (a restored lastTab, a deep link) goes
  //     back to the Log page: only a tap can raise the keyboard, so an empty search never opens by
  //     itself.
  useEffect(() => {
    if (onSearchRoute) {
      if (searchOpen) searchRouteReachedRef.current = true;
      else if (typeof location.state?.searchTerm !== 'string') navigate(LOG_PATH, { replace: true });
      else if (navigationType !== 'REPLACE') reopenSearch(location.state);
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

  // While a past workout is open, today's routine waits out of sight: its card, targets and ticks are
  // today's, and a set added to that day must not count as one of its steps. Done brings it back.
  // As they do it today: with the week's own numbers when it was started from a program, and swaps included.
  const todaysRoutine = useMemo(
    () => (activeRoutineId && !editingSession ? routineForSlot(everyRoutine.find((r) => r.id === activeRoutineId) ?? null, routineRun?.program, programs) : null),
    [activeRoutineId, editingSession, everyRoutine, routineRun?.program, programs],
  );
  const activeRoutine = useMemo(
    () => todaysRoutine && routineAsDone(todaysRoutine, routineSwaps),
    // `catalog`: a swap to an exercise made offline takes its real id once the list has it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [todaysRoutine, routineSwaps, catalog],
  );
  // A timed routine in the player (phase 4) is the player's: its card, pills and Target line are the
  // player and the playing bar, so this screen draws none of them. A set logged here meanwhile still
  // joins the run, at the step the player is on when it is for that step's exercise.
  const timedPlay = useTimedPlay();
  const inPlayer = timedPlay.includes(activePersonId) && timedPlay.run?.key != null && routineRun?.key != null;
  // Somebody changed it since this run began, and nothing is logged yet: said above the boxes it fills. Not before its
  // program is read, whose week has numbers of its own.
  const justChanged =
    !!todaysRoutine && !inPlayer && routineRun?.key != null && !(routineLoggedSteps?.length > 0) && !(routineSets?.length > 0)
    && (!routineRun.program || programs?.some((p) => p.id === routineRun.program.programId))
    && changedSinceSeen(routineRun.key, todaysRoutine);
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
  // workout being edited shows its own sets, and none of today's.
  const sessionEntries = useSessionEntries({
    personId: activePersonId,
    serverEntries: serverSessionEntries,
    exercises: catalog,
    liveOnly: !editingSession,
    sessionId: editingSession?.id,
    liveSessionId: liveSession?.id,
  });

  // Whether the open exercise's own page has anything to say: a set in History, or one just logged. Until History
  // is on this device nobody knows, and the page says so itself.
  const inHistory = useMemo(() => {
    const id = resolveExerciseId(selectedExerciseId);
    return id != null && history.some((s) => s.entries?.some((e) => resolveExerciseId(e.exerciseId) === id && e.sets?.length > 0));
  }, [history, selectedExerciseId]);
  const everLogged =
    !historyHeld ||
    inHistory ||
    sessionEntries.some((e) => resolveExerciseId(e.exerciseId) === resolveExerciseId(selectedExerciseId) && e.sets.length > 0);

  // Which routine steps are done / skipped, and where "Next exercise" goes -- see
  // utils/routineProgress.js. Recorded at the tap, so a step logged with no signal turns green at once,
  // by the same path as online.
  const progress = activeRoutine ? progressOfRun(activeRoutine, { routineIndex, routineLoggedSteps, routineSets, routineLeftAt }) : null;

  // The step the routine is on, when its own exercise is the one open and this screen (not the player)
  // is running it; and that exercise's catalog row, which knows more than the person's own.
  const currentStep = inPlayer ? null : (activeRoutine?.exercises[routineIndex] ?? null);
  const onStep = currentStep != null && currentStep.exerciseId === selectedExercise?.id;
  // Or the step this page was at when it was moved on, or swapped, on the Watch, its exercise still open.
  const movedFrom = !inPlayer && routineRun?.key != null && routineMovedFrom?.key === routineRun.key ? routineMovedFrom : null;
  const stillOpen = movedFrom != null && exerciseIdFromPath(movedFrom.path ?? '') === selectedExerciseId;
  const swappedAway = stillOpen && movedFrom.exerciseId != null && movedFrom.exerciseId === resolveExerciseId(selectedExerciseId);
  // Or the step with the open exercise standing in: one of the routine's other choices there, opened from the
  // exercise list. Logging it is doing the step, so it counts there (and swaps it, handleSetLogged), unless
  // the step is done or the routine has that exercise as a step of its own. Never the one just swapped away on
  // the Watch: that would swap it back.
  const standIn =
    currentStep?.id != null && !onStep && !swappedAway && selectedExercise && !progress.done[routineIndex] &&
    !activeRoutine.exercises.some((e) => e.exerciseId === selectedExercise.id)
      ? (stepOptions(currentStep).find((o) => o.exerciseId === selectedExercise.id) ?? null)
      : null;
  const openStep = onStep ? currentStep : standIn ? stepAsDone(currentStep, standIn) : null;
  const stepLeft = movedFrom && !openStep ? (activeRoutine?.exercises[movedFrom.index] ?? null) : null;
  const leftIndex = stepLeft != null && stillOpen && (swappedAway || stepLeft.exerciseId === selectedExerciseId) ? movedFrom.index : null;
  // The step a set logged here is saved at, or null.
  const stepIdHere = inPlayer
    ? (selectedExercise && playerStepIdFor(timedPlay.run, activePersonId, selectedExercise.id))
    : ((openStep ?? (leftIndex != null ? stepLeft : null))?.id ?? null);

  // Next, or Swap, on the Watch moves this page along too (Nate, 2026-12-28), as it does here. Not in the middle of a
  // set: numbers typed and not logged, a box being typed in, a hold running, or a sheet open. Then it stays until
  // the next move, and doesn't jump the moment that set is logged. `location.key` because a person switch brings
  // their Log screen a render after their routine.
  const stayedFor = useRef(null);
  useEffect(() => {
    if (!movedFrom) return;
    if (onStep) {
      jumpToRoutineIndex(routineIndex); // Here already: nothing left to follow.
      return;
    }
    const move = `${activePersonId}-${movedFrom.key}-${routineIndex}-${currentStep?.exerciseId}`;
    if (leftIndex == null || currentStep == null || stayedFor.current === move) return;
    const midSet =
      (draftSource === 'user' && resolveExerciseId(draftExerciseId) === resolveExerciseId(selectedExerciseId)) ||
      holdStartedAt != null ||
      document.activeElement?.matches('input:not([readonly]), textarea') ||
      document.querySelector('[aria-modal="true"]') != null;
    if (midSet) stayedFor.current = move;
    else switchExercise(currentStep.exerciseId);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- a move is judged once, not again as the set is entered
  }, [movedFrom, routineIndex, activePersonId, leftIndex, onStep, location.key]);
  const selectedRow = selectedExercise && (catalog.find((e) => e.id === selectedExercise.id) ?? selectedExercise);

  // Record marks for the workout in progress, from the SAME fold History uses -- so an exercise
  // row in "This workout" and the same row on History cannot disagree about which records
  // fell. `sessionEntries` already merges still-queued writes off the MutationCache, and the fold
  // keys an unsynced session under LIVE_SESSION_FLAG_KEY, so this works with no signal by one code
  // path. Deliberately not a connectivity branch: nothing here reads useOnlineStatus.
  const sessionPrFlags = useMemo(
    () =>
      buildHistoryPrFlags(history, {
        // A past workout being edited is judged on its own day, as History does.
        liveSession: { id: activeSessionId, startedAt: (editingSession ?? liveSession)?.startedAt, entries: sessionEntries },
      }),
    [history, activeSessionId, editingSession, liveSession, sessionEntries],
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
    if (activeRoutineId && !everyRoutine.some((r) => r.id === activeRoutineId)) {
      endRoutine();
    }
  }, [routinesFetchedAfterMount, routinesFetching, activeRoutineId, everyRoutine, endRoutine]);

  // Returning to the picker refreshes the person's list so a just-logged exercise (or a
  // favorite/tag change made on the detail screen) shows up.
  useEffect(() => {
    if (!selectedExerciseId) refetchPersonExercises();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedExerciseId]);

  // Closing it is a permanent-per-person preference, not in-progress UI state, so it's kept in localStorage
  // (not AppStateContext/UIContext). Read during render, so a closed shelf never shows for a frame.
  function closeRoutineNudge() {
    localStorage.setItem(routineBannerDismissKey(activePersonId), 'true');
    setRoutineNudgeClosedFor(activePersonId);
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
  const { startRoutine: handleStartRoutine, startsVersion, whoSheet } = useRoutineStart({ joinable: joinableGroups });

  // A routine step's exercise. Stepping replaces the exercise screen rather than adding to it, so
  // Back leaves the routine instead of walking back through its steps (the pills are how you move
  // between steps); from the Log page (a pill, or Next, with no exercise open) it opens one.
  function showRoutineStep(exerciseId) {
    if (exerciseId == null) return;
    if (selectedExerciseId != null) switchExercise(exerciseId);
    else openExercise(exerciseId);
  }

  // An exercise opened as a new screen starts at its top. A list scrolled down (the last routine on
  // Routines, say) otherwise opened it part way down, with the routine card out of sight. Not on Back,
  // whose place the browser keeps. A routine's own steps replace the entry, and go to the top in
  // useStepSlide.
  useLayoutEffect(() => {
    if (navigationType === 'PUSH' && exerciseIdFromPath(location.pathname) != null) window.scrollTo(0, 0);
  }, [location.key, location.pathname, navigationType]);

  // Edit on a workout far down History opened its editor part way down too (Duet, L8).
  const editingSessionId = editingSession?.id;
  useLayoutEffect(() => {
    if (editingSessionId != null) window.scrollTo(0, 0);
  }, [editingSessionId]);

  // The step on screen: a move on the Watch slides it when it is followed, not before.
  const exerciseScreenRef = useStepSlide(movedFrom?.index ?? routineIndex, `${activePersonId}-${activeRoutineId}`);

  // "Finish routine" (Next with nothing left ahead) and "End routine" open the SAME question --
  // the end-workout sheet in its routine form, rendered by SessionBar (EndWorkoutSheet's
  // RoutineActions). Both used to end the routine on the spot with a toast, which said nothing
  // about the workout carrying on: people finished a routine and left the session open for hours.
  // "3 of 5 done · 1 skipped" is utils/routineProgress.js#routineQuestion, which the session bar's
  // End workout during a routine asks through too (useRunningRoutine).
  function askToEndRoutine() {
    setEndSheet({ personId: activePersonId, ended: false, routine: routineQuestion(activeRoutine, progress) });
  }

  function handleNextExercise() {
    if (!activeRoutine || progress.nextIndex == null) return;
    nextExerciseInRoutine(progress.nextIndex);
    showRoutineStep(activeRoutine.exercises[progress.nextIndex]?.exerciseId);
  }

  // Marks the step the set was for as logged: the current one when its exercise is open. A set logged
  // off-script from the picker leaves routineIndex where it was, and counts at its own exercise's step
  // when the routine has one (stepForOutsideSet), never at a step it has nothing to do with. One for the
  // exercise the Watch has just moved on from counts there, toward its number of sets too.
  function handleSetLogged(logged) {
    if (inPlayer) {
      // A set logged here while the player runs this person's routine is that step's set: the review
      // shows it as saved and never logs it a second time (phase 5).
      const index = playerStepIndexFor(timedPlay.run, activePersonId, logged?.exerciseId);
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
    if (!activeRoutine) return;
    if (standIn) swapRoutineStep(routineIndex, asInstead(standIn));
    const index = openStep ? routineIndex : leftIndex ?? stepForOutsideSet(activeRoutine, progress, logged?.exerciseId);
    const step = openStep ?? activeRoutine.exercises[index];
    const { exerciseId } = openStep ?? logged;
    if (step) recordRoutineStepLogged(index, step.id == null ? null : { id: logged.tempId, stepId: step.id, exerciseId });
  }

  // Swap at the step on screen. The screen moves to the new exercise as a step does (Back still leaves the
  // routine), and the sets already logged keep counting for the step.
  function handleSwap(exercise, keep) {
    setSwapping(false);
    swapRoutineStep(routineIndex, exercise);
    showRoutineStep(exercise.exerciseId);
    if (keep) keepStepChoice(queryClient, { personId: activePersonId, routineId: activeRoutine.id, stepId: openStep.id, exercise });
  }

  // A suggested weight taken at the step on screen, or its Undo: their own target there moves.
  function handleRaiseTarget(from, to) {
    changingHere();
    raiseTarget(queryClient, {
      personId: activePersonId,
      routineId: activeRoutine.id,
      stepId: openStep.id,
      exercise: { exerciseId: openStep.exerciseId, exerciseName: openStep.exerciseName },
      from,
      to,
    });
  }

  // An exercise taken out of the workout: its sets stop counting at every step they were logged at, which
  // after a swap may be a step now on another exercise. A step left with none is not done.
  function forgetExerciseSets(removedExerciseId) {
    const removed = resolveExerciseId(removedExerciseId);
    const steps = activeRoutine.exercises.map((e, index) => ({ index, stepId: e.id, itsOwn: resolveExerciseId(e.exerciseId) === removed }));
    const isGone = (set) =>
      set.exerciseId != null ? resolveExerciseId(set.exerciseId) === removed : steps.some((s) => s.itsOwn && s.stepId === set.stepId);
    const sets = routineSets ?? [];
    for (const set of sets.filter(isGone)) forgetRoutineSet(set.id, steps.find((s) => s.stepId === set.stepId)?.index);
    const empty = steps.filter((s) => s.itsOwn && !sets.some((set) => set.stepId === s.stepId && !isGone(set)));
    forgetRoutineStepsLogged(empty.map((s) => s.index), empty.map((s) => s.stepId));
  }

  // A deleted set no longer counts toward the step it was logged at, which may not be the one on screen.
  const routineSetOf = (set) =>
    (routineSets ?? []).find((s) => s.id === set.tempId || s.id === set.id || resolveSetId(s.id) === set.id);

  function handleSetDeleted(set) {
    const held = routineSetOf(set);
    if (held) forgetRoutineSet(held.id, activeRoutine?.exercises.findIndex((e) => e.id === held.stepId));
  }

  // Nor does a warm-up, until the mark is taken off it again.
  function handleSetMarked(set, warmup) {
    const held = routineSetOf(set);
    if (held) markRoutineSet(held.id, warmup);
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

  const showsProgram = !!program && canWriteActive && !editingSession && !activeRoutine && !inPlayer;
  const unsavedRoutineId = isDraftDirty(routineDraft) && !routineDraft.forProgram ? routineDraft.routineId : null;

  return (
    <div>
      {/* The Log page. Hidden, never unmounted, while the search screen is up: lists keep their
          expanded state and the past-workout wrapper keeps its tree position (log-screen.md). */}
      <div hidden={searchOpen || undefined}>
      {/* First, because it is about this moment: what the others on this phone have open. Never with an exercise
          open or a routine under way, so nothing the others do changes a screen being logged on. */}
      {canWriteActive && !selectedExerciseId && !activeRoutineId && !editingSession && !timedPlay.includes(activePersonId) && (
        <WorkingOutNow
          // Not the bare id: the shelf beside it has that one, and two siblings with one key leave the old card behind.
          key={`now-${activePersonId}`}
          personId={activePersonId}
          catalogById={catalogById}
          logged={sessionEntries.filter((e) => e.sets.length > 0).map((e) => e.exerciseId)}
          joinable={[...joinableGroups.values()].map((group) => group.starterName)}
          onJoin={openExercise}
        />
      )}
      {showShelf && <ReadyMadeShelf key={activePersonId} shelf={readyMade} personId={activePersonId} onDismiss={closeRoutineNudge} />}
      {/* One line instead: with nothing for the shelf (Explore is off or never reached this device, and there is no
          workout to do again), or with the routines themselves never here. */}
      {((offersRoutines && !showShelf) || (noRoutines && routinesUnavailable)) && (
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
          <IconButton onClick={closeRoutineNudge} label="Dismiss" icon={IconClose} size={16} />
        </div>
      )}

      {/* While a PAST workout is being added or edited, this is a page of its own, headed by PastWorkoutHeader
          (AppShell hides the names and the tabs). The section and body are ALWAYS rendered: toggling a
          wrapper in and out would change the tree position of ExercisePicker/ExerciseDetail below
          and remount them, dropping their local state. */}
      <section aria-labelledby={editingSession ? 'past-workout-title' : undefined}>
        {editingSession && (
          <PastWorkoutHeader
            key={editingSession.id}
            session={editingSession}
            personId={activePersonId}
            personName={people.length > 1 ? shortPersonName(people.find((p) => p.id === activePersonId), people) : null}
            slim={selectedExerciseId != null}
            liveStartedAt={liveSession && liveSession.id !== editingSession.id ? liveSession.startedAt : null}
            onSaved={updateEditingSession}
            onDone={() => {
              // Back to History AT this workout (HistoryTab's historyRevealSessionId), not at its
              // top with only the newest page drawn.
              const sessionId = editingSession.id;
              doneEditingSession();
              // Opened from a program or from Trends: with the way back there, and on that day still if the workout is.
              const from = editingFrom;
              const { dateRange: range = null, ...wayBack } = from ?? {};
              const dateRange = range && sessionMatchesDateRange(editingSession, range) ? range : null;
              // One day opens at its top, where the way back is.
              const oneDay = dateRange != null && dateRange.from === dateRange.to;
              navigate('/app/history', {
                state: from
                  ? { historyPlace: { ...wayBack, filter: { dateRange }, edited: true, sessionId: oneDay ? null : sessionId } }
                  : { historyRevealSessionId: sessionId },
              });
            }}
          />
        )}

        <div className={selectedExercise ? 'log-exercise-open' : undefined}>
          {/* A timed routine waiting for its review (phase 5): it is never saved without the person,
              and only one waits at a time (useRoutineStart refuses another timed start). Shown on the
              Log page of everyone in it; Review opens the player's review. */}
          {timedPlay.inReview && timedPlay.includes(activePersonId) && !editingSession && (
            <Card as="section" size="dense" className="routine-draft-card" aria-label="Routine to review">
              <div className="routine-draft-text">
                <div className="routine-draft-label">
                  Unsaved routine from {formatTime(new Date(timedPlay.run.startedAt).toISOString()).replace(' ', '\u00a0')}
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
              reserves its own space rather than displacing anything. The past workout's card
              above stays in flow deliberately: that one is a form, not a status. */}

          {/* Above the routine card, not inside ExerciseDetail below it: these two links are how you
              leave this screen, so they lead it, and a routine's card is part of the screen they
              leave. With no routine running, this lands in the same place it always did.
              "← Log", not "← All exercises" (Nate, 2026-11-29): it goes to the Log page, and "All
              exercises" is the search screen's A-Z list, a different place. It always opens the Log
              page (useExerciseScreen's closeExercise), so Back from there returns to this exercise.
              The arrow stays a text entity, like the stepper's +/-, and is part of "← Log"'s
              accessible name, which e2e specs select by. "Progress & history" opens the exercise's own page
              (Nate, 2026-12-29), whose "← Back to logging" steps back to this exercise's own route, so it
              lands on this exact screen. The pair fits one line down to a 320px phone at --text-base; the
              aria-label starts with the visible words (voice control needs that). Not there until the
              first set: the page would say nothing yet. */}
          {selectedExercise && (
            <BackLink
              onClick={closeExercise}
              aside={
                everLogged && (
                  <ForwardLink
                    aria-label={`Progress & history for ${selectedExercise.name}`}
                    onClick={() => navigate(trendsExercisePath(selectedExercise.id), { state: { from: 'log' } })}
                  >
                    Progress &amp; history &rarr;
                  </ForwardLink>
                )
              }
            >
              &larr; {editingSession ? 'Workout' : 'Log'}
            </BackLink>
          )}

          {activeRoutine && !inPlayer && (
            // Above BOTH the picker and the exercise screen, and never gated on `selectedExercise`:
            // from the picker, "Next exercise" advances a step and opens it, and "End routine" is
            // reachable from step 1.
            <RoutineRunCard
              // Its motion is about what changed on THIS person's run, so another person's starts still.
              key={`${activePersonId}-${activeRoutine.id}`}
              routine={activeRoutine}
              index={routineIndex}
              progress={progress}
              catalog={catalog}
              // Next lives in the bottom bar (layout/RoutineBar.jsx). When something else has the bar's
              // place (a timed routine on this device), the card keeps its own.
              barHasNext={!timedPlay.run}
              onJump={(idx) => {
                jumpToRoutineIndex(idx);
                showRoutineStep(activeRoutine.exercises[idx]?.exerciseId);
              }}
              onNext={handleNextExercise}
              onEnd={handleEndRoutine}
            />
          )}
          {justChanged && (
            <p className="routine-changed" role="status">This routine was just changed. Check the numbers before you log.</p>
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
              inPlayer={inPlayer}
              past={!!editingSession}
              startedAt={editingSession?.startedAt}
              onSelectExercise={(id) => openExercise(id)}
              onChanged={(removedExerciseId) => {
                // See PERSON_DEFAULTS.volumePrCelebrated: removing an entry's sets lowers that
                // exercise's session-volume record, so the latch holding the last celebrated value
                // has to be re-armed or it suppresses every later record below it.
                if (removedExerciseId != null) clearVolumePrCelebrated(removedExerciseId);
                // Removing an exercise from the session is saying it wasn't done, so its routine
                // steps stop reading as done -- see utils/routineProgress.js for why this is explicit.
                if (removedExerciseId != null && activeRoutine) forgetExerciseSets(removedExerciseId);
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
              // (Duet run, Dec 8: a member started a sibling's routine that could log nothing). Nor while a
              // past workout is open: a routine starts today's workout, not that one.
              routines={canWriteActive && !editingSession ? routines : NO_ROUTINES}
              // The program they are doing, above the routines, on the same terms.
              programCard={
                showsProgram ? (
                  <ProgramNext
                    program={program}
                    routines={everyRoutine}
                    personId={activePersonId}
                    exerciseById={catalogById}
                    onOpen={() => openProgram(program.id)}
                    onOpenRoutine={openRoutinePage}
                    onStart={handleStartRoutine}
                    unsavedRoutineId={unsavedRoutineId}
                    joinableGroups={joinableGroups}
                  />
                ) : null
              }
              programRoutine={showsProgram ? (everyRoutine.find((r) => r.id === planOf(program).next?.workout.routineId) ?? null) : null}
              // Starting a routine runs its SAVED version, so one with unsaved edits says so.
              unsavedRoutineId={unsavedRoutineId}
              loading={personExercisesLoading}
              catalog={catalog}
              catalogLoading={catalogLoading}
              onSelectExercise={(id) => openExercise(id)}
              onAddExercise={addOwn}
              onOpenSearch={openSearch}
              onStartRoutine={handleStartRoutine}
              programNote={(r) => alsoInText(program, everyRoutine, r, (copy) => startsVersion(r, copy))}
              onOpenRoutine={openRoutinePage}
              hasActiveRoutine={!!activeRoutine}
              joinableGroups={joinableGroups}
              programRoutines={canWriteActive && !editingSession ? inPrograms : NO_ROUTINES}
              personId={activePersonId}
              hasShelf={showShelf}
            />
          )}

          {selectedExercise && (
            <div ref={exerciseScreenRef}>
            <ExerciseDetail
              // Remount on person switch so no local component state (keypad, editing-set, just-added
              // highlight) can bleed from one person to the next -- the per-person isolation guarantee.
              key={activePersonId}
              exercise={selectedExercise}
              // Muscles live on the catalog row, not the person's picker row selectedExercise usually
              // is. Looked up by id; anything missing them answers empty lists (utils/muscles.js).
              muscles={exerciseMuscles(selectedRow)}
              // So is the load type (utils/exerciseLoad.js): how the weight box is labelled, and how
              // a first set asks for its weight. Unknown reads as 'external'.
              loadType={loadTypeOf(selectedRow)}
              // And whether it takes a distance (utils/distance.js).
              distanceStyle={distanceStyleOf(selectedRow)}
              // The how-to video lives on the catalog row too.
              video={exerciseVideo(selectedRow)}
              // And the picture beside the name (utils/exerciseImage.js).
              imageKey={selectedRow.imageKey ?? null}
              personId={activePersonId}
              tags={tags}
              onPersonalizationChanged={refreshPersonalization}
              editingSessionId={editingSession?.id || null}
              editingStartedAt={editingSession?.startedAt ?? null}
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
              prescribed={openStep ?? currentStep}
              // A timed routine's step also shows its time, the rest after it and its step note on the
              // Target line (phase 3). The rest is as it is RUN: none after the last step.
              prescribedTimed={isTimedRoutine(activeRoutine)}
              // A self-paced one has no such line: its note has a box of its own.
              stepNote={openStep && !isTimedRoutine(activeRoutine) ? openStep.note : null}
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
              // step's exercise, or the one the Watch just left -- an off-script set is in the run but at no
              // step, the same rule handleSetLogged applies to the pills.
              routineRun={
                routineRun?.key && activeRoutineId != null && !editingSession
                  ? { ...routineRun, ...programWorkoutOf(routineRun), stepId: stepIdHere }
                  : null
              }
              warmingUp={stepIdHere != null && !editingSession && sectionOf(activeRoutine?.exercises.find((e) => e.id === stepIdHere)) === WARMUP}
              onSetLogged={handleSetLogged}
              // Not between the exercises of a superset or circuit: the rest comes once around.
              restsAfterSet={!openStep || restsAfter(activeRoutine, routineIndex, setsWithOneMore(progress, routineIndex))}
              swap={openStep?.id != null && canWriteActive ? { insteadOf: openStep.insteadOf?.exerciseName ?? null, onOpen: () => setSwapping(true) } : null}
              onSetDeleted={handleSetDeleted}
              onSetMarked={handleSetMarked}
              // What this person aims for at this step of a self-paced routine, and the sets they have
              // logged at it in this run. Only while the step's own exercise is open: one opened from
              // the picker has no target.
              target={openStep && !isTimedRoutine(activeRoutine) ? targetAt(activeRoutine, routineIndex, openStep, selectedRow) : null}
              targetSetsLogged={progress?.sets[routineIndex]?.logged ?? 0}
              // Not where the week sets the numbers: the plan says what comes next there, and how hard today is.
              weekPlanned={openStep?.weekTarget === true}
              onRaiseTarget={openStep?.id != null && !openStep.weekTarget && canWriteActive && isHeaviestStep(activeRoutine, routineIndex, openStep) ? handleRaiseTarget : null}
            />
            </div>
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
          onAddExercise={addOwn}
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
      {swapping && openStep && (
        <LogSwapSheet
          step={openStep}
          exercises={catalog}
          history={history}
          liveSessionId={liveSession?.id ?? null}
          setsToday={sessionEntries.find((e) => e.exerciseId === openStep.exerciseId)?.sets.length ?? 0}
          onDone={handleSwap}
          onClose={() => setSwapping(false)}
        />
      )}
      {whoSheet}
    </div>
  );
}

// The exercise screen slides in a little from the side the routine is moving to, so a step reads as a
// step rather than as a page changing under you. The Web Animations API and not a remount with a CSS
// animation: ExerciseDetail holds drafts and timers that must outlive a step. It never delays a tap,
// and `run` changing (another person, another routine) is not a step.
function useStepSlide(index, run) {
  const ref = useRef(null);
  const last = useRef({ index, run });
  useLayoutEffect(() => {
    const before = last.current;
    last.current = { index, run };
    if (before.run !== run || before.index === index) return;
    // Next is in a bar that is always in reach, so it is often tapped from far down the last exercise,
    // and the new one opened part way down, its name out of sight (Duet, 2026-12-25).
    if (ref.current) window.scrollTo(0, 0);
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
    ref.current?.animate?.(
      [{ opacity: 0, transform: `translateX(${index > before.index ? 12 : -12}px)` }, { opacity: 1, transform: 'none' }],
      { duration: 280, easing: 'cubic-bezier(0.2, 0, 0, 1)' }, // --dur-slow, --ease-out
    );
  }, [index, run]);
  return ref;
}

// The player's step a set logged on this screen belongs to: the one under way (or, getting ready or
// resting, the one coming) when it is for the exercise this
// person does there; otherwise none (an off-script set is
// in the run but at no step, as on any routine).
function playerStepIndexFor(run, personId, exerciseId) {
  // Only while it plays: a run waiting for its review has no step on screen.
  if (run?.status !== 'playing') return null;
  const view = viewOf(run, Date.now());
  const index = view?.kind === 'step' ? view.stepIndex : view?.nextStepIndex;
  const doing = index == null ? null : doingAt(run, index, personId);
  return doing && String(doing.exerciseId) === String(exerciseId) ? index : null;
}

function playerStepIdFor(run, personId, exerciseId) {
  const index = playerStepIndexFor(run, personId, exerciseId);
  return index == null ? null : (run.steps[index].stepId ?? null);
}

// How many sets are logged at each step, once the next one here is.
function setsWithOneMore(progress, index) {
  return progress.sets.map((s, i) => s.logged + (i === index ? 1 : 0));
}
