import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useIsRestoring, useQueryClient } from '@tanstack/react-query';
import { useAppState } from '../../context/AppStateContext';
import { useAuth } from '../../context/AuthContext';
import { useHistory } from '../../hooks/useHistory';
import { useHistoryWindow } from '../../hooks/useHistoryWindow';
import { useSessionEntries } from '../../hooks/useSessionEntries';
import { useExerciseTagMap } from '../../hooks/useExerciseTagMap';
import { useCatalogById } from '../../hooks/useCatalogById';
import { useDistanceStyles } from '../../hooks/useDistanceStyles';
import { useExerciseFilter } from '../../hooks/useExerciseFilter';
import { usePrograms } from '../../hooks/usePrograms';
import { downloadPersonCsv } from '../../api/export';
import { refreshHistory } from '../../lib/queryClient';
import { takeHistoryReload } from '../../lib/historyReload';
import { formatDateLabel, formatDayHeading, formatTime, formatTimeRange, toLocalDateStr } from '../../utils/datetime';
import { buildHistoryPrFlags, historyPrFlagKey } from '../../utils/historyPrFlags';
import { collectTagVocabulary, filterHistorySessions, sessionMatchesDateRange, workoutDayCounts } from '../../utils/exerciseFilter';
import { formatDateRangeLabel, normalizeRange, startOfMonth, todayStr } from '../../utils/dateRange';
import PastSessionModal from './PastSessionModal';
import PullToRefresh from './PullToRefresh';
import { jumpAndSettle } from '../../lib/jumpAndSettle';
import { useGrowingList } from './useGrowingList';
import { DEFAULT_ROW_WIDTH, estimatedSessionBlockHeight } from './blockHeightEstimate';
import { useSaveAsRoutine } from '../routines/useSaveAsRoutine';
import { formatRunLength, groupByRoutine, programOf, secondsBetween } from '../../utils/routineRuns';
import BackLink from '../shared/BackLink';
import ChartHelp from '../shared/ChartHelp';
import { RECORD_BADGES_HELP } from './historyHelp';
import Button from '../shared/Button';
import Modal from '../shared/Modal';
import Skeleton from '../shared/Skeleton';
import RefreshIndicator from '../shared/RefreshIndicator';
import OfflineDataNotice from '../shared/OfflineDataNotice';
import OfflineDisabledWrap from '../shared/OfflineDisabledWrap';
import ReadOnlyWrap from '../shared/ReadOnlyWrap';
import EmptyState from '../shared/EmptyState';
import HistoryWindowNotice, { HistoryWindowEnding, HistoryWindowHeading } from '../shared/HistoryWindowNotice';
import { windowLabel } from '../shared/historyWindowCopy';
import ExerciseThumb from '../shared/ExerciseThumb';
import SetPillRow from '../shared/SetPillRow';
import PrBadge, { prBadgeLabel, prEntryBadgeTitle } from '../shared/PrBadge';
import ExerciseFilterBar from '../shared/ExerciseFilterBar';
import {
  IconCalendar,
  IconChevronRight,
  IconClipboardList,
  IconDownload,
  IconEllipsis,
  IconInfo,
  IconNote,
  IconPlus,
  IconScroll,
  IconTrendingUp,
  IconTrophy,
} from '../shared/icons';
import { ExercisePreviewSheet } from '../exercise/ExercisePreview';
import { programPath } from '../programs/programRoutes';
import { trendsExercisePath } from '../trends/trendsRoutes';
import { useGoBack } from '../../hooks/useGoBack';
import { useOnlineStatus } from '../../hooks/useOnlineStatus';
import { useAccountAccess } from '../../hooks/useAccountAccess';

// Whether a searched date ends before the Free window's first visible day, while the server says
// something IS hidden. Only then is "no workouts that day" possibly untrue. The window start is an
// instant, so it is compared as the local day it falls on, the same way every session is.
function beforeWindow(dateRange, historyWindow) {
  if (!dateRange || !historyWindow?.windowStart || !(historyWindow.hiddenSessions > 0)) return false;
  return normalizeRange(dateRange).to < toLocalDateStr(historyWindow.windowStart);
}

// A workout card's second line, under its date: "6:32–7:16 PM · 44 min". A finished workout that
// crossed midnight names the second day here -- "11:30 PM – Jul 4, 12:40 AM · 1 h 10 min" -- because a
// date search finds it under either, and finding it under Jul 4 beneath a header that says only
// "Friday, Jul 3" reads as the app getting the date wrong.
function sessionTimeLabel(session) {
  if (session.endedAt === null) return `${formatTime(session.startedAt)} · In progress`;
  const endDay = toLocalDateStr(session.endedAt);
  const times =
    endDay !== toLocalDateStr(session.startedAt)
      ? `${formatTime(session.startedAt)} – ${formatDateLabel(endDay)}, ${formatTime(session.endedAt)}`
      : formatTimeRange(session.startedAt, session.endedAt);
  const length = formatRunLength(secondsBetween(session.startedAt, session.endedAt));
  return length ? `${times} · ${length}` : times;
}

// Thin wrapper: owns the deep-link filter seed (from ExerciseDetail's "View exercise history" link,
// or a PR row tap -- see LogTab.jsx / PRsTab.jsx) and the key={activePersonId} remount that
// isolates HistoryTabContent's local filter/modal state per person, mirroring the identical
// pattern at LogTab.jsx's <ExerciseDetail key={activePersonId} />.
//
// Requirement 5 (filters clear on navigate-away) is mostly free: a route change unmounts this
// tree. But a PERSON switch does NOT unmount it -- AppShell just navigates to that person's
// lastTab, which can resolve to the same route -- so the key remount is what isolates the filter
// across a person switch too.
export default function HistoryTab() {
  const { activePersonId } = useAppState();
  const location = useLocation();
  const navigate = useNavigate();

  // Router-state seed, consumed exactly once. React Router persists location.state into
  // window.history.state, so without scrubbing it the filter would reappear on reload and on
  // browser Back -- and AppShell's tryForceUpdate can force a reload on an ordinary tab switch.
  // That would visibly violate requirement 5.
  const [seed, setSeed] = useState(() => location.state?.historyExerciseFilter ?? null);
  // The workout to come back to: the Log screen's past-session Done hands over the one just edited,
  // so History opens where it was left instead of at the top with only the newest page drawn (1.5
  // test pass: Edit the oldest workout, Done, and it was gone). The same one-shot seed, scrubbed the
  // same way, so a reload or Back does not jump again.
  const [revealSeed, setRevealSeed] = useState(() => location.state?.historyRevealSessionId ?? null);
  // A day, week or month tapped on Trends: { from, to, backTo }, `backTo` naming what the back link goes to.
  const [datesSeed, setDatesSeed] = useState(() => location.state?.historyDates ?? null);
  useEffect(() => {
    if (
      !location.state?.historyExerciseFilter &&
      !location.state?.historyRevealSessionId &&
      !location.state?.historyDates
    ) {
      return;
    }
    navigate(location.pathname, { replace: true, state: null }); // scrub the history entry
    setSeed(null); // scrub our own copies
    setRevealSeed(null);
    setDatesSeed(null);
    // One-shot consume-on-mount, not a reactive sync against location.state.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <HistoryTabContent
      key={activePersonId}
      initialExerciseFilter={seed}
      initialRevealSessionId={revealSeed}
      initialDates={datesSeed}
    />
  );
}

const NO_ENTRIES = [];

function HistoryTabContent({ initialExerciseFilter, initialRevealSessionId = null, initialDates = null }) {
  const navigate = useNavigate();
  // Back to the exercise screen this came from: its own history entry (LogTab, "Back and the
  // exercise screen"), so Back is Back and the browser's Back afterwards leaves it as usual.
  const goBack = useGoBack('/app/log');
  const { activePersonId, startEditingSession } = useAppState();
  const { people, account } = useAuth();
  const online = useOnlineStatus();
  const { canWritePerson } = useAccountAccess();
  const { history, loading, isFetching, updatedAt, held, isPaused, isError } = useHistory(activePersonId);
  // History has never reached this device and is not coming right now: its first load is paused
  // (offline) or failing (lie-fi, a struggling backend). `history` is then an empty list, and every
  // empty state below would tell someone with years of workouts they have none -- reproduced on
  // lower with a 1,828-workout account: "No workouts logged yet for Nate." Same registered
  // divergence as PRsTab's and TrendsTab's (.claude/rules/resilience.md), keyed on History's own
  // query, not on connectivity. `held === false` rather than `!held`: only the real hook says.
  const unavailable = held === false && (isPaused || isError);
  const { historyWindow } = useHistoryWindow(activePersonId);
  const { tagsByExerciseId } = useExerciseTagMap(activePersonId);
  const distanceStyles = useDistanceStyles();
  const catalogById = useCatalogById();
  const filter = useExerciseFilter(initialExerciseFilter, initialDates && { from: initialDates.from, to: initialDates.to });
  // The way back to the Trends screen this came from. Kept once the dates are cleared: it is where they came from.
  const [backTo] = useState(initialDates?.backTo ?? null);
  const [showPastSessionModal, setShowPastSessionModal] = useState(false);
  const [showMenu, setShowMenu] = useState(false);
  // The workout whose own ··· menu is open, or null.
  const [workoutMenu, setWorkoutMenu] = useState(null);
  // The row whose destination chooser is open, or null -- one modal for the whole list rather
  // than one per row, mirroring PRsTab's identical `navTarget` (see its header comment for why a
  // record/entry now leads two useful places and neither is obviously the default).
  const [navTarget, setNavTarget] = useState(null);
  // The exercise whose muscles and video are open (the menu's "About this exercise").
  const [preview, setPreview] = useState(null);
  // Starts at the workout handed over by the past workout's Done, if any (HistoryTab above); the jump
  // effect below draws it first when it is past the first page.
  const [scrollToSessionId, setScrollToSessionId] = useState(initialRevealSessionId);
  const sessionRefs = useRef({});

  // The whole History again, for the person on screen, when they ask for it: a reload of this tab,
  // or a pull down on it in the installed app (lib/historyReload.js). Nothing else re-downloads
  // everything -- the month sync trusts what it holds. After the persisted cache is restored, so the
  // re-download lands on top of it rather than racing it.
  const queryClient = useQueryClient();
  const isRestoring = useIsRestoring();
  const tabRef = useRef(null);
  // The width a row of set pills gets, for the blocks' height estimate (blockHeightEstimate.js): an
  // iPad fits twice the pills of a phone, so a wrong width is a wrong estimate, and in Safari a wrong
  // estimate moves the page when the block is first drawn. Measured from a drawn row, again whenever
  // the tab resizes (a rotation, or a page of workouts being drawn); unchanged, it re-renders nothing.
  const [rowWidth, setRowWidth] = useState(DEFAULT_ROW_WIDTH);
  useEffect(() => {
    const tab = tabRef.current;
    if (!tab || typeof ResizeObserver === 'undefined') return undefined;
    const measure = () => {
      // A row laid out at no width (the tab hidden, or not drawn yet) says nothing: keep the last.
      const width = tab.querySelector('.set-pill-row')?.getBoundingClientRect().width;
      if (width > 0) setRowWidth(Math.round(width));
    };
    const observer = new ResizeObserver(measure);
    observer.observe(tab);
    return () => observer.disconnect();
  }, []);
  const refreshAllHistory = useCallback(
    () => refreshHistory(queryClient, activePersonId, null, { full: true }),
    [queryClient, activePersonId],
  );
  useEffect(() => {
    if (!isRestoring && takeHistoryReload()) refreshAllHistory();
  }, [isRestoring, refreshAllHistory]);

  const activePersonName = people.find((p) => p.id === activePersonId)?.name || '';

  // Two lookups out of one fold: setMarks badges individual set pills (est. 1RM, top weight),
  // sessionMarks badges the exercise ENTRY header (session volume) -- a session total is not a
  // property of any one set, so picking one to star would be a lie. See historyPrFlags.js.
  const { setMarks: prSetMarks, sessionMarks: prSessionMarks } = useMemo(
    () => buildHistoryPrFlags(history),
    [history],
  );



  const allExerciseIds = useMemo(() => {
    const ids = new Set();
    for (const session of history) for (const entry of session.entries) ids.add(entry.exerciseId);
    return ids;
  }, [history]);

  const tagVocabulary = useMemo(
    () => collectTagVocabulary(tagsByExerciseId, allExerciseIds),
    [tagsByExerciseId, allExerciseIds],
  );

  const filteredSessions = useMemo(
    () =>
      filterHistorySessions(
        history,
        {
          text: filter.text,
          selectedTagIds: filter.selectedTagIds,
          exerciseFilter: filter.exerciseFilter,
          dateRange: filter.dateRange,
        },
        tagsByExerciseId,
      ),
    [history, filter.text, filter.selectedTagIds, filter.exerciseFilter, filter.dateRange, tagsByExerciseId],
  );

  // What the date picker needs from history, folded once: how many workouts each local day holds
  // (its dots), and the earliest day, which bounds how far back it pages -- there is nothing to
  // find before a person's first workout, so "Previous month" stops there rather than paging
  // through empty months.
  //
  // Derived from the cached `history`, like everything else on this tab, so the dots are the same
  // online and offline -- there is no date-search request to fail.
  const { workoutCounts, dateBounds } = useMemo(() => {
    const counts = workoutDayCounts(history);
    const earliest = [...counts.keys()].reduce((first, day) => (first === null || day < first ? day : first), null);
    const today = todayStr();
    return { workoutCounts: counts, dateBounds: { min: earliest ? startOfMonth(earliest) : startOfMonth(today), max: today } };
  }, [history]);

  // Whether the date alone rules everything out, as opposed to the date plus a text/tag filter.
  // The two need different empty states: "nothing on that day" versus "nothing on that day matches".
  const dateHasNoWorkouts = !!filter.dateRange && !history.some((s) => sessionMatchesDateRange(s, filter.dateRange));

  // Whether anything CURRENTLY ON SCREEN is badged. The legend explains the record glyphs; a key to
  // marks that aren't there explains nothing and costs a row of vertical space on every visit.
  //
  // Derived from `filteredSessions`, not from all of `history`, so the legend can never claim to
  // explain marks the filter has hidden. In practice the common case it removes is the genuinely
  // empty one -- a person with no history at all -- because any first-ever set of an exercise IS
  // a record, so almost any history contains at least one badge.
  const hasAnyRecordMark = useMemo(() => {
    for (const { session, entries } of filteredSessions) {
      for (const entry of entries) {
        const key = historyPrFlagKey(session.id, entry.exerciseId);
        if ((prSessionMarks.get(key) || []).length > 0) return true;
        if ((prSetMarks.get(key) || []).some((marks) => marks.length > 0)) return true;
      }
    }
    return false;
  }, [filteredSessions, prSetMarks, prSessionMarks]);

  // 0 while the window request is unanswered, so an empty History with no server answer keeps the
  // original copy rather than guessing. Both branches render something honest; only one is a fact.
  const hiddenFromView = historyWindow?.hiddenSessions ?? 0;

  // Sets this list doesn't have yet: still queued, or saved since it was fetched.
  const notYetHere = useSessionEntries({
    personId: activePersonId,
    serverEntries: NO_ENTRIES,
    exercises: NO_ENTRIES,
    confirmedAfter: updatedAt ?? 0,
  });

  // Filtered to one exercise (and nothing else) with none of it anywhere: "not logged yet", not "nothing
  // matches". Only where everything they logged is on screen: on Free it may be in the older workouts (so
  // not while the server hasn't said, `historyWindow` null), and a set just logged may still be queued.
  const neverLogged =
    !loading &&
    history.length > 0 &&
    filteredSessions.length === 0 &&
    historyWindow?.hiddenSessions === 0 &&
    !notYetHere.some(
      (e) => e.exerciseId === filter.exerciseFilter?.exerciseId || e.exerciseName === filter.exerciseFilter?.exerciseName,
    ) &&
    filter.exerciseFilter != null &&
    !filter.text.trim() &&
    filter.selectedTagIds.size === 0 &&
    !filter.dateRange;

  // Only the newest workouts are drawn at first, and more as the end of the list scrolls near
  // (useGrowingList.js has the measurements). Everything above reads the whole History.
  const { shown, more, sentinelRef, showThrough } = useGrowingList(filteredSessions.length);

  // WORKOUTS, the thing the list shows. It counted exercise entries, so one workout of two
  // exercises filtered to by date read "2 of 213" over a single card (1.5 test pass, 2026-11-28).
  const totalWorkoutCount = history.length;
  const matchedWorkoutCount = filteredSessions.length;

  // Scroll the tapped session back into view once the filtered list has re-rendered, so "see what
  // I did before/after this date" (requirement 4) doesn't strand it off-screen. Guarded for jsdom
  // exactly like LogTab.jsx's routine-pill scroll effect.
  //
  // ⚠️ An INSTANT jump, then one correction a frame later, never a smooth scroll. The blocks skip
  // rendering while off screen (.history-block in index.css), so a block that was never drawn has only its
  // estimated height. A smooth scroll fixes its destination from those estimates up front, then
  // draws every block it passes at its real height, which moves the target mid-flight: a workout
  // ten months down landed a whole workout off screen (history-long-list.spec.ts, before the scroll
  // margin below, whose slack now hides most of that miss). An instant jump draws nothing on the
  // way and the corrections absorb the target's neighbours resizing -- it landed exactly even with a
  // deliberately wrong 20px estimate.
  //
  // ⚠️ Correct UNTIL THE TARGET HOLDS STILL, not once (jumpAndSettle). Blocks keep resizing after
  // the jump as they draw: one never drawn has only its estimate, and one drawn before a filter
  // remembers its UNFILTERED height (`auto` in containIntrinsicSize) until it draws again. Chrome
  // keeps the target in place through that (scroll anchoring); Safari has no scroll anchoring, so
  // everything below a resizing block moves. With one correction, "View this exercise's history" two
  // years down a five-year History landed 301px off in WebKit (3/3 locally; 117px under the tab bar
  // on lower, the barrage's long-jump). Re-aiming until it held still landed it exactly (4/4).
  //
  // The loop's cancel lives in a ref, not this effect's cleanup: clearing scrollToSessionId below
  // re-runs the effect, and a cleanup would cancel the loop on the very next render.
  const cancelJump = useRef(null);
  useEffect(() => () => cancelJump.current?.(), []);
  useEffect(() => {
    if (!scrollToSessionId) return;
    // A workout not drawn yet is drawn first; this runs again once it is.
    const index = filteredSessions.findIndex(({ session }) => session.id === scrollToSessionId);
    // Not in the list yet: a workout handed over by the past workout's Done can arrive with the
    // refresh that Done set off (a brand-new "Log a past workout"), so wait while History is
    // fetching. With nothing coming, give up quietly and stay where the list is.
    if (index === -1) {
      if (!loading && !isFetching) setScrollToSessionId(null);
      return;
    }
    if (index >= shown) {
      showThrough(index);
      return;
    }
    const el = sessionRefs.current[scrollToSessionId];
    if (el?.scrollIntoView) {
      cancelJump.current?.();
      cancelJump.current = jumpAndSettle(el);
    }
    setScrollToSessionId(null);
  }, [scrollToSessionId, filteredSessions, shown, showThrough, loading, isFetching]);

  // Stable across renders (useCallback), like every prop SessionBlock takes -- see its header.
  const handleEdit = useCallback(
    (session) => {
      // `session` is always the ORIGINAL, unfiltered object here -- filterHistorySessions never
      // transforms it, only the `entries` shown alongside it -- so a filtered view can never
      // truncate what gets persisted wholesale into AppStateContext by startEditingSession.
      startEditingSession(session);
      navigate('/app/log');
    },
    [startEditingSession, navigate],
  );

  const setSessionRef = useCallback((sessionId, el) => {
    sessionRefs.current[sessionId] = el;
  }, []);

  function handleFilterToExercise(exerciseId, exerciseName, sessionId) {
    filter.setExerciseFilter({ exerciseId, exerciseName });
    setScrollToSessionId(sessionId);
  }

  // The program a routine was done in, on its page. This entry keeps the workout, so Back comes back to it.
  const { programs } = usePrograms(activePersonId);
  const programIds = useMemo(() => new Set(programs.map((p) => p.id)), [programs]);
  const openProgram = useCallback(
    (programId, sessionId) => {
      navigate('/app/history', { replace: true, state: { historyRevealSessionId: sessionId } });
      navigate(programPath(programId), { state: { from: 'history' } });
    },
    [navigate],
  );

  // The chooser's other destination: the exercise's page on Trends, as PRsTab's "View progress" opens it.
  function goProgress(exerciseId) {
    navigate(trendsExercisePath(exerciseId), { state: { from: 'history' } });
  }

  // Shared by the header line's own button AND the floating chevron hit-zone below -- two
  // controls, one action, so they can never drift on what they open.
  const openExerciseOptions = useCallback((entry, session) => {
    setNavTarget({ exerciseId: entry.exerciseId, exerciseName: entry.exerciseName, sessionId: session.id });
  }, []);

  const showControls = !loading && history.length > 0;
  const nothingToExport = !unavailable && history.length === 0 && hiddenFromView === 0;
  // "History actions": named so it contains, and is contained by, no other control's name here.
  const historyMenuButton = (
    <button
      type="button"
      className="tool-button pressable"
      aria-label="History actions"
      title="History actions"
      aria-haspopup="dialog"
      onClick={() => setShowMenu(true)}
    >
      <IconEllipsis size={18} aria-hidden="true" />
    </button>
  );

  return (
    <div ref={tabRef}>
      <PullToRefresh targetRef={tabRef} onRefresh={refreshAllHistory} />
      {/* The same refresh for anyone who can't pull: off-screen until focused, like the skip link.
          A browser's own reload does it too, but the installed app has none. */}
      <button type="button" className="skip-link" onClick={refreshAllHistory}>
        Refresh History
      </button>
      {/* The way back from the Log screen's "View exercise history" link, and from Trends. First on the page,
          where a back link is looked for, and outside the controls block below: that block renders
          only once History has loaded and holds something, and the way back should not wait on
          either. A BackLink, like every other back link in the app. */}
      {backTo && <BackLink onClick={goBack}>&larr; Back to {backTo}</BackLink>}
      {(filter.exerciseFilter?.fromLog || filter.exerciseFilter?.fromTrends) && (
        <BackLink onClick={goBack}>&larr; Back to {filter.exerciseFilter.exerciseName}</BackLink>
      )}
      {/* With no list to search yet, the ··· menu still has a row of its own when there is
          something behind it: workouts outside the Free window (Export data), or a History not yet
          downloaded. A brand-new person gets none (Duet loop 5, N21): their empty state carries
          Log a past workout itself. */}
      {!showControls && !loading && (unavailable || hiddenFromView > 0) && (
        <div className="history-tools-alone">{historyMenuButton}</div>
      )}

      <RefreshIndicator show={isFetching && !loading} />
      <OfflineDataNotice updatedAt={updatedAt} />

      {/* The controls block: search, tags, and the key to the badges below. Its rows sit
          --space-3 apart and the whole block sits --space-6 above the first session, so it reads
          as one toolbar over the list rather than as more list. The legend lives here, not after
          the empty states, because it is a key to the content -- it belongs with the controls. */}
      {showControls && (
        <div style={controlsBlockStyle}>
          <ExerciseFilterBar
            text={filter.text}
            onTextChange={filter.setText}
            tagVocabulary={tagVocabulary}
            selectedTagIds={filter.selectedTagIds}
            onToggleTag={filter.toggleTag}
            exerciseFilter={filter.exerciseFilter}
            onClearExercise={() => filter.setExerciseFilter(null)}
            onClearAll={filter.clearAll}
            isActive={filter.isActive}
            matchCount={matchedWorkoutCount}
            totalCount={neverLogged ? null : totalWorkoutCount}
            dateRange={filter.dateRange}
            onDateRangeChange={filter.setDateRange}
            workoutCounts={workoutCounts}
            dateBounds={dateBounds}
            actions={historyMenuButton}
          />
          {/* Last, just above the first workout, whose badges it explains (Duet loop 6). */}
          {hasAnyRecordMark && <RecordLegend />}
        </div>
      )}

      {/* The list's own heading, so someone knows it is not everything before they read it. Nothing at all
          unless there is more. A day before the window has its own notice, below. */}
      {!loading && history.length > 0 && !(filteredSessions.length === 0 && beforeWindow(filter.dateRange, historyWindow)) && (
        <HistoryWindowHeading plan={account?.plan} historyWindow={historyWindow} />
      )}

      {loading &&
        Array.from({ length: 3 }).map((_, i) => (
          <div key={i} className="history-block">
            <div className="history-card">
              <div className="history-card-head">
                <div className="history-block-heading">
                  <Skeleton width={140} height={17} style={{ marginBottom: 'var(--space-2)' }} />
                  <Skeleton width={170} height={13} />
                </div>
              </div>
              <div className="history-group">
                <div className="history-entry">
                  <Skeleton width={120} height={15} style={{ marginBottom: 'var(--space-2)' }} />
                  <Skeleton width={190} height={20} />
                </div>
                <div className="history-entry">
                  <Skeleton width={100} height={15} style={{ marginBottom: 'var(--space-2)' }} />
                  <Skeleton width={160} height={20} />
                </div>
              </div>
            </div>
          </div>
        ))}

      {/* Not "no workouts": nothing is known here yet. It clears by itself when History arrives. */}
      {unavailable && (
        <EmptyState
          icon={IconScroll}
          title="History needs a connection"
          body={`${activePersonName ? `${activePersonName}’s` : 'These'} workouts haven’t downloaded to this device yet. You can still log sets; once they download, History works offline too.`}
        />
      )}

      {/* Two different empty screens, and telling them apart is the whole point. "No workouts
          logged yet" is simply FALSE for a Free household whose training all predates the window --
          including, acutely, someone who has just logged a past workout at an out-of-window date
          and tapped Done. That flow used to land here and be told the workout did not exist. */}
      {!loading && !unavailable && history.length === 0 && hiddenFromView > 0 && (
        <EmptyState
          icon={IconScroll}
          title={`Nothing in ${windowLabel(historyWindow?.windowStart)}`}
          body={`Everything ${activePersonName} logged before then is part of your full history.`}
          action={<HistoryWindowNotice plan={account?.plan} historyWindow={historyWindow} />}
        />
      )}

      {/* The title is kept verbatim as ONE string: six e2e specs and a unit test assert
          `No workouts logged yet for {Name}.` as a single text node, and several of them guard past
          incidents (free-window-notice, offline-reads, offline-cache-warming, import). Splitting
          the sentence across title and body would break every one of them for a cosmetic gain. */}
      {/* Duet loop 5, N21: the drawings, that one line, one filled button to the Log, and a quiet
          Log a past workout under it (gated like the menu's, and only for someone who may write
          here). */}
      {!loading && !unavailable && history.length === 0 && hiddenFromView === 0 && (
        <EmptyState
          fan={EMPTY_FAN}
          title={`No workouts logged yet for ${activePersonName}.`}
          action={
            <>
              <Button variant="primary" onClick={() => navigate('/app/log')}>
                Log a workout
              </Button>
              {canWritePerson(activePersonId) && (
                <OfflineDisabledWrap message="Logging a past workout needs a connection.">
                  <button type="button" className="empty-state-link pressable" onClick={() => setShowPastSessionModal(true)}>
                    Log a past workout
                  </button>
                </OfflineDisabledWrap>
              )}
            </>
          }
        />
      )}

      {/* A date with nothing on it gets its own answer, naming the day -- "no exercises match this
          filter" would send someone checking their search text for a typo that isn't there. On
          Free, a day before the visible window is not "no workouts": it may well hold some, in the
          full history, so that case says so and offers the same notice the top of the tab does. */}
      {!loading && history.length > 0 && filteredSessions.length === 0 && dateHasNoWorkouts && (
        <EmptyState
          icon={IconCalendar}
          title={`No workouts on ${formatDateRangeLabel(filter.dateRange)}.`}
          body={
            beforeWindow(filter.dateRange, historyWindow)
              ? `That's before ${windowLabel(historyWindow?.windowStart)}. It's still part of ${activePersonName}'s full history.`
              : 'Days with a dot on the calendar have workouts.'
          }
          action={
            beforeWindow(filter.dateRange, historyWindow) ? (
              <HistoryWindowNotice plan={account?.plan} historyWindow={historyWindow} />
            ) : (
              <Button variant="secondary" size="sm" onClick={() => filter.setDateRange(null)}>
                Show all dates
              </Button>
            )
          }
        />
      )}

      {neverLogged && (
        <EmptyState
          icon={IconScroll}
          title={`No ${filter.exerciseFilter.exerciseName} logged yet.`}
          action={
            <Button variant="secondary" size="sm" onClick={filter.clearAll}>
              Show all workouts
            </Button>
          }
        />
      )}

      {!loading && history.length > 0 && filteredSessions.length === 0 && !dateHasNoWorkouts && !neverLogged && (
        <EmptyState
          icon={IconScroll}
          title="No exercises match this filter."
          body="Try a different exercise or tag, or clear the filter above."
        />
      )}

      {!loading &&
        filteredSessions.slice(0, shown).map(({ session, entries }) => (
          <SessionBlock
            key={session.id}
            session={session}
            entries={entries}
            activePersonId={activePersonId}
            tagsByExerciseId={tagsByExerciseId}
            distanceStyles={distanceStyles}
            catalogById={catalogById}
            prSetMarks={prSetMarks}
            prSessionMarks={prSessionMarks}
            onEdit={handleEdit}
            onMenu={canWritePerson(activePersonId) ? setWorkoutMenu : null}
            onOptions={openExerciseOptions}
            programIds={programIds}
            onProgram={openProgram}
            setSessionRef={setSessionRef}
            rowWidth={rowWidth}
          />
        ))}

      {/* Where the next page is drawn from: once this comes within reach of the viewport, more
          workouts are drawn. It looks like a workout still loading, so a fling to the bottom that
          outruns it never shows a list that seems to end early. */}
      {!loading && more && (
        <div ref={sentinelRef} data-testid="history-more" aria-hidden="true" className="history-block">
          <div className="history-block-header">
            <Skeleton width={150} height={14} />
          </div>
          <Skeleton height={96} radius={16} />
        </div>
      )}

      {!loading && !more && filteredSessions.length > 0 && !filter.isActive && (
        <HistoryWindowEnding plan={account?.plan} historyWindow={historyWindow} />
      )}

      {showPastSessionModal && (
        <PastSessionModal
          day={filter.dateRange?.from === filter.dateRange?.to ? filter.dateRange?.from : null}
          onClose={() => setShowPastSessionModal(false)}
        />
      )}

      {/* The ··· menu (Duet loop 4): the two actions that were buttons over the list. */}
      {/* Offline both rows are greyed out by OfflineDisabledWrap, whose reason is only a title tooltip a
          finger never sees, so the sheet says it under each (Duet loop 4 round 2). The same signal the
          wrap reads, not a second one; and not for a login that may not write here, whose read-only
          reason wins (ReadOnlyWrap). */}
      {showMenu && (
        <Modal title="History" onClose={() => setShowMenu(false)} align="bottom" width={480}>
          <div className="routine-menu">
            {/* ReadOnlyWrap nests INSIDE OfflineDisabledWrap so the read-only message wins when both
                apply -- see ReadOnlyWrap's header. Telling a member this "needs a connection" would
                send them hunting for signal over something no connection fixes. */}
            {/* Only for someone who may log here (Duet loop 5, N31): viewing another person, the
                sheet holds Export data alone. */}
            {canWritePerson(activePersonId) && (
            <OfflineDisabledWrap message="Logging a past workout needs a connection.">
              <ReadOnlyWrap personId={activePersonId}>
                <button
                  type="button"
                  className="routine-menu-item pressable"
                  onClick={() => {
                    setShowMenu(false);
                    setShowPastSessionModal(true);
                  }}
                  aria-label="Log a past workout"
                  aria-describedby={!online ? 'history-past-offline' : undefined}
                >
                  <span>
                    <IconPlus size={18} />
                    Log a past workout
                  </span>
                  {!online && <small id="history-past-offline">Needs a connection.</small>}
                </button>
              </ReadOnlyWrap>
            </OfflineDisabledWrap>
            )}
            {/* Deliberately NOT ReadOnlyWrapped. A per-person export is a READ of data the caller
                can already see, and it follows VIEW server-side (ExportController's personScoped
                route) -- so a member can always take their own workouts out, and can export a
                sibling they are allowed to see. The whole-household zip is the one that is
                owner-only; keeping the two apart is what stops "members can see everyone" becoming
                "any member can walk out with the household's complete history in one click". */}
            <OfflineDisabledWrap message="Exporting needs a connection.">
              <button
                type="button"
                className="routine-menu-item pressable"
                onClick={() => {
                  setShowMenu(false);
                  downloadPersonCsv(activePersonId);
                }}
                // hiddenFromView > 0 covers a Free household whose only sessions are past the
                // window -- still nothing on screen, but the export is full-history and unclamped,
                // so there IS something to download. Mirrors the empty-state split below.
                disabled={nothingToExport}
                aria-label="Export data"
              >
                <span>
                  <IconDownload size={18} />
                  Export data
                </span>
                {nothingToExport ? <small>Nothing to export yet.</small> : !online && <small>Needs a connection.</small>}
              </button>
            </OfflineDisabledWrap>
          </div>
        </Modal>
      )}

      {workoutMenu && <WorkoutMenu session={workoutMenu} personId={activePersonId} onClose={() => setWorkoutMenu(null)} />}

      {/* The destination chooser -- see PRsTab.jsx's identical `navTarget` modal, which this
          mirrors deliberately: a tapped exercise now leads two useful places (stay here, filtered,
          or jump to its progress chart) and neither is obviously the default. */}
      {navTarget && (
        <Modal title={navTarget.exerciseName} onClose={() => setNavTarget(null)} width={320}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-2)' }}>
            <Button
              variant="primary"
              fullWidth
              onClick={() => {
                handleFilterToExercise(navTarget.exerciseId, navTarget.exerciseName, navTarget.sessionId);
                setNavTarget(null);
              }}
            >
              <IconScroll size={16} />
              View this exercise&rsquo;s history
            </Button>
            <Button variant="secondary" fullWidth onClick={() => goProgress(navTarget.exerciseId)}>
              <IconTrendingUp size={16} />
              View progress
            </Button>
            {/* Muscles and the how-to video, the Log screen's "About this exercise" sheet. It
                replaces this menu rather than stacking on it: one dialog at a time. */}
            <Button
              variant="secondary"
              fullWidth
              onClick={() => {
                setPreview({ id: navTarget.exerciseId, name: navTarget.exerciseName });
                setNavTarget(null);
              }}
            >
              <IconInfo size={16} />
              About this exercise
            </Button>
          </div>
        </Modal>
      )}
      {preview && <ExercisePreviewSheet exerciseId={preview.id} exerciseName={preview.name} onClose={() => setPreview(null)} />}
    </div>
  );
}

// A workout's own ··· menu. Not greyed out offline: it only opens the builder (useSaveAsRoutine).
function WorkoutMenu({ session, personId, onClose }) {
  const saveAsRoutine = useSaveAsRoutine(personId);
  return (
    <Modal title={formatDayHeading(toLocalDateStr(session.startedAt))} onClose={onClose} align="bottom" width={480}>
      <div className="routine-menu">
        <button
          type="button"
          className="routine-menu-item pressable"
          onClick={() => {
            onClose();
            // The whole workout's, never `entries`, which a search has cut down.
            saveAsRoutine(session.entries);
          }}
        >
          <span>
            <IconClipboardList size={18} />
            Save as a routine
          </span>
          <small>Its exercises, in this order, to start again any time.</small>
        </button>
      </div>
    </Modal>
  );
}

// One workout on History. Memoized, with every prop stable across renders of the list, so drawing
// the next page (useGrowingList) renders only the new blocks: before this, each page re-rendered
// every block already drawn, and a page's cost grew with how far down the list it was (220ms ->
// 320ms at 4x throttle by the fourth page on a five-year History).
const SessionBlock = memo(function SessionBlock({
  session,
  entries,
  activePersonId,
  tagsByExerciseId,
  distanceStyles,
  catalogById,
  prSetMarks,
  prSessionMarks,
  onEdit,
  onMenu,
  onOptions,
  programIds,
  onProgram,
  setSessionRef,
  rowWidth,
}) {
  const groups = groupByRoutine(session, entries);
  const day = formatDayHeading(toLocalDateStr(session.startedAt));
  return (
    <div
      ref={(el) => setSessionRef(session.id, el)}
      className="history-block"
      // The one per-block style left inline: it differs per workout. See .history-block.
      style={{
        containIntrinsicSize: `auto ${estimatedSessionBlockHeight(groups.flatMap((group) => group.entries), rowWidth, (entry) => tagsByExerciseId.get(entry.exerciseId)?.length > 0, groups.filter(hasLabel).length, groups.filter((group) => programOf(session, group)).length)}px`,
      }}
    >
      {/* One card per workout, headed by its DATE: the page is read by day, and a routine's name as the
          heading competed with it (Nate, 2026-12-23). The routine is a quiet label over the exercises
          done in it, and what was added on the day sits in its own group below. */}
      <div className="history-card">
        <div className="history-card-head">
          <div className="history-block-heading">
            <h2 className="history-block-label">{day}</h2>
            <div className="history-block-time">{sessionTimeLabel(session)}</div>
          </div>
          <ReadOnlyWrap personId={activePersonId}>
            <button onClick={() => onEdit(session)} className="history-edit pressable">
              Edit
            </button>
          </ReadOnlyWrap>
          {onMenu && (
            <button type="button" onClick={() => onMenu(session)} className="history-more pressable" aria-label={`More: ${day}`} aria-haspopup="dialog">
              <IconEllipsis size={18} aria-hidden="true" />
            </button>
          )}
        </div>
        {groups.map((group) => (
          <div
            key={`${group.kind}-${group.name}`}
            className={isRoutine(group) ? 'history-group history-group--routine' : 'history-group'}
          >
            {hasLabel(group) && <GroupLabel group={group} program={programOf(session, group)} programIds={programIds} onProgram={(id) => onProgram(id, session.id)} />}
            {group.entries.map((entry) => {
              const entryTags = tagsByExerciseId.get(entry.exerciseId);
              const setMarks = prSetMarks.get(historyPrFlagKey(session.id, entry.exerciseId));
              return (
                <div key={entry.exerciseId} className="history-entry">
                  {/* The header line is the tap target, not the whole entry -- mirroring PRsTab's
                      row, which offers the identical two destinations (see the `navTarget` modal
                      below), but scoped to just the name+badge: the note below wants to stay
                      selectable prose, the sets aren't part of this control, and a scroll gesture
                      that terminates on a large row would otherwise fire a tap. */}
                  <button
                    onClick={() => onOptions(entry, session)}
                    aria-label={`View options for ${entry.exerciseName}`}
                    className="pressable history-entry-header"
                  >
                    <ExerciseThumb exercise={catalogById.get(entry.exerciseId) ?? { id: entry.exerciseId }} />
                    {/* The session-level record, leading the entry header rather than a set pill --
                        "the biggest session of this exercise you have ever done" belongs to the
                        whole entry. Glyph-only in its own pill (`PrBadge`'s `pill` prop): the
                        icon+word badge this replaced ran wide enough on a 390px phone to squeeze
                        the note below down to ~47px of text (see the note's own comment below).
                        Leading it, matching where a set pill's own glyph sits, rather than
                        trailing the name as before. flexShrink: 0 so a long name wraps around it
                        instead of squeezing it. */}
                    {/* This and the note belong to the exercise's whole workout, so an exercise done in two
                        routines carries them once. */}
                    {((!entry.again && prSessionMarks.get(historyPrFlagKey(session.id, entry.exerciseId))) || []).map((type) => (
                      <span
                        key={type}
                        className="history-entry-badge"
                        aria-label={`${prBadgeLabel([type])} for ${entry.exerciseName}`}
                        title={prEntryBadgeTitle(type)}
                      >
                        <PrBadge type={type} size={12} pill />
                      </span>
                    ))}
                    <span className="history-entry-name">{entry.exerciseName}</span>
                  </button>
                  {/* The disclosure indicator, centered on the WHOLE entry (header + sets),
                      matching how it centers on a PRsTab row -- not on the thin header line
                      alone, which would leave it looking pinned to the top of a taller entry
                      with a note, tags, or several sets underneath. It's a SECOND, decorative
                      hit-zone for pointer/touch users, not a second control for anyone else:
                      `aria-hidden` + `tabIndex={-1}` keep it out of the accessibility tree and
                      the keyboard tab order entirely, so a screen reader or keyboard user still
                      finds exactly one thing here -- the header button above, whose accessible
                      name already says what this leads to. `openExerciseOptions` is the same
                      function the header button calls, so the two can never open different
                      chooser targets. 40px (`.icon-btn`) rather than the usual 44px touch
                      target -- the sanctioned dense-row exception, same as every other icon-only
                      control on this list (see frontend-core.md). */}
                  <button
                    onClick={() => onOptions(entry, session)}
                    aria-hidden="true"
                    tabIndex={-1}
                    className="icon-btn pressable pressable-subtle"
                    style={exerciseChevronHitZoneStyle}
                  >
                    <IconChevronRight size={18} style={{ color: 'var(--color-faint)' }} />
                  </button>
                  {/* The note gets its OWN full-width line, under the name rather than beside it.
                      In the header row it was the only item that could shrink -- the exercise
                      name is flexShrink: 0 and the record badge has no flex props, while this
                      carried minWidth: 0 + nowrap + ellipsis -- so it absorbed the entire
                      deficit. On a 390px phone with a "Volume" badge present that left it about
                      47px of text; with a long exercise name it left the icon and nothing else.
                      A note you cannot read is the same as a note that isn't there.

                      Clamped to two lines rather than one: it wraps like prose now, and `title`
                      still carries the whole thing for a pointer device. */}
                  {entry.note && !entry.again && (
                    <div
                      title={entry.note}
                      style={{
                        display: 'flex',
                        alignItems: 'flex-start',
                        gap: 'var(--space-1)',
                        marginBottom: 6,
                        fontSize: 12,
                        fontStyle: 'italic',
                        color: 'var(--color-muted)',
                        minWidth: 0,
                      }}
                    >
                      {/* Labelled rather than aria-hidden like most icons here: it's
                          the only thing marking this line as a note, and it's what
                          the "no note, no indicator" test asserts on. */}
                      <span role="img" aria-label="Note" style={{ display: 'flex', flexShrink: 0, marginTop: 2 }}>
                        <IconNote size={12} />
                      </span>
                      <span
                        style={{
                          minWidth: 0,
                          overflow: 'hidden',
                          display: '-webkit-box',
                          WebkitBoxOrient: 'vertical',
                          WebkitLineClamp: 2,
                        }}
                      >
                        {entry.note}
                      </span>
                    </div>
                  )}
                  {entryTags?.length > 0 && (
                    <div className="history-entry-tags">
                      {entryTags.map((tag) => (
                        <span key={tag.id} className="tag-label">
                          {tag.name}
                        </span>
                      ))}
                    </div>
                  )}
                  <SetPillRow
                    sets={entry.sets}
                    prMarks={entry.setAt ? entry.setAt.map((i) => setMarks?.[i] ?? []) : setMarks}
                    distanceStyle={distanceStyles.get(entry.exerciseId)}
                  />
                </div>
              );
            })}
          </div>
        ))}
      </div>
    </div>
  );
});

const hasLabel = (group) => group.kind === 'added' || !!group.name;

// Whether a group was done in a routine: only these carry its name and the line beside them. History cached
// before the server said which exercises were added is one group under the routine's name, so it counts.
const isRoutine = (group) => group.kind !== 'added' && !!group.name;

// What a group of exercises is: the routine they were done in, or the ones added on the day.
// A routine done in a program names it and the week under its own name, and opens it. One deleted since, or not on this
// device yet, still says so and leads nowhere.
function GroupLabel({ group, program, programIds, onProgram }) {
  const added = group.kind === 'added';
  if (program) {
    const words = (
      <>
        <IconClipboardList size={16} strokeWidth={1.75} />
        <span className="history-program-text">
          <span className="history-group-name">{group.name}</span>{' '}
          <span className="history-program">
            <span className="history-group-name">{program.name}</span>
            <span className="unbroken">&nbsp;&middot; Week {program.week}</span>
          </span>
        </span>
      </>
    );
    const className = 'history-group-label history-block-routine history-group-label--program';
    if (!programIds.has(program.id)) return <div className={className}>{words}</div>;
    return (
      <button type="button" className={`${className} pressable`} onClick={() => onProgram(program.id)}>
        {words}
        <IconChevronRight size={18} className="history-program-open" aria-hidden="true" />
      </button>
    );
  }
  return (
    <div className={added ? 'history-group-label' : 'history-group-label history-block-routine'}>
      {added ? <IconPlus size={14} /> : <IconClipboardList size={16} strokeWidth={1.75} />}
      <span className="history-group-name">{added ? 'Also in this workout' : group.name}</span>
    </div>
  );
}

// The key to the badges below: one line of words, and the sheet it opens names and explains every shape.
// The shapes themselves stood here as a row of six icons until 2026-12-26 (Nate: like the other lists,
// plain words). Its accessible name is what it says.
function RecordLegend() {
  return (
    <ChartHelp
      help={RECORD_BADGES_HELP}
      trigger={(open) => (
        <button type="button" className="record-legend pressable" {...open}>
          <IconTrophy size={14} aria-hidden="true" />
          {RECORD_BADGES_HELP.label}
          <IconChevronRight size={14} aria-hidden="true" />
        </button>
      )}
    />
  );
}

// Was --color-faint (2.07:1 -- effectively unreadable). Empty-state copy is body text
// and belongs on --color-muted; see the token comments in index.css.

// The vertical rhythm (design-system.md's "Vertical rhythm"): controls --space-3 apart, the
// controls block --space-6 above the list, a heading --space-2 above what it heads, and one session
// --space-5 above the next. These were 20/18/14/22/10px, none of them the same gap twice.
const controlsBlockStyle = {
  display: 'flex',
  flexDirection: 'column',
  gap: 'var(--space-3)',
  marginBottom: 'var(--space-6)',
};

// The workout blocks' styles are classes in index.css ("History's workout list"), not style
// objects: React applies an inline style one property at a time, which was ~40% of the script time
// drawing a page of workouts. Only what differs per workout stays inline: its estimated height
// (blockHeightEstimate.js).

// Floating over the entry's own reserved right-hand padding (.history-entry's padding-right),
// vertically centered on the WHOLE entry rather than flexed alongside the header line --
// `position: absolute` is what lets it read against the entry's full height (header + sets)
// instead of just the thin line its sibling button occupies. 40px, matching `.icon-btn`'s
// dense-row touch target (see frontend-core.md) rather than the usual 44px. Inline rather than a
// class on purpose: as a class, its transform would lose to .pressable:active's press scale, and
// the chevron would jump half its height on every tap.
const exerciseChevronHitZoneStyle = {
  position: 'absolute',
  top: '50%',
  right: 0,
  transform: 'translateY(-50%)',
};

// The empty History's drawings (N21).
const EMPTY_FAN = ['barbell-bench-press', 'barbell-back-squat', 'barbell-deadlift'];
