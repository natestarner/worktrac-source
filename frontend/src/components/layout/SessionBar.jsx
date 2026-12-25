import { useEffect, useLayoutEffect } from 'react';
import { queryClient } from '../../lib/queryClient';
import { tryForceUpdate } from '../../lib/swUpdate';
import { useAppState } from '../../context/AppStateContext';
import { useUI } from '../../context/UIContext';
import { useLiveSession } from '../../hooks/useLiveSession';
import { useRunningRoutine } from '../../hooks/useRunningRoutine';
import { allowScreenSleep, keepScreenAwake } from '../../lib/native';
import { useRestTimerPreference } from '../../hooks/useRestTimerPreference';
import { DEFAULT_REST_TARGET_SECONDS } from '../../utils/restTarget';
import { formatRestTime, startedLabel } from '../../utils/datetime';
import { askForReviewAfterWorkout } from '../../lib/reviewPrompt';
import EndWorkoutSheet from '../shared/EndWorkoutSheet';
import Button from '../shared/Button';
import ReadOnlyWrap from '../shared/ReadOnlyWrap';
import { IconTimer } from '../shared/icons';
import { useExerciseScreen } from '../log/useExerciseScreen';
import { useTimedPlay } from '../../context/TimedPlayContext';
import PlayingBar from '../timed/PlayingBar';
import { routineQuestion } from '../../utils/routineProgress';
import RoutineBar from './RoutineBar';

// The bottom chrome: one fixed bar carrying the active person's session state, their rest progress,
// and the way out of the workout. It replaces TWO things -- LogTab's in-flow "Session in progress"
// card (which mounted at the top of the tab the instant a set was logged, shoving the primary button
// out from under the thumb) and the floating RestTimerBar (which hovered over whatever happened to
// be at the bottom of the scroll, including that same button).
//
// Mounted app-wide in AppShell, not inside LogTab, for the same reason the rest timer was: the
// session is per-person app state, so ending a workout or reading rest progress has to work from
// History/PRs/Trends too. It renders NOTHING unless the active person has a live session, and
// .app-shell only reserves space for it while it is mounted.
//
// Nothing here branches on connectivity. `liveSession` includes the provisional
// `{ id: null, startedAt: <clientLoggedAt> }` that logSetMutation.onMutate seeds while offline, so
// the bar appears instantly with an honest start time in every connectivity mode; the rest timer is
// a client-side wall clock with no network dependency at all.
export default function SessionBar() {
  const { activePersonId, editingSession, endRoutine } = useAppState();
  const { closeExercise } = useExerciseScreen();
  const { session, refetch: refetchLiveSession } = useLiveSession(activePersonId);
  // The end-workout sheet: `{ personId, ended, routine }` while it is open, or null. `ended` flips
  // at the End tap, after which the sheet outlives the bar it was opened from. In UIContext so the
  // routine card (LogTab) can open the same sheet as its routine question; it is still rendered,
  // and everything after it still handled, here.
  const { restTimers, showToast, endSheet, setEndSheet } = useUI();
  const [restEnabled] = useRestTimerPreference(activePersonId);
  // While a routine runs, End workout asks the routine's question, so ending a routine always looks
  // the same however it is reached (Nate, 2026-12-06). It used to end the routine silently.
  const running = useRunningRoutine(activePersonId);

  // Editing a past session is an editor, not a live session -- and its own date/time card stays in
  // flow in LogTab, because it is a form rather than a status. Mirrors the condition the banner
  // this replaces used (`!editingSession && liveSession`).
  const visible = !editingSession && !!session;
  // A timed routine playing (or waiting for its review) on this device: the bar becomes the playing
  // bar (components/timed/PlayingBar.jsx), whoever is on screen, since the run is the device's and
  // not one person's. Same box, same height, same reservation; the rest timer's readout goes with the
  // session's, because the player is the one clock while it plays.
  const { run: timedRun } = useTimedPlay();
  const playing = !!timedRun;
  // A self-paced routine takes the bar's contents the same way (RoutineBar.jsx), from the moment it
  // starts: on a phone Next is only here, and the first set (which opens the workout) comes later.
  const inRoutine = !editingSession && !!running;
  const shown = visible || playing || inRoutine;

  // Reserve the space this bar occupies, so it can never cover the end of a tab -- above all the
  // full-width "Log set" button, the most-clicked control in the e2e suite. A fixed overlay that
  // merely floats over content is how #176 produced seven unrelated specs failing on
  // "intercepts pointer events".
  //
  // Set on documentElement rather than as a class on .app-shell because custom properties only
  // inherit DOWNWARD and one of the three consumers -- ServiceWorkerUpdater -- is mounted in
  // App.jsx, outside the shell. At bottom:16px and z-1000 it would otherwise paint straight over
  // "End workout". The other two are .app-shell's own padding and the toast, which used to land at
  // the same coordinates as the rest timer this bar replaces and blank it for 3.2s.
  //
  // Owned here rather than in AppShell so the component that decides whether the bar is on screen
  // is the same one that reserves room for it; they cannot drift apart.
  useEffect(() => {
    if (!shown) return undefined;
    const root = document.documentElement;
    // The mini player is the session bar's height (Duet loop 4), so one height serves both.
    root.style.setProperty('--bottom-bar-height', 'var(--session-bar-height)');
    return () => root.style.removeProperty('--bottom-bar-height');
  }, [shown]);

  // The screen stays on while this bar is on screen -- i.e. while the active person is mid-workout --
  // so an iPad propped against a rack doesn't lock between sets. The App Store app only (a no-op on
  // the web), and iOS releases it whenever the app goes to the background. Owned here for the same
  // reason as the reservation above: the component that decides the workout is on screen decides.
  // A timed routine keeps it on too, on the player as much as anywhere (the plan's keep-awake): the
  // bar is still mounted there, only hidden by the full page.
  //
  // Not for a routine with no workout yet: one started and forgotten would hold the screen on.
  const keepAwake = visible || playing;
  useEffect(() => {
    if (!keepAwake) return undefined;
    keepScreenAwake();
    return () => {
      allowScreenSleep();
    };
  }, [keepAwake]);

  // A sheet still asking "End this workout?" when the workout ends some other way (another device's
  // End, seen on a refetch) has nothing left to ask about. It used to live inside the bar and went
  // with it; it now outlives the bar, so it is closed here instead -- in a LAYOUT effect, before
  // the browser paints, so no frame ever draws the orphaned question (the state is the provider's
  // now, and setting a parent's state during render is not allowed). The End tap itself never
  // lands here: it marks the sheet `ended` in the same event that clears the bar.
  //
  // A routine's question stays open: it still has "End routine only" and "Back to routine" to
  // offer, and it can be opened with no workout at all (a routine started, nothing logged yet). It
  // simply stops offering to end a workout that is not there (`canEndWorkout`).
  useLayoutEffect(() => {
    if (endSheet && !endSheet.ended && !endSheet.routine && !visible) setEndSheet(null);
  }, [endSheet, visible, setEndSheet]);

  // The End tap itself. The sheet has already captured the card and queued the END_WORKOUT write.
  function handleEnded({ hadSets, staysOpen }) {
    setEndSheet((sheet) => sheet && { ...sheet, ended: true });
    endRoutine();
    // Ending a workout returns this person to their Log page: from the exercise screen at once,
    // from any other tab the next time they open Log.
    closeExercise();
    refetchLiveSession();
    // A workout with nothing in it (a mis-tap, every set deleted) has no card to show, so it gets
    // the plain sentence -- congratulating it would be worse. One WITH sets showed its card before
    // the tap, and when the sheet then closes the page simply reset (1.5 test pass), so it says where
    // the workout went. When the sheet stays open as "Workout done", that is the confirmation and
    // the sheet replaces the toast.
    if (!hadSets) showToast('Workout ended. Logging a set anytime starts a new one.');
    else if (!staysOpen) showToast('Workout saved to History.');
  }

  // Everything that used to happen at the End tap and would land ON the sheet happens as it closes
  // after the End: the App Store rating ask, and the forced update, which reloads the page -- at the
  // tap it took the sheet with it. Every exit after the End (End itself when nothing is asked, the
  // X, Escape, "Just me", the add-person dialog) is this one callback.
  function handleClosedAfterEnd({ reviewDue }) {
    const sheet = endSheet;
    setEndSheet(null);
    if (!sheet) return;
    askForReviewAfterWorkout({ due: reviewDue });
    // An explicit "I'm done with this session" signal -- one of the forced-reload trigger points
    // (guarded: a no-op if the END_WORKOUT write itself, or anything else for this person, is
    // still in flight and not yet durable). See swUpdate.js.
    tryForceUpdate(queryClient, sheet.personId);
  }

  // Rendered even once the bar itself is gone: ending the workout is exactly what hides the bar,
  // and the sheet's "Workout done" state is what follows it. Modal portals onto document.body, so
  // its place in this tree draws nothing -- but it keeps ONE place in it (the fragment's second
  // child, bar or no bar), so the bar going under it can never remount the sheet and drop its state.
  // "End routine only": the routine card goes, the workout carries on, and the person stays exactly
  // where they are -- END_ROUTINE leaves the open exercise alone (log-screen.md).
  // The routine's sheet has already shown what was done, so it closes: one sheet (Nate, 2026-12-06).
  function handleEndRoutineOnly() {
    setEndSheet(null);
    endRoutine();
  }

  const sheet = endSheet && (
    <EndWorkoutSheet
      personId={endSheet.personId}
      sessionId={session?.id ?? null}
      routine={endSheet.routine}
      alsoEnds={endSheet.alsoEnds}
      canEndWorkout={visible || !!endSheet.ended}
      onCancel={() => setEndSheet(null)}
      onEndRoutineOnly={handleEndRoutineOnly}
      onEnded={handleEnded}
      onClose={handleClosedAfterEnd}
    />
  );

  if (playing) {
    return (
      <>
        <PlayingBar />
        {sheet}
      </>
    );
  }

  if (!visible && !inRoutine) {
    return (
      <>
        {null}
        {sheet}
      </>
    );
  }

  function askToEnd() {
    setEndSheet({ personId: activePersonId, ended: false, routine: running ? routineQuestion(running.routine, running.progress) : null });
  }

  const restTimer = restEnabled ? restTimers[activePersonId] : null;
  const targetSeconds = restTimer?.targetSeconds || DEFAULT_REST_TARGET_SECONDS;
  const elapsed = restTimer?.elapsed ?? 0;
  // Overrun is the number the old countdown destroyed: vanishing at zero made "went at 0:90" and
  // "sat there for five minutes" look identical, though rest_seconds records the difference.
  const overSeconds = Math.max(0, elapsed - targetSeconds);
  const progress = restTimer ? Math.min(1, elapsed / targetSeconds) : 0;

  // The bar's numbers are bare digits on purpose -- Playwright's getByText is a case-insensitive
  // SUBSTRING, so a visible "Rest" here would collide with Settings' "Rest timer" toggle, and this
  // bar is on screen on the Settings tab too. The meaning is carried visually by IconTimer and
  // programmatically by this label, following the live-session dot's role="img" + aria-label
  // pattern on the person pill. Deliberately NOT in a live region: a number that changes every
  // second inside aria-live spams a screen reader for the whole rest period.
  const restLabel =
    overSeconds > 0
      ? `Rest ${formatRestTime(elapsed)}, ${formatRestTime(overSeconds)} past target`
      : `Rest ${formatRestTime(elapsed)}`;

  return (
    <>
      <div className="session-bar" role="region" aria-label="Workout session">
        <div className="session-bar-progress" style={{ width: `${progress * 100}%` }} aria-hidden="true" />
        {running ? (
          <RoutineBar
            run={running}
            personId={activePersonId}
            rest={restTimer ? { elapsed, over: overSeconds, label: restLabel } : null}
            onFinish={askToEnd}
            onEndWorkout={visible ? askToEnd : null}
          />
        ) : (
        <div className="session-bar-row">
          {/* Three spans, ONE text: "Session in progress · started 10:27 PM" stays the element's
              text content everywhere (tests and screen readers read it whole). On a phone the CSS
              stacks the start time under the label instead of truncating it -- at 390px the single
              line ran out of room the moment the rest timer appeared ("started 1…"). The bar's
              height does not change, so nothing above it moves when the timer starts. */}
          <span className="session-bar-status">
            <span className="session-bar-status-label">Session in progress</span>
            {session.startedAt && (
              <>
                <span className="session-bar-status-sep">{' \u00b7 '}</span>
                <span className="session-bar-status-when">started {startedLabel(session.startedAt)}</span>
              </>
            )}
          </span>
          {restTimer && (
            <span className="session-bar-rest" role="img" aria-label={restLabel}>
              <IconTimer size={14} />
              <span>{formatRestTime(elapsed)}</span>
              {overSeconds > 0 && (
                <span className="session-bar-over">
                  {'\u00b7 '}
                  {formatRestTime(overSeconds)} over
                </span>
              )}
            </span>
          )}
          {/* Muted rather than the ghost variant's accent text, exactly as "End routine" is: this is a
              relocation of the old banner's control, not a promotion of it, and an accent-coloured
              control here would compete with "Log set" a few pixels above. */}
          {/* Ending a workout closes someone's live session, so it follows the same rule as every
              other write on their data. A member watching a sibling's session tick along must not be
              able to end it. */}
          <ReadOnlyWrap personId={activePersonId}>
            <Button
              variant="ghost"
              size="sm"
              onClick={askToEnd}
              style={{ color: 'var(--color-muted)', flexShrink: 0 }}
            >
              End workout
            </Button>
          </ReadOnlyWrap>
        </div>
        )}
      </div>
      {sheet}
    </>
  );
}
