import { useMemo, useRef, useState } from 'react';
import { endWorkoutNow } from '../../lib/endWorkout';
import { tryHaptic } from '../../lib/haptics';
import { flattenHistory } from '../../lib/historySync';
import { noteWorkoutEnded } from '../../lib/reviewPrompt';
import { declineHouseholdAsk, isHouseholdAskDeclined } from '../../lib/householdAsk';
import { useAppState } from '../../context/AppStateContext';
import { useAuth } from '../../context/AuthContext';
import { useUI } from '../../context/UIContext';
import { useAccountAccess } from '../../hooks/useAccountAccess';
import { useLiveSession } from '../../hooks/useLiveSession';
import { useArrival } from '../../hooks/useArrival';
import { useMediaQuery } from '../../hooks/useMediaQuery';
import { useSessionRecap } from '../../hooks/useSessionRecap';
import { useWorkoutCard } from '../../hooks/useWorkoutCard';
import { useRoutines } from '../../hooks/useRoutines';
import { LIVE_WORKOUT_ID, useStatsFromHistory } from '../../hooks/useStatsFromHistory';
import { accountVocab } from '../../utils/accountVocab';
import { localeFormat } from '../../utils/datetime';
import { runElapsedMs, sessionElapsedMs, sessionRecapTiles } from '../../utils/sessionRecap';
import { workoutRecords } from '../../utils/workoutHeadline';
import { nthTimeOf, ordinal } from '../../utils/routineRuns';
import { usePlayPeople } from '../timed/playPeople';
import ProgramFinishedCard, { useProgramFinish } from '../programs/ProgramFinishedCard';
import { usedRoutine } from '../routines/workoutDraft';
import lockupOnDark from '../../assets/huddle-lockup-horizontal-ondark.svg';
import { FINISH_PACE, buildCard, dealCards, fileAway } from './finishMotion';
import AddPersonModal from './AddPersonModal';
import Button from './Button';
import HuddleMark from './HuddleMark';
import Modal from './Modal';
import OfflineDisabledWrap from './OfflineDisabledWrap';
import ReadOnlyWrap from './ReadOnlyWrap';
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
//   done    "Workout done" -- the SAME card, frozen at the End tap, and the one question that
//           matters most to a new account: "who else trains with you?". Shown only when that
//           question is due (a one-person household, an owner, not yet answered "Just me"). With
//           nothing to ask, End closes the sheet at once: the card has already been read.
//
// The routine card's Finish/End routine -- and End workout on the bar while a routine is running --
// opens the asking state in a routine form (`routine` set): "End {name}?", the routine's status and
// which time this is, the workout's card and its new records, and three choices in place of Cancel /
// End workout (RoutineActions, below). The same sheet follows a timed routine's review.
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
// The one other card is a program's: the workout that finishes a program shows what the program came to in its
// place (ProgramFinishedCard.jsx).
//
// ## What follows the End
//
//   Nothing: the question showed the card, and SessionBar says "Workout saved to History" After
//   "End routine only" the workout carries on, and its card comes again at End workout. The one
//   exception is "who else trains with you?", when due, asked on "Workout done".
//
// ## "End and save as a routine" (Nate, 2026-12-27)
//
// Under the two buttons, for a workout done without a routine. The End above, then the routine builder with this
// workout in it (useSaveAsRoutine), which SessionBar opens: `onClose({ reviewDue, saveAs })`, `saveAs` being the
// workout's exercises. The household question waits for the next workout, since one thing was asked for.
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
// `arrives`: its numbers count in as it comes up (finishMotion.js).
function WorkoutCard({ personName, date, tiles, headline, arrives = false }) {
  const ref = useArrival(buildCard, { slower: FINISH_PACE, on: arrives });
  return (
    <div ref={ref} className="brand-card" style={{ marginBottom: 'var(--space-5)' }}>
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
// After a timed routine's review has been saved (`routine.saved`) there is nothing to go back to:
// no Back to routine, and the X and Escape are End routine only. Back used to leave the routine
// running with no player, its old step card on the Log page at step 1 (Duet, Dec 16).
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

function RoutineActions({ personId, canEndWorkout, everyone, onEndBoth, onEndRoutineOnly, onBack }) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-2)' }}>
      {canEndWorkout && (
        <ReadOnlyWrap personId={personId}>
          <Button variant="primary" size="lg" onClick={onEndBoth}>
            {everyone ? 'End routine & all workouts' : 'End routine & workout'}
          </Button>
        </ReadOnlyWrap>
      )}
      <Button variant={canEndWorkout ? 'secondary' : 'primary'} size="lg" onClick={onEndRoutineOnly}>
        {canEndWorkout ? 'End routine only' : 'End routine'}
      </Button>
      {onBack && (
        <Button variant="ghost" size="lg" onClick={onBack}>
          Back to routine
        </Button>
      )}
    </div>
  );
}

// The workout's numbers on the routine form. When the workout began with the routine they are timed by
// the run, whose end a timed review has already stamped (runElapsedMs); otherwise by the workout.
function routineSheetTiles({ exerciseCount, setCount, startedAt }, run) {
  const elapsedMs = run?.freshWorkout ? runElapsedMs(run) : sessionElapsedMs(startedAt);
  return sessionRecapTiles({ exerciseCount, setCount, elapsedMs });
}

// Someone else's card from a family timed routine's review (Nate, Dec 11: swipe to see each
// person's card before ending). The same card and record lines as the person on screen, read from
// their own workout; `facts` is what the review counted for them, since their run has already ended.
function OtherRoutineCard({ facts, personName, date, canEndWorkout }) {
  const { personId } = facts;
  const recap = useSessionRecap(personId);
  const stats = useStatsFromHistory(personId);
  const { session } = useLiveSession(personId);
  const workoutId = session?.id ?? LIVE_WORKOUT_ID;
  const records = useMemo(
    () => (facts.hadSets ? workoutRecords(stats.digests, { workoutId, ready: stats.status === 'ready' }) : []),
    [facts.hadSets, stats.digests, stats.status, workoutId],
  );
  const tiles = facts.hadSets && canEndWorkout ? routineSheetTiles(recap, facts) : null;
  const programFinish = useProgramFinish(personId, facts.hadSets ? facts : null, stats);
  return (
    <>
      {tiles && programFinish ? (
        <ProgramFinishedCard result={programFinish} />
      ) : tiles ? (
        <WorkoutCard personName={personName} date={date} tiles={tiles} headline={null} />
      ) : (
        <p style={{ margin: '0 0 var(--space-3)', fontSize: 'var(--text-sm)', color: 'var(--color-muted)' }}>
          {personName ?? 'Someone'}: nothing saved in this routine.
        </p>
      )}
      <RoutineRecords records={records} />
    </>
  );
}

// One page per person, side by side in a scroll-snap strip: a swipe is the browser's own
// scrolling (the "Last time" card's pager, index.css). The dots under it page by tap and say
// whose card is up. Off-page cards are inert, so a screen reader and the keyboard see one.
//
// The cards are dealt out as the sheet comes up (finishMotion.js); `ids` says whose each page is.
function PersonPager({ ids, names, children }) {
  const pages = [children].flat(2).filter(Boolean);
  const [index, setIndex] = useState(0);
  const strip = useRef(null);
  const personOf = usePlayPeople();
  const pager = useArrival((play, el) => dealCards(play, el, ids.map(personOf)), { slower: FINISH_PACE });
  if (pages.length < 2) return pages[0] ?? null;
  function onScroll(e) {
    const el = e.currentTarget;
    const next = Math.round(el.scrollLeft / Math.max(1, el.clientWidth));
    if (next !== index) setIndex(next);
  }
  function go(i) {
    setIndex(i);
    const el = strip.current;
    el?.scrollTo?.({ left: i * el.clientWidth, behavior: 'smooth' });
  }
  return (
    <div ref={pager} className="end-sheet-pager">
      <div ref={strip} className="summary-card-pager" onScroll={onScroll}>
        {pages.map((page, i) => (
          <div
            key={i}
            className="summary-card-page"
            aria-hidden={i !== index || undefined}
            inert={i !== index ? true : undefined}
          >
            {page}
          </div>
        ))}
      </div>
      <div className="end-sheet-pager-dots" role="group" aria-label="Each person's card">
        {pages.map((_, i) => (
          <button
            key={i}
            type="button"
            className={`end-sheet-pager-dot${i === index ? ' is-active' : ''}`}
            aria-label={`${names[i] ?? 'Someone'}'s card`}
            aria-current={i === index || undefined}
            onClick={() => go(i)}
          />
        ))}
      </div>
    </div>
  );
}

// "Nate, Jess and Sam".
function listNames(ids, people) {
  const names = ids.map((id) => people?.find((p) => String(p.id) === String(id))?.name ?? 'Someone');
  return names.length <= 1 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

export default function EndWorkoutSheet({
  personId,
  sessionId,
  routine = null,
  // Everyone else whose workout ends with this one: a family timed routine's review (Nate, Dec 7:
  // one device, one family, one End). Each gets exactly the End below; only `personId`'s card shows.
  alsoEnds = [],
  canEndWorkout = true,
  // Ended already, on the Apple Watch: `{ tiles, headline, programFinish, reviewDue, at }` as captured there the
  // moment before (components/watch/WatchFinish.jsx). The sheet opens on "Workout done", the state an End here
  // leaves it in, and everything after is the same.
  ended = null,
  onCancel,
  onEndRoutineOnly,
  onEnded,
  onClose,
}) {
  const { clearRestTimer } = useUI();
  const { setRestTimer, activePersonId, routineRun } = useAppState();
  // The run being ended (phase 1d) -- the active person's, which is who the routine question is
  // always opened for. After a review it has already ended, and the question carries it (TimedReview).
  const run = routine?.run ?? (routineRun && activePersonId === personId ? routineRun : null);
  const { everyRoutine: routines } = useRoutines(personId);
  const { people, account } = useAuth();
  const { isMember } = useAccountAccess();
  const compact = useMediaQuery('(max-width: 599px)');
  // `{ tiles, headline, reviewDue }` captured at the End tap while "Workout done" is on screen, or
  // null: the sheet is asking.
  const [done, setDone] = useState(ended);
  const [addingPerson, setAddingPerson] = useState(false);
  // What the sheet shows, for the card that flies into History on the End (finishMotion.js).
  const content = useRef(null);
  // The moment the sheet opened: the card's date, and the "now" its headline is judged against.
  const [openedAt] = useState(() => Date.now());
  // The workout's card, live while it asks (hooks/useWorkoutCard.js).
  const { recap, stats, tiles, headline, workoutId, hasSets } = useWorkoutCard(personId, { sessionId, now: openedAt });
  const { exerciseCount, setCount } = recap;
  const today = localeFormat(new Date(ended?.at ?? openedAt), CARD_DATE);
  const vocab = accountVocab(account?.vocab);
  const nameOf = (id) => people?.find((p) => String(p.id) === String(id))?.name;
  const personName = nameOf(personId);
  // A family timed routine's review hands over everyone else's card too (TimedReview#save).
  const others = routine?.others ?? [];

  // The routine form's report, live while it asks. "Nth time" is only for a run with a set in it (a
  // run the server counts), from the Routines list's count plus this run unless the list already
  // counted it (nthTimeOf). No live workout here (`canEndWorkout` false), no card or records: the
  // recap would be counting a workout that is not the one on screen.
  const reported = routine?.hadSets && run ? run : null;
  const nth = reported ? nthTimeOf(routines.find((r) => r.id === reported.routineId), reported.key) : null;
  // The workout that finishes a program: that card stands in for the workout's.
  const programFinish = useProgramFinish(personId, reported, stats);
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
  const entries = (stats.live ?? flattenHistory(stats.history).find((s) => s.id === sessionId))?.entries ?? [];
  const canSaveAsRoutine = !routine && hasSets && entries.length >= exerciseCount && !usedRoutine(entries);

  // Only while the household is one person, only for whoever can add one (MANAGE_PEOPLE is
  // owner-only, and PersonPillBar hides its button from a member for the same reason), and only
  // until it has been answered. A second person answers it; so does "Just me", which is
  // remembered -- without it, someone who trains alone was asked after every workout, forever.
  const askForPerson = !isMember && (people?.length ?? 0) === 1 && !isHouseholdAskDeclined(account?.id);

  function handleEnd({ saveAs = null } = {}) {
    // Captured first, while the workout is still live in every cache it is read from.
    const captured = { tiles: asking?.tiles ?? tiles, headline, programFinish };
    for (const id of [personId, ...alsoEnds]) endWorkoutOf(id);
    // A softer tick than the PR's double tap: finishing is an acknowledgement, not a fanfare.
    tryHaptic('complete');
    // Counted here, at the tap, so a reload with the sheet open cannot lose it; the App Store
    // rating ask itself waits until the sheet closes (SessionBar). On the schedule in
    // lib/reviewPrompt.js (3rd workout, then every 5th); a no-op on the web.
    const reviewDue = noteWorkoutEnded({ setCount });
    const hadSets = !!captured.tiles;
    // The question showed the card, so "Workout done" follows only to ask the household question.
    const staysOpen = hadSets && askForPerson && !saveAs;
    // staysOpen: the card follows, so SessionBar adds no toast ("Workout done" is the confirmation).
    onEnded({ hadSets, staysOpen });
    if (staysOpen) {
      setDone({ ...captured, reviewDue });
      return;
    }
    if (!saveAs) fileAway(content.current);
    onClose(saveAs ? { reviewDue, saveAs } : { reviewDue });
  }

  // One person's End, the same for the person on screen and anyone ending with them.
  function endWorkoutOf(personId) {
    endWorkoutNow(personId, { clearRestTimer, clearAppRestTimer: () => setRestTimer({}) });
  }


  // Every way out after the End. The card files itself away, except when the add-person dialog has replaced it.
  const close = () => {
    fileAway(content.current);
    onClose({ reviewDue: done?.reviewDue ?? false });
  };

  function justMe() {
    declineHouseholdAsk(account?.id);
    close();
  }

  if (addingPerson) return <AddPersonModal onClose={close} />;

  // The workout's card: live while asking, captured on "Workout done". On the routine form the
  // records are listed under it, and name what a "new best" headline would. No workout to end, no
  // card: whatever the recap counts belongs to a live session this sheet has been told is not there
  // (or is not the one on screen).
  const asking = !canEndWorkout
    ? null
    : routine && !(finished && !routine.saved)
      ? // A timed run's time stops at its end, not after its review.
        { tiles: routineSheetTiles(recap, run), headline: records.length === 0 ? headline : null }
      : { tiles, headline };
  const finishedProgram = done ? done.programFinish : programFinish;
  const card = done ?? asking;
  // It counts in when the sheet opens, never again on "Workout done"; a family's cards are dealt out instead.
  const arrives = (!done || done === ended) && others.length === 0;
  const cardFor = ({ tiles, headline }) =>
    finishedProgram ? (
      <ProgramFinishedCard result={finishedProgram} arrives={arrives} />
    ) : (
      <WorkoutCard personName={personName} date={today} tiles={tiles} headline={headline} arrives={arrives} />
    );
  const title = done
    ? 'Workout done'
    : routine && !finished
      ? `End ${routine.name}?`
      : alsoEnds.length > 0
        ? 'End these workouts?'
        : 'End this workout?';
  // The household question, on "Workout done".
  const askingForPerson = !!(done?.tiles && askForPerson);
  const routineStatus = routine ? [routine.status, nth ? `${ordinal(nth)} time` : null].filter(Boolean).join(' · ') : null;

  return (
    <Modal
      title={title}
      onClose={done ? close : routine?.saved ? onEndRoutineOnly : onCancel}
      align={compact ? 'bottom' : 'center'}
      width={compact ? SHEET_MAX_WIDTH : DIALOG_WIDTH}
    >
      <div ref={content}>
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
            <PersonPager ids={[personId, ...others.map((o) => o.personId)]} names={[personName, ...others.map((o) => nameOf(o.personId))]}>
              <>
                {card?.tiles && cardFor(card)}
                <RoutineRecords records={records} />
              </>
              {others.map((o) => (
                <OtherRoutineCard
                  key={o.personId}
                  facts={o}
                  personName={nameOf(o.personId)}
                  date={today}
                  canEndWorkout={canEndWorkout}
                />
              ))}
            </PersonPager>
          </>
        )}

        {(done || !routine) && card?.tiles && cardFor(card)}

        {done && !askingForPerson ? (
          <Button variant="primary" size="lg" onClick={close} style={{ width: '100%' }}>
            Done
          </Button>
        ) : finished && !done ? (
          <>
            <p style={{ margin: '0 0 var(--space-5)', fontSize: 'var(--text-sm)', color: 'var(--color-muted)' }}>
              {routine.gaps ? `${routine.gaps} ` : ''}
              {alsoEnds.length > 0
                ? `To leave the workouts for ${listNames([personId, ...alsoEnds], people)} open, tap Keep logging.`
                : `${routine.name} is finished. To add more sets, tap Keep logging.`}
            </p>
            {/* The two fit the card at its 380px with a slimmer inset, and stack where a phone is narrower
                still: at the full one, End workout ran past the card's edge. */}
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 'var(--space-2)' }}>
              <Button variant="quiet" size="lg" onClick={onEndRoutineOnly} style={{ flex: 1, paddingInline: 'var(--space-3)' }}>
                Keep logging
              </Button>
              <ReadOnlyWrap personId={personId}>
                <Button variant="primary" size="lg" onClick={() => handleEnd()} style={{ flex: 1, paddingInline: 'var(--space-3)' }}>
                  {alsoEnds.length > 0 ? 'End workouts' : 'End workout'}
                </Button>
              </ReadOnlyWrap>
            </div>
          </>
        ) : routine && !done ? (
          <>
            {canEndWorkout && (
              <p style={{ margin: '0 0 var(--space-5)', fontSize: 'var(--text-sm)', color: 'var(--color-muted)' }}>
                {alsoEnds.length > 0
                  ? `The workouts for ${listNames([personId, ...alsoEnds], people)} keep going until you end them.`
                  : 'Your workout keeps going until you end it.'}
              </p>
            )}
            <RoutineActions
              personId={personId}
              canEndWorkout={canEndWorkout}
              everyone={alsoEnds.length > 0}
              onEndBoth={() => handleEnd()}
              onEndRoutineOnly={onEndRoutineOnly}
              onBack={routine.saved ? null : onCancel}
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
              <OfflineDisabledWrap explain message="Adding a person needs a connection.">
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
