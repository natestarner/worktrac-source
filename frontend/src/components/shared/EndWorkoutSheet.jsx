import { useMemo, useState } from 'react';
import { queryClient, enqueueOutboxWrite, pendingLiveSetCreates, END_WORKOUT_MUTATION_KEY } from '../../lib/queryClient';
import { queryKeys } from '../../api/queryKeys';
import { markCreatesEnded, markSessionEnded } from '../../lib/endedSessions';
import { tryHaptic } from '../../lib/haptics';
import { noteWorkoutEnded } from '../../lib/reviewPrompt';
import { declineHouseholdAsk, isHouseholdAskDeclined } from '../../lib/householdAsk';
import { useAppState } from '../../context/AppStateContext';
import { useAuth } from '../../context/AuthContext';
import { useUI } from '../../context/UIContext';
import { useAccountAccess } from '../../hooks/useAccountAccess';
import { useMediaQuery } from '../../hooks/useMediaQuery';
import { useSessionRecap } from '../../hooks/useSessionRecap';
import { useRoutines } from '../../hooks/useRoutines';
import { LIVE_WORKOUT_ID, VIEWER_ZONE, useStatsFromHistory } from '../../hooks/useStatsFromHistory';
import { accountVocab } from '../../utils/accountVocab';
import { localeFormat } from '../../utils/datetime';
import { sessionElapsedMs, sessionRecapTiles } from '../../utils/sessionRecap';
import { workoutHeadline, workoutRecords } from '../../utils/workoutHeadline';
import { formatRunLength, nthTimeOf, ordinal, secondsBetween } from '../../utils/routineRuns';
import lockupOnDark from '../../assets/huddle-lockup-horizontal-ondark.svg';
import AddPersonModal from './AddPersonModal';
import Button from './Button';
import HuddleMark from './HuddleMark';
import Modal from './Modal';
import OfflineDisabledWrap from './OfflineDisabledWrap';
import ReadOnlyWrap from './ReadOnlyWrap';

// What "End workout" on the session bar opens: ONE sheet that asks the question and shows the
// workout as a Huddle card while it asks. It replaced two dialogs in a row -- an "End this
// workout?" confirm that already named the numbers, then a "Workout done" sheet that named them
// again -- which read as the same popup twice.
//
// ## Two states, one dialog
//
//   asking  "End this workout?" -- the card, the reassurance that logging again simply starts a new
//           workout, Cancel and End workout. Every exit but End (Cancel, the X, Escape) is
//           `onCancel`, and nothing has happened.
//   done    "Workout done" -- the SAME card, frozen at the End tap, and the one question that
//           matters most to a new account: "who else trains with you?". Shown only when that
//           question is due (a one-person household, an owner, not yet answered "Just me"). With
//           nothing to ask, End closes the sheet at once: the card has already been read.
//
// The routine card's Finish/End routine -- and End workout on the bar while a routine is running --
// opens the asking state in a routine form (`routine` set): "End {name}?", the routine's status, and
// three choices in place of Cancel / End workout (RoutineActions, below). No card there: what
// follows the choice shows what was done (Nate, 2026-12-06, after the card showed twice in a row).
//
// ## What follows the End, as screens in order (`stages`)
//
//   plain End                    nothing more (the question showed the card), or "Workout done"
//                                with the card when "who else trains with you?" is due
//   a routine, with a set in it  Routine complete ("{name} complete": time, who, Nth time, new
//                                bests). After "End routine only" its Done closes and the workout
//                                carries on. After "& workout" its Done closes too when the workout
//                                was the routine and nothing else (`run.freshWorkout`: no workout
//                                under way when it started), with "Workout saved to History."; when
//                                it held more, "Workout done" and the card for the WHOLE workout
//                                follow, since nothing has shown it yet
//   a routine, no set in it      "Workout done" and the card, when the workout has sets of its own
//
// The household question rides on the last screen shown.
//
// A workout with nothing in it (a mis-tap, every set deleted) gets no card -- "0 exercises · 0
// sets" would be worse than nothing -- and SessionBar says the plain sentence after the End.
//
// ## The card is live while asking, and frozen at the End tap
//
// Asking, the numbers and the headline are read on every render, from the workout still live in
// useSessionRecap and in useStatsFromHistory's fold. At the End tap they are captured, BEFORE the
// tap clears the live session: after it, a recount reports an empty workout, and the headline
// misses the workout in every degraded mode, because its queued sets leave the live fold and
// History does not have them yet (frontend-core.md; parity-session-recap's "names a new best").
// The done state renders only the captured copy.
//
// ## Closing after the End is the one exit, and SessionBar owns what follows it
//
// The App Store rating ask and the service worker's forced update wait for the sheet to close --
// at the tap, Apple's sheet would cover ours and the forced update would reload the page out from
// under it. So every way out after the End (End itself when nothing is asked, the X, Escape,
// "Just me", and finishing or cancelling the add-person dialog) is `onClose({ reviewDue })`,
// exactly once. The rating COUNT stays at the tap (noteWorkoutEnded, synchronous), so a reload with
// the sheet open cannot lose it.
//
// ## Nothing reads connectivity
//
// The sheet is the same in every mode (parity-session-recap.spec.ts). Only "Add a person" is gated,
// through the same OfflineDisabledWrap the person bar uses, because adding a person is a Tier-3
// write.
//
// ## A sheet on a phone, a dialog elsewhere
//
// The same compact/regular split as DatePickerSheet: a bottom sheet on a phone, in thumb reach; a
// centred dialog on an iPad or a desktop, where a sheet would be a strip glued to the bottom of a
// large screen.
const SHEET_MAX_WIDTH = 420;
const DIALOG_WIDTH = 380;
const CARD_DATE = { weekday: 'short', month: 'short', day: 'numeric' };

// The sentence, with its `emphasis` (a substring of it, or null) set in the highlight colour.
function Headline({ text, emphasis }) {
  const at = emphasis ? text.indexOf(emphasis) : -1;
  return (
    <p className="brand-card__headline">
      {at < 0 ? (
        text
      ) : (
        <>
          {text.slice(0, at)}
          <em>{emphasis}</em>
          {text.slice(at + emphasis.length)}
        </>
      )}
    </p>
  );
}

// Charcoal, the on-dark lockup, whose workout and when, then the numbers (.brand-card in
// index.css; the --brand-card-* tokens). The same object in light and dark mode, like the
// home-screen icon it matches. The mark in its corner is HuddleMark, never a third copy of the
// geometry (frontend-core.md), with its hairline pinned off: the ground is dark in both themes.
function WorkoutCard({ personName, date, tiles, headline }) {
  return (
    <div className="brand-card" style={{ marginBottom: 'var(--space-5)' }}>
      <HuddleMark size={112} hairline="transparent" className="brand-card__mark" />
      <div className="brand-card__top">
        <img src={lockupOnDark} alt="Huddle" className="brand-card__lockup" />
        <div className="brand-card__who">
          {personName && <div className="brand-card__name">{personName}</div>}
          {date}
        </div>
      </div>
      {/* The one true thing worth saying about this workout (utils/workoutHeadline.js), with the
          words that carry the news in the mark's amber. Absent whenever nothing can honestly be
          said -- History not on this device, say -- and then the card is the numbers alone. */}
      {headline && <Headline {...headline} />}
      <div className="brand-card__stats">
        {tiles.map((tile) => (
          <div key={tile.label} className="brand-card__stat">
            <span className="brand-card__value">{tile.value}</span>
            <span className="brand-card__label">{tile.label}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

// The routine card's question (Finish routine and End routine both open it, identically, Nate
// 2026-12-03; so does the bar's End workout while a routine runs, 2026-12-06). Three things a person may want, and each button names what it ENDS, because a
// routine and a workout read as one thing until the choice sets them side by side:
//
//   End routine & workout  the End tap above, exactly -- no second "are you sure?"
//   End routine only       the routine card goes, the workout carries on (onEndRoutineOnly)
//   Back to routine        nothing changes (onCancel, like the X and Escape)
//
// Stacked, not side by side: three do not fit across a phone. No card here (it was, and then
// showed again on Routine complete straight after): whatever is chosen, the screens that follow
// show what was done, and the card itself whenever the workout held more than the routine.
//
// With no workout to end (`canEndWorkout` false: a routine started and nothing logged yet, or a
// past workout being edited, which the live session's End must never touch), only the routine
// can end, so the first button goes and "only" with it.

// Routine complete (phase 1d): what follows the routine question when the run had a set in it.
// The time, who did it, which time this is, and any new records as quiet lines -- captured at the
// tap like the card, from what the device holds, so it reads the same with or without a signal.
function RoutineComplete({ complete }) {
  const facts = [formatRunLength(complete.seconds), complete.who, complete.nth ? `${ordinal(complete.nth)} time` : null]
    .filter(Boolean)
    .join(' · ');
  return (
    <div className="routine-complete">
      {facts && <p className="routine-complete-facts">{facts}</p>}
      {complete.records.length > 0 && (
        <ul className="routine-complete-records" aria-label="New records">
          {complete.records.map((name) => (
            <li key={name}>New best on {name}</li>
          ))}
        </ul>
      )}
    </div>
  );
}

function RoutineActions({ personId, canEndWorkout, onEndBoth, onEndRoutineOnly, onBack }) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-2)' }}>
      {canEndWorkout && (
        <ReadOnlyWrap personId={personId}>
          <Button variant="primary" size="lg" onClick={onEndBoth}>
            End routine &amp; workout
          </Button>
        </ReadOnlyWrap>
      )}
      <Button variant={canEndWorkout ? 'secondary' : 'primary'} size="lg" onClick={onEndRoutineOnly}>
        {canEndWorkout ? 'End routine only' : 'End routine'}
      </Button>
      <Button variant="ghost" size="lg" onClick={onBack}>
        Back to routine
      </Button>
    </div>
  );
}

export default function EndWorkoutSheet({
  personId,
  sessionId,
  routine = null,
  canEndWorkout = true,
  onCancel,
  onEndRoutineOnly,
  onEnded,
  onClose,
}) {
  const { clearRestTimer } = useUI();
  const { setRestTimer, activePersonId, routineRun } = useAppState();
  // The run being ended (phase 1d) -- the active person's, which is who the routine question is
  // always opened for. Read live and captured at the tap: ending the routine clears it.
  const run = routineRun && activePersonId === personId ? routineRun : null;
  const { routines } = useRoutines(personId);
  const { people, account } = useAuth();
  const { isMember } = useAccountAccess();
  const compact = useMediaQuery('(max-width: 599px)');
  const { exerciseCount, setCount, startedAt } = useSessionRecap(personId);
  // The PRs board's and Trends' own fold, with this workout still live in it.
  const stats = useStatsFromHistory(personId);
  // `{ tiles, headline, reviewDue }` captured at the End tap, or null until the workout is ended.
  const [done, setDone] = useState(null);
  // The Routine complete screen's facts, captured when the routine is ended, or null.
  const [complete, setComplete] = useState(null);
  // The screens still to show after the choice, in order ('complete', 'card'); the first is on
  // screen. Empty while asking.
  const [stages, setStages] = useState([]);
  const stage = stages[0] ?? null;
  const [addingPerson, setAddingPerson] = useState(false);
  // The moment the sheet opened: the card's date, and the "now" its headline is judged against.
  const [openedAt] = useState(() => Date.now());
  const today = localeFormat(new Date(openedAt), CARD_DATE);
  const vocab = accountVocab(account?.vocab);
  const personName = people?.find((p) => p.id === personId)?.name;

  const summary = { exerciseCount, setCount, elapsedMs: sessionElapsedMs(startedAt) };
  // Null whenever there is nothing worth reporting: then there is no card at all.
  const tiles = sessionRecapTiles(summary);
  // The workout's trend points carry its id, or LIVE_WORKOUT_ID while it has none -- the same id
  // the fold gave it.
  const workoutId = sessionId ?? LIVE_WORKOUT_ID;
  const hasSets = tiles != null;
  const headline = useMemo(
    () =>
      hasSets
        ? workoutHeadline(stats.digests, {
            workoutId,
            ready: stats.status === 'ready',
            zone: VIEWER_ZONE,
            now: openedAt,
            windowStart: stats.historyWindow?.windowStart ?? null,
            hiddenSessions: stats.historyWindow?.hiddenSessions ?? 0,
          })
        : null,
    [hasSets, stats.digests, stats.status, stats.historyWindow, workoutId, openedAt],
  );

  // Routine complete's facts, at the tap: only for a routine with a set logged in it (a run the
  // server will count). "Nth time" comes from the Routines list's count, plus this run unless the
  // list already counted it (nthTimeOf). New bests are the workout's -- the same thing when the
  // workout is the routine; when it began before the routine, only the routine's own exercises, so
  // a best from before it started is not called the routine's (the workout's card has it).
  function captureComplete() {
    if (!routine?.hadSets || !run) return null;
    const ran = routines.find((r) => r.id === run.routineId);
    const records = workoutRecords(stats.digests, {
      workoutId,
      ready: stats.status === 'ready',
      onlyExerciseIds: run.freshWorkout ? null : new Set((ran?.exercises ?? []).map((e) => e.exerciseId)),
    });
    return {
      name: routine.name,
      seconds: secondsBetween(run.startedAt, new Date().toISOString()),
      who: personName ?? null,
      nth: nthTimeOf(ran, run.key),
      records,
    };
  }

  // "End routine only" (or "End routine"): the routine ends and the workout carries on. With a run
  // to report, the sheet stays open as Routine complete; its Done then closes it with nothing more.
  function handleEndRoutineOnly() {
    const captured = captureComplete();
    onEndRoutineOnly({ staysOpen: !!captured });
    if (captured) {
      setComplete(captured);
      setStages(['complete']);
    }
  }

  // Only while the household is one person, only for whoever can add one (MANAGE_PEOPLE is
  // owner-only, and PersonPillBar hides its button from a member for the same reason), and only
  // until it has been answered. A second person answers it; so does "Just me", which is
  // remembered -- without it, someone who trains alone was asked after every workout, forever.
  const askForPerson = !isMember && (people?.length ?? 0) === 1 && !isHouseholdAskDeclined(account?.id);

  function handleEnd() {
    // Captured first, while the workout is still live in every cache it is read from.
    const captured = { tiles, headline };
    const completed = routine ? captureComplete() : null;
    // Record the ended id SYNCHRONOUSLY before touching the query cache. The cache clear below only
    // reaches disk on the persister's next throttled tick, so a silent service-worker reload can
    // restore this finished session and -- because it carries a real id -- have it treated as live.
    // See endedSessions.js; useLiveSession consults this marker.
    const endedId = queryClient.getQueryData(queryKeys.liveSession(personId))?.id;
    markSessionEnded(personId, endedId);
    // No id yet -- the workout's sets have not synced, so its session does not exist on this device
    // under any id. Record the sets instead, so the session they create is marked ended the moment
    // it lands rather than written back as live (see endedSessions.js#markCreatesEnded). A known id
    // is already covered above, so this runs only for the placeholder.
    if (endedId == null) markCreatesEnded(personId, pendingLiveSetCreates(queryClient, personId));
    // Optimistically clear the live session so the green dot and the session bar clear instantly --
    // offline included, where the durable end-workout write only settles on reconnect.
    queryClient.setQueryData(queryKeys.liveSession(personId), null);
    // Both copies, in the same synchronous step. Clearing only the in-memory one leaves the
    // persisted start behind for AppShell to resume on the next mount -- a rest timer for a workout
    // that is over, which is the same class of resurrection endedSessions.js exists to prevent for
    // the live session itself.
    clearRestTimer(personId);
    setRestTimer({});
    // The tap's time travels with the write, so the workout ends when it was ended, not when the
    // queued end reaches the server.
    enqueueOutboxWrite(END_WORKOUT_MUTATION_KEY, { personId, endedAt: new Date().toISOString() });
    // A softer tick than the PR's double tap: finishing is an acknowledgement, not a fanfare.
    tryHaptic('complete');
    // Counted here, at the tap, so a reload with the sheet open cannot lose it; the App Store
    // rating ask itself waits until the sheet closes (SessionBar). On the schedule in
    // lib/reviewPrompt.js (3rd workout, then every 5th); a no-op on the web.
    const reviewDue = noteWorkoutEnded({ setCount });
    const hadSets = !!captured.tiles;
    // The screens that follow (the table at the top). The card follows a routine only when nothing
    // has shown it: the routine question has none, and Routine complete is the routine's.
    let next;
    if (completed) next = hadSets && !run?.freshWorkout ? ['complete', 'card'] : ['complete'];
    else if (routine) next = hadSets ? ['card'] : [];
    else next = hadSets && askForPerson ? ['card'] : [];
    // staysOpen: a screen follows, so SessionBar adds no toast now (close says whether it should).
    const staysOpen = next.length > 0;
    onEnded({ hadSets, staysOpen });
    if (completed) setComplete(completed);
    if (staysOpen) {
      setDone({ ...captured, reviewDue });
      setStages(next);
    } else {
      onClose({ reviewDue });
    }
  }

  // Every way out after the End. `saved`: the workout had sets and its card is not what is being
  // closed, so SessionBar says where it went ("Workout saved to History.").
  const close = () => onClose({ reviewDue: done?.reviewDue ?? false, saved: !!done?.tiles && stage !== 'card' });

  function justMe() {
    declineHouseholdAsk(account?.id);
    close();
  }

  if (addingPerson) return <AddPersonModal onClose={close} />;

  // The card: live on the plain question, captured on "Workout done", and nowhere else. No workout
  // to end, no card: whatever the recap counts belongs to a live session this sheet has been told
  // is not there (or is not the one on screen).
  const card =
    stage === 'card' ? done : !stage && !routine && tiles && canEndWorkout ? { tiles, headline } : null;
  const asking =
    stage === 'complete'
      ? `${complete.name} complete`
      : stage === 'card'
        ? 'Workout done'
        : routine
          ? `End ${routine.name}?`
          : 'End this workout?';
  // The household question, on the last screen after the End.
  const askingForPerson = !!(done?.tiles && askForPerson && stages.length === 1);
  // Done on a screen with another after it shows the next; on the last, it closes.
  const finishStage = stages.length > 1 ? () => setStages((s) => s.slice(1)) : done ? close : onCancel;

  return (
    <Modal
      title={asking}
      onClose={done ? close : onCancel}
      align={compact ? 'bottom' : 'center'}
      width={compact ? SHEET_MAX_WIDTH : DIALOG_WIDTH}
    >
      {stage === 'complete' && <RoutineComplete complete={complete} />}

      {routine && !stage && (
        <p
          style={{
            margin: '0 0 var(--space-3)',
            fontSize: 'var(--text-sm)',
            fontWeight: 'var(--weight-semibold)',
            color: 'var(--color-muted)',
          }}
        >
          {routine.status}
        </p>
      )}

      {card && <WorkoutCard personName={personName} date={today} tiles={card.tiles} headline={card.headline} />}

      {stage && !askingForPerson ? (
        <Button variant="primary" size="lg" onClick={finishStage} style={{ width: '100%' }}>
          Done
        </Button>
      ) : routine && !stage ? (
        <>
          {canEndWorkout && (
            <p style={{ margin: '0 0 var(--space-5)', fontSize: 'var(--text-sm)', color: 'var(--color-muted)' }}>
              Your workout keeps going until you end it.
            </p>
          )}
          <RoutineActions
            personId={personId}
            canEndWorkout={canEndWorkout}
            onEndBoth={handleEnd}
            onEndRoutineOnly={handleEndRoutineOnly}
            onBack={onCancel}
          />
        </>
      ) : askingForPerson ? (
        <div>
          <p style={{ margin: '0 0 var(--space-1)', fontSize: 'var(--text-md)', fontWeight: 'var(--weight-semibold)' }}>
            Who else trains with you?
          </p>
          <p style={{ margin: '0 0 var(--space-4)', fontSize: 'var(--text-sm)', color: 'var(--color-muted)' }}>
            Add them to your {vocab.account}. Everyone’s numbers stay separate.
          </p>
          {/* The question's two answers, side by side; either one closes the sheet. "Just me" is
              not offline-gated: it writes only to this device. */}
          <div style={{ display: 'flex', gap: 'var(--space-2)' }}>
            <OfflineDisabledWrap message="Adding a person needs a connection.">
              <Button variant="primary" size="lg" onClick={() => setAddingPerson(true)} style={{ flex: 1 }}>
                Add a person
              </Button>
            </OfflineDisabledWrap>
            <Button variant="secondary" size="lg" onClick={justMe} style={{ flex: 1 }}>
              Just me
            </Button>
          </div>
        </div>
      ) : (
        <>
          <p style={{ margin: '0 0 var(--space-5)', fontSize: 'var(--text-sm)', color: 'var(--color-muted)' }}>
            You can keep going any time. Logging another set later will simply start a new workout.
          </p>
          <div style={{ display: 'flex', gap: 'var(--space-2)' }}>
            <Button variant="secondary" size="lg" onClick={onCancel} style={{ flex: 1 }}>
              Cancel
            </Button>
            <Button variant="primary" size="lg" onClick={handleEnd} style={{ flex: 1 }}>
              End workout
            </Button>
          </div>
        </>
      )}
    </Modal>
  );
}
