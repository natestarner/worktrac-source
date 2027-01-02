import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { endWorkoutNow } from '../../lib/endWorkout';
import { tryHaptic } from '../../lib/haptics';
import { flattenHistory } from '../../lib/historySync';
import { noteWorkoutEnded } from '../../lib/reviewPrompt';
import { useAppState } from '../../context/AppStateContext';
import { useAuth } from '../../context/AuthContext';
import { useUI } from '../../context/UIContext';
import { useHouseholdAsk } from '../../hooks/useHouseholdAsk';
import { useLiveSession } from '../../hooks/useLiveSession';
import { useMediaQuery } from '../../hooks/useMediaQuery';
import { usePrograms } from '../../hooks/usePrograms';
import { useSettled } from '../../hooks/useSettled';
import { useSomebodyElse } from '../../hooks/useSomebodyElse';
import { useWorkoutCard } from '../../hooks/useWorkoutCard';
import { useRoutines } from '../../hooks/useRoutines';
import { localeFormat } from '../../utils/datetime';
import { ENTRY } from '../../utils/programPlan';
import { possessive } from '../../utils/routineUpdate';
import { runElapsedMs, sessionElapsedMs, sessionRecapTiles } from '../../utils/sessionRecap';
import { workoutRecords } from '../../utils/workoutHeadline';
import { nthTimeOf, ordinal } from '../../utils/routineRuns';
import ProgramFinish from '../programs/ProgramFinish';
import { useProgramAfter } from '../programs/useProgramAfter';
import { usedRoutine } from '../routines/workoutDraft';
import { fileAway } from './finishMotion';
import AddPersonModal from './AddPersonModal';
import AddPersonRow from './AddPersonRow';
import BeatNextTime from './BeatNextTime';
import Button from './Button';
import Modal from './Modal';
import ReadOnlyWrap from './ReadOnlyWrap';
import WorkoutCard from './WorkoutCard';
import { IconClipboardList } from './icons';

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
//   done    "Workout done" -- the SAME card, frozen at the End tap, over what to come back for:
//           "Beat these next time" (Nate, 2026-12-30), up to three lifts with the set that would be
//           a PR (utils/numbersToBeat.js), and "Who else trains with you?" while that is due
//           (hooks/useHouseholdAsk.js). With neither, End closes the sheet at once: the card has
//           already been read.
//
// The routine card's Finish/End routine -- and End workout on the bar while a routine is running --
// opens the asking state in a routine form (`routine` set): "End {name}?", the routine's status and
// which time this is, the workout's card and its new records, and three choices in place of Cancel /
// End workout (RoutineActions, below).
// A timed routine ends on a page of its own instead (timed/TimedFinish.jsx).
//
// With every exercise done there is nothing left to ask about the routine, so the sheet is the
// workout's own instead (Nate, 2026-12-26, on his phone: the routine's was "the wrong card"): "End this
// workout?", the workout's card and headline, End workout. In Cancel's place is "Keep logging", which
// puts the routine away and leaves the workout running; the X and Escape still change nothing.
//
// ONE card, whatever is chosen (Nate, 2026-12-06 and 2026-12-25). It is always the WHOLE workout's,
// even when the workout began before the routine: that case used to show a thin card of the
// routine's steps, and then the workout's own card after the choice, two sheets in a row.
//
// One of a program's says which, how far along it is, and when it was the last of its week. The workout that finishes
// the whole program is followed by a page of its own in place of "Workout done" (programs/ProgramFinish.jsx), also
// when only the routine was ended.
//
// ## What follows the End
//
//   "Workout done", above, when there is something to come back for or somebody to add; otherwise
//   nothing, and SessionBar says "Workout saved to History". After "End routine only" the workout
//   carries on, and its card comes again at End workout.
//
// ## "End and save as a routine" (Nate, 2026-12-27)
//
// Under the two buttons, for a workout done without a routine. The End above, then the routine builder with this
// workout in it (useSaveAsRoutine), which SessionBar opens: `onClose({ reviewDue, saveAs })`, `saveAs` being the
// workout's exercises.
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
// and finishing or cancelling the add-person dialog) is `onClose({ reviewDue })`,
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
const SIDEWAYS_WIDTH = 720; // "Workout done" on a phone on its side: the card beside what to beat (index.css)
const CARD_DATE = { weekday: 'short', month: 'short', day: 'numeric' };

// The routine card's question (Finish routine and End routine both open it, identically, Nate
// 2026-12-03; so does the bar's End workout while a routine runs, 2026-12-06). Three things a person may want, and each button names what it ENDS, because a
// routine and a workout read as one thing until the choice sets them side by side:
//
//   End routine & workout  the End tap above, exactly -- no second "are you sure?"
//   End routine only       the routine card goes, the workout carries on (onEndRoutineOnly)
//   Back to routine        nothing changes (onCancel, like the X and Escape)
//
// Stacked, not side by side: three do not fit across a phone. The workout's card sits above them, so
// the choice is made with what was done in view, and nothing has to show it again afterwards.
//
// With no workout to end (`canEndWorkout` false: a routine started and nothing logged yet, or a
// past workout being edited, which the live session's End must never touch), only the routine
// can end, so the first button goes and "only" with it.

// The workout's new records, under its card in the routine form: the same "New best on ..." as the sets' badges
// (workoutRecords), read live from what the device holds, so they read the same with or without a
// signal.
function RoutineRecords({ records }) {
  if (records.length === 0) return null;
  return (
    <ul className="routine-end-records" aria-label="New records">
      {records.map((name) => (
        <li key={name}>New best on {name}</li>
      ))}
    </ul>
  );
}

function RoutineActions({ personId, canEndWorkout, onEndBoth, onEndRoutineOnly, onBack }) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-2)' }}>
      {canEndWorkout && (
        <ReadOnlyWrap personId={personId}>
          <Button variant="primary" size="lg" onClick={onEndBoth}>
            End routine & workout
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

// The workout's numbers on the routine form. When the workout began with the routine they are timed by
// the run (runElapsedMs); otherwise by the workout.
function routineSheetTiles({ exerciseCount, setCount, startedAt }, run) {
  const elapsedMs = run?.freshWorkout ? runElapsedMs(run) : sessionElapsedMs(startedAt);
  return sessionRecapTiles({ exerciseCount, setCount, elapsedMs });
}

// "1 minute ago", while that is recent enough to still be training; else null.
function justNow(at, now) {
  const minutes = Math.max(0, Math.floor((now - Date.parse(at ?? '')) / 60_000));
  if (!(minutes < 10)) return null;
  return minutes === 0 ? 'less than a minute ago' : minutes === 1 ? '1 minute ago' : `${minutes} minutes ago`;
}

export default function EndWorkoutSheet({
  personId,
  sessionId,
  routine = null,
  canEndWorkout = true,
  // Ended already, on the Apple Watch: `{ tiles, headline, toBeat, program, reviewDue, at }` as captured there the
  // moment before (components/watch/WatchFinish.jsx), or `{ finishers, reviewDue }` after a timed routine's finish. The sheet opens on "Workout done", the state an End here
  // leaves it in, and everything after is the same.
  ended = null,
  onCancel,
  onEndRoutineOnly,
  onEnded,
  onClose,
}) {
  const { clearRestTimer } = useUI();
  const { setRestTimer, forgetDraft, activePersonId, routineRun } = useAppState();
  // The run being ended (phase 1d) -- the active person's, which is who the routine question is
  // always opened for.
  const run = routine && routineRun && activePersonId === personId ? routineRun : null;
  const { everyRoutine: routines } = useRoutines(personId);
  const { people } = useAuth();
  const compact = useMediaQuery('(max-width: 599px)');
  const sideways = useMediaQuery('(max-height: 520px)');
  // `{ tiles, headline, toBeat, program, reviewDue }` captured at the End tap while "Workout done" is on screen, or
  // null: the sheet is asking.
  const [done, setDone] = useState(ended);
  const [addingPerson, setAddingPerson] = useState(false);
  // What the sheet shows, for the card that flies into History on the End (finishMotion.js).
  const content = useRef(null);
  // From its top again: on a short screen End was at the foot of what is now a different page.
  const isDone = done != null;
  const tooSoon = useSettled(isDone);
  useLayoutEffect(() => {
    const panel = content.current?.closest('[data-modal-panel]');
    if (isDone && panel) panel.scrollTop = 0;
  }, [isDone]);
  // The moment the sheet opened: the card's date, and the "now" its headline is judged against.
  const [openedAt] = useState(() => Date.now());
  // The workout's card, live while it asks (hooks/useWorkoutCard.js).
  const { recap, stats, tiles, headline, toBeat, workoutId, hasSets } = useWorkoutCard(personId, { sessionId, now: openedAt });
  const { exerciseCount, setCount } = recap;
  const today = localeFormat(new Date(ended?.at ?? openedAt), CARD_DATE);
  const nameOf = (id) => people?.find((p) => String(p.id) === String(id))?.name;
  const personName = nameOf(personId);
  // Ending it for somebody who may be training right now, on their own phone: whose it is, and how long ago their last
  // set was, in the question (Nate, 2026-12-31: ask, rather than repair it on their phone). Asked for afresh, since
  // theirs may have been logged elsewhere a moment ago.
  const somebodyElse = useSomebodyElse(personId);
  const { session: live, refetch: refetchLive } = useLiveSession(personId);
  useEffect(() => {
    if (somebodyElse && !ended && live?.id != null) refetchLive?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const lastSet = somebodyElse && canEndWorkout && live?.id != null ? justNow(live.lastActivityAt, openedAt) : null;

  // The routine form's report, live while it asks. "Nth time" is only for a run with a set in it (a
  // run the server counts), from the Routines list's count plus this run unless the list already
  // counted it (nthTimeOf). No live workout here (`canEndWorkout` false), no card or records: the
  // recap would be counting a workout that is not the one on screen.
  const reported = routine?.hadSets && run ? run : null;
  const nth = reported ? nthTimeOf(routines.find((r) => r.id === reported.routineId), reported.key) : null;
  // The program this workout is one of, for its card.
  const program = useProgramAfter(personId, reported, stats);
  // Every exercise done, and a workout to end: the workout's own sheet (the header).
  const finished = !!routine?.finished && canEndWorkout && hasSets;
  const showsRecords = !!routine && !finished && canEndWorkout && hasSets;
  const records = useMemo(
    () => (showsRecords ? workoutRecords(stats.digests, { workoutId, ready: stats.status === 'ready' }) : []),
    [showsRecords, stats.digests, stats.status, workoutId],
  );

  // This workout's exercises, from the same copy the headline is read from, for "End and save as a routine". Left
  // out for a workout that used a routine, and while this device can't list all of it (its History never loaded):
  // half a workout would make the wrong routine.
  const theWorkout = flattenHistory(stats.history).find((s) => s.id === sessionId);
  const entries = (stats.live ?? theWorkout)?.entries ?? [];
  const canSaveAsRoutine = !routine && hasSets && entries.length >= exerciseCount && !usedRoutine(entries);

  // A program's workout started on another device is ticked by that one: ended here it would stay "Next" (GAP-F10; Nate,
  // 2027-01-01: say so; 2027-01-02: one's own too). `isTicked`: it was ended there already, and only the workout is open.
  const { programs } = usePrograms(personId);
  const startedAs = !routine && !ended ? theWorkout?.runs?.find((r) => r.program)?.program : null;
  const inProgram = programs?.find((p) => p.id === startedAs?.id)?.mine;
  const isTicked = inProgram?.entries.some((e) => e.kind === ENTRY.DONE && Date.parse(e.happenedAt) >= Date.parse(theWorkout.startedAt));
  const phone = somebodyElse && people?.find((p) => String(p.id) === String(personId))?.hasOwnLogin ? `${possessive(somebodyElse)} phone` : 'the phone it was started on';

  const householdAsk = useHouseholdAsk();
  const finishersOf = (ended) => (ended?.finished ? [{ personId, personName, date: today, program: ended }] : null);

  function handleEnd({ saveAs = null } = {}) {
    // Captured first, while the workout is still live in every cache it is read from.
    const captured = { tiles: asking?.tiles ?? tiles, headline, program, toBeat };
    const finishers = hasSets && !saveAs ? finishersOf(program) : null;
    endWorkoutNow(personId, { clearRestTimer, clearAppRestTimer: () => setRestTimer({}) });
    forgetDraft(personId);
    // A softer tick than the PR's double tap: finishing is an acknowledgement, not a fanfare.
    tryHaptic('complete');
    // Counted here, at the tap, so a reload with the sheet open cannot lose it; the App Store
    // rating ask itself waits until the sheet closes (SessionBar). On the schedule in
    // lib/reviewPrompt.js (3rd workout, then every 5th); a no-op on the web.
    const reviewDue = noteWorkoutEnded({ setCount });
    const hadSets = !!captured.tiles;
    // The question showed the card, so "Workout done" follows only with something new to say under it.
    const staysOpen = hadSets && (!!toBeat || householdAsk.due || !!finishers) && !saveAs;
    // staysOpen: the card follows, so SessionBar adds no toast ("Workout done" is the confirmation).
    onEnded({ hadSets, staysOpen });
    if (staysOpen) {
      setDone({ ...captured, finishers, reviewDue });
      return;
    }
    if (!saveAs) fileAway(content.current);
    onClose(saveAs ? { reviewDue, saveAs } : { reviewDue });
  }

  // Done with the offer on screen is an answer to it.
  function finish(event) {
    if (tooSoon(event)) return;
    if (householdAsk.due) householdAsk.decline();
    close();
  }

  // Every way out after the End. The card files itself away, except when the add-person dialog has replaced it.
  const close = () => {
    fileAway(content.current);
    onClose({ reviewDue: done?.reviewDue ?? false });
  };

  // The routine ended, the workout carries on: a finished program is said now, since the End to come knows nothing of it.
  function handleEndRoutineOnly() {
    const finishers = finishersOf(program);
    if (finishers) setDone({ finishers, goesOn: true });
    onEndRoutineOnly({ staysOpen: !!finishers });
  }

  const finishers = done && (done.finishers ?? finishersOf(done.program));
  if (finishers) return <ProgramFinish finishers={finishers} goesOn={done.goesOn} onClose={() => onClose({ reviewDue: done.reviewDue ?? false })} />;

  if (addingPerson) return <AddPersonModal onClose={close} />;

  // The workout's card: live while asking, captured on "Workout done". On the routine form the
  // records are listed under it, and name what a "new best" headline would. No workout to end, no
  // card: whatever the recap counts belongs to a live session this sheet has been told is not there
  // (or is not the one on screen).
  const asking = !canEndWorkout
    ? null
    : routine && !finished
      ? { tiles: routineSheetTiles(recap, run), headline: records.length === 0 ? headline : null }
      : { tiles, headline };
  const card = done ?? asking;
  // It counts in when the sheet opens, never again on "Workout done".
  const arrives = !done || done === ended;
  const cardFor = ({ tiles, headline }) => (
    <div className="end-sheet-card">
      <WorkoutCard
        program={done ? done.program : program}
        personName={personName}
        date={today}
        tiles={tiles}
        headline={headline}
        arrives={arrives}
      />
    </div>
  );
  const title = done
    ? 'Workout done'
    : routine && !finished
      ? `End ${routine.name}?`
      : somebodyElse
        ? `End ${possessive(somebodyElse)} workout?`
        : 'End this workout?';
  // Not one that has a set in this workout: it was done on another device, which ticks no step here (TMR-F8).
  const skipped = routine?.skipped?.filter((id) => !entries.some((e) => e.exerciseId === id)).length;
  const routineStatus = routine ? [routine.status, skipped > 0 && `${skipped} skipped`, nth ? `${ordinal(nth)} time` : null].filter(Boolean).join(' · ') : null;

  return (
    <Modal
      title={title}
      onClose={done ? close : onCancel}
      align={compact ? 'bottom' : 'center'}
      width={compact ? SHEET_MAX_WIDTH : sideways && (done ? done.toBeat : card?.tiles) ? SIDEWAYS_WIDTH : DIALOG_WIDTH}
    >
      <div ref={content} className={(done ? done.toBeat : card?.tiles) ? 'end-sheet-wide' : undefined}>
        {routine && !done && (
          <>
            {!finished && (
              <p
                style={{
                  margin: '0 0 var(--space-3)',
                  fontSize: 'var(--text-sm)',
                  fontWeight: 'var(--weight-semibold)',
                  color: 'var(--color-muted)',
                }}
              >
                {routineStatus}
              </p>
            )}
            {card?.tiles && cardFor(card)}
            <RoutineRecords records={records} />
          </>
        )}

        {(done || !routine) && card?.tiles && cardFor(card)}
        {!done && lastSet && <p className="end-sheet-last-set">{possessive(somebodyElse)} last set was {lastSet}.</p>}
        {!done && startedAs && (somebodyElse || inProgram) && !isTicked && <p className="end-sheet-last-set">End it on {phone}, so it’s ticked in {somebodyElse ? startedAs.name : 'your program'}.</p>}

        {done ? (
          <div className="end-sheet-done">
            <BeatNextTime toBeat={done.toBeat} />
            {/* The offer stands by Done, which answers it, so it is never answered unseen. */}
            <div className="when-foot">
              {householdAsk.due && <AddPersonRow onAdd={() => setAddingPerson(true)} />}
              <Button variant="primary" size="lg" fullWidth onClick={finish}>
                Done
              </Button>
            </div>
          </div>
        ) : finished ? (
          <>
            <p style={{ margin: '0 0 var(--space-5)', fontSize: 'var(--text-sm)', color: 'var(--color-muted)' }}>
              {routine.name} is finished. To add more sets, tap Keep logging.
            </p>
            {/* The two fit the card at its 380px with a slimmer inset, and stack where a phone is narrower
                still: at the full one, End workout ran past the card's edge. */}
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 'var(--space-2)' }}>
              <Button variant="quiet" size="lg" onClick={handleEndRoutineOnly} style={{ flex: 1, paddingInline: 'var(--space-3)' }}>
                Keep logging
              </Button>
              <ReadOnlyWrap personId={personId}>
                <Button variant="primary" size="lg" onClick={() => handleEnd()} style={{ flex: 1, paddingInline: 'var(--space-3)' }}>
                  End workout
                </Button>
              </ReadOnlyWrap>
            </div>
          </>
        ) : routine ? (
          <>
            {canEndWorkout && (
              <p style={{ margin: '0 0 var(--space-5)', fontSize: 'var(--text-sm)', color: 'var(--color-muted)' }}>
                Your workout keeps going until you end it.
              </p>
            )}
            <RoutineActions
              personId={personId}
              canEndWorkout={canEndWorkout}
              onEndBoth={() => handleEnd()}
              onEndRoutineOnly={handleEndRoutineOnly}
              onBack={onCancel}
            />
          </>
        ) : (
          <>
            <p style={{ margin: '0 0 var(--space-5)', fontSize: 'var(--text-sm)', color: 'var(--color-muted)' }}>
              You can keep going any time. Logging another set later will simply start a new workout.
            </p>
            {/* The slimmer inset for the reason above: End workout ran past the card's edge at 320px. */}
            <div style={{ display: 'flex', gap: 'var(--space-2)' }}>
              <Button variant="quiet" size="lg" onClick={onCancel} style={{ flex: 1, paddingInline: 'var(--space-3)' }}>
                Cancel
              </Button>
              <Button variant="primary" size="lg" onClick={() => handleEnd()} style={{ flex: 1, paddingInline: 'var(--space-3)' }}>
                End workout
              </Button>
            </div>
            {canSaveAsRoutine && (
              <Button variant="secondary" fullWidth onClick={() => handleEnd({ saveAs: entries })} style={{ marginTop: 'var(--space-2)' }}>
                <IconClipboardList size={18} color="var(--color-accent-text)" />
                End and save as a routine
              </Button>
            )}
          </>
        )}
      </div>
    </Modal>
  );
}
