import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { useAuth } from '../../context/AuthContext';
import { useTimedPlay } from '../../context/TimedPlayContext';
import { useHouseholdAsk } from '../../hooks/useHouseholdAsk';
import { useLiveSession } from '../../hooks/useLiveSession';
import { useWorkoutCard } from '../../hooks/useWorkoutCard';
import { localeFormat } from '../../utils/datetime';
import { namesText, stepNumberAt } from '../../utils/groupRun';
import { runElapsedMs, sessionRecapTiles } from '../../utils/sessionRecap';
import { doneLines, exercisesIn, lineTakesReps, needsWeight, repsLogged, reviewWrites } from '../../utils/timedReview';
import { WARMUP } from '../../utils/timedSteps';
import { finishLine } from '../../utils/timedFinish';
import { useProgramAfter } from '../programs/useProgramAfter';
import AddPersonModal from '../shared/AddPersonModal';
import AddPersonRow from '../shared/AddPersonRow';
import Button from '../shared/Button';
import WorkoutCard, { CardPager } from '../shared/WorkoutCard';
import { fileAwayFromPage } from '../shared/finishMotion';
import { followPath } from './playRoutes';
import { usePlayPeople } from './playPeople';
import { runInLiveWorkout, useDiscardRun, useRunReview, useSaveRun, workoutEndOf } from './useRunReview';

// The end of a timed routine, on one page (Nate, 2026-12-30; it was four: a finish, a review, "End this workout?" and
// "Workout done"). What was done, as the workout's own card, a card each when a family did it together; then Keep
// logging or Done, which save it, and Done ends the workout too.
//
// The card counts sets nobody has saved yet (`unsaved`, useSessionEntries.js), so it says what Done will put in
// History, and Discard still leaves nothing behind.
//
// Numbers are changed on the page behind the row (TimedReview.jsx), which comes back here. The page asks for them
// first only when one is missing that a timer can't know, a weight; reps nobody counted are an offer. The row is
// always there, since that page also turns rounds on and off, swaps an exercise and picks next time's weights.
//
// Stopped early says how far it went and never "complete" (utils/timedFinish.js).
const CARD_DATE = { weekday: 'short', month: 'short', day: 'numeric' };

// Finishes already shown on this page load: coming back from the numbers, or to a minimized one, it stands still.
const seen = new Set();

export default function TimedFinish() {
  const play = useTimedPlay();
  const { run } = play;
  const { people: household } = useAuth();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const personOf = usePlayPeople();
  const review = useRunReview();
  const save = useSaveRun(review);
  const { discard, putAway } = useDiscardRun(review.anySaved);
  const householdAsk = useHouseholdAsk();
  const page = useRef(null);
  const [arrives] = useState(() => !seen.has(run.startedAt));
  useEffect(() => {
    seen.add(run.startedAt);
  }, [run.startedAt]);
  // Back from the numbers, which can be a long way down.
  useLayoutEffect(() => {
    window.scrollTo(0, 0); // in braces: newer browsers answer with a promise, which an effect may not return
  }, []);
  const [shown, setShown] = useState(0);
  const [adding, setAdding] = useState(false);
  // What each person's card knows about their program, for the page after a finished one.
  const programs = useRef(new Map());

  // Who did it HERE: someone following on their own phone has their own finish there (phase 6).
  const did = run.people.filter((p) => p.to == null && !p.away);
  const together = did.length > 1;
  const lines = did.flatMap((p) => review.linesOf(p.personId));
  const nothingDone = exercisesIn(doneLines(lines)) === 0;
  const cards = review.reviewPeople.filter((p) => doneLines(review.linesOf(p.personId)).length > 0);
  const soloName = household?.find((p) => String(p.id) === String(did[0]?.personId))?.name;
  const title = nothingDone ? 'Nothing logged this time' : together ? 'Nice work, everyone' : `Nice work${soloName ? `, ${soloName}` : ''}`;
  const inWorkout = review.here.some((p) => runInLiveWorkout(queryClient, p));

  const missing = review.missing > 0 && !run.reviewed;
  const takesReps = review.reviewPeople.some((p) => review.linesOf(p.personId).some(lineTakesReps));
  const who = cards[Math.min(shown, cards.length - 1)] ?? review.reviewPeople[0];
  // "Add weights" goes to somebody who misses one, "Log reps" to whoever's card is showing.
  const asked = (missing && review.missingWeight && review.reviewPeople.find((p) => review.linesOf(p.personId).some((l) => l.rounds.some(needsWeight)))) || who;
  const openNumbers = () => play.replace((r) => r && { ...r, celebrated: true, reviewOf: asked?.personId ?? null });
  const row = numbersRow(review, { nothingDone, takesReps });
  const askForPerson = householdAsk.due && !nothingDone;

  function finish({ end }) {
    const setCount = who ? setsDone(review.linesOf(who.personId)) : 0;
    // Finishing with the offer on the page is an answer to it.
    if (end && askForPerson) householdAsk.decline();
    const finishers = cards
      .map(({ personId }) => ({ personId, personName: review.nameOf(personId), date: finishedOn(run), program: programs.current.get(personId) }))
      .filter(({ program }) => program?.finished);
    save({ end, setCount, finishers, beforeLeaving: end && !finishers.length ? () => fileAwayFromPage(page.current) : undefined });
  }

  const burst = useMemo(
    () => Array.from({ length: 14 }, (_, i) => ({ angle: (i / 14) * 360, color: personOf(did[i % Math.max(1, did.length)]?.personId).color })),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );

  // Left someone else's routine (Leave, phase 6): the Leave confirm promises a way back before saving, and this is it
  // (Duet, Dec 16). It goes through the follow page, the one way into a group, which reads the group live and says
  // when it has finished or can't be reached; that page then puts the player in this entry's place.
  const leftGroup = run.group?.role === 'follower' && !!run.group.left;
  const leftAtStep = leftGroup ? stepNumberAt(run, run.seg) : null;

  return (
    <section ref={page} className={`player player-finish${arrives ? '' : ' player-finish--still'}${missing ? ' player-finish--asks' : ''}`} aria-label="Routine finished">
      <div className="finish-head">
        {!nothingDone && (
          <div className="finish-mark" aria-hidden="true">
            <svg viewBox="0 0 120 120">
              <circle className="finish-halo" cx="60" cy="60" r="56" />
              <circle className="finish-ring" cx="60" cy="60" r="46" transform="rotate(-90 60 60)" />
              <path className="finish-check" d="M40 61 L54 75 L81 47" />
            </svg>
            {arrives && burst.map((b, i) => <span key={i} className="finish-burst" style={{ '--angle': `${b.angle}deg`, background: b.color }} />)}
          </div>
        )}
        <h2 className="finish-title">{title}</h2>
        <p className="finish-sub">{finishLine(run, lines, { together })}</p>
      </div>

      {cards.length > 0 && (
        <CardPager
          ids={cards.map((p) => p.personId)}
          names={cards.map((p) => review.nameOf(p.personId))}
          arrives={arrives}
          onPage={setShown}
        >
          {cards.map((person) => (
            <FinishCard
              key={person.personId}
              run={run}
              person={person}
              personName={review.nameOf(person.personId)}
              lines={review.linesOf(person.personId)}
              rows={review.rowsByPerson[person.personId]}
              arrives={arrives && cards.length === 1}
              onProgram={(program) => void programs.current.set(person.personId, program)}
            />
          ))}
        </CardPager>
      )}

      <div className="finish-more">
        {/* Said as what happens, not as what is happening now: this phone stops hearing the group once its own part is
            over, so "is reviewing" stayed up after they had discarded (Duet, Dec 16). */}
        {review.awayNames.length > 0 && (
          <p className="review-away" role="note">
            {namesText(review.awayNames)} {review.awayNames.length === 1 ? 'saves on their own phone' : 'save on their own phones'}.
          </p>
        )}
        {leftGroup && (
          <div className="review-rejoin" role="note">
            <p className="review-rejoin-text">
              You left {run.group.starterName ? `${run.group.starterName}’s routine` : 'the routine'}
              {leftAtStep ? ` at step ${leftAtStep}` : ''}. You can go back to it until you save.
            </p>
            <Button variant="secondary" size="sm" onClick={() => navigate(followPath(run.group.key, run.group.personId), { replace: true })}>
              Back to the routine
            </Button>
          </div>
        )}
        {!missing && review.reviewPeople.length > 0 && (
          <div className="finish-row finish-row--card">
            <div>
              <strong>{row.title}</strong>
              <span>{row.text}</span>
            </div>
            <Button variant="ghost" onClick={openNumbers}>
              {row.action}
            </Button>
          </div>
        )}
        {askForPerson && !missing && <AddPersonRow onAdd={() => setAdding(true)} />}
      </div>

      <div className="finish-actions">
        {missing ? (
          <>
            <p className="finish-ask">{missingText(review)}</p>
            <Button variant="primary" size="lg" fullWidth onClick={openNumbers}>
              {review.missingWeight ? 'Add weights' : 'Log reps'}
            </Button>
          </>
        ) : (
          <div className="finish-buttons">
            {inWorkout && !nothingDone && (
              <Button variant="secondary" size="lg" onClick={() => finish({ end: false })}>
                Keep logging
              </Button>
            )}
            <Button variant="primary" size="lg" onClick={() => (nothingDone ? putAway() : finish({ end: true }))}>
              Done
            </Button>
          </div>
        )}
        {!nothingDone && (
          <Button variant="ghost" size="sm" onClick={discard} className="finish-discard">
            Discard
          </Button>
        )}
      </div>

      {adding && <AddPersonModal stay onClose={() => setAdding(false)} />}
    </section>
  );
}

// The one line that leads to the numbers, saying what is in them already: it asked for reps somebody had just put in.
function numbersRow(review, { nothingDone, takesReps }) {
  if (nothingDone) return { title: 'Did some of it?', text: 'Turn on what you did, and it’s saved.', action: 'Review' };
  const lines = review.reviewPeople.flatMap((p) => review.linesOf(p.personId));
  if (takesReps) {
    return lines.some(repsLogged)
      ? { title: 'Some reps are in', text: 'Add the rest, if you counted them.', action: 'Log reps' }
      : { title: 'Counted your reps?', text: 'Add them, and you’ll have a number to beat.', action: 'Log reps' };
  }
  const lifted = lines.some((line) => line.rounds.some((r) => r.ticked && Number(r.weight) > 0));
  return { title: 'Your sets', text: lifted ? 'Change anything, or pick next time’s weights.' : 'Change anything before it’s saved.', action: 'Review' };
}

function missingText(review) {
  const names = new Set(
    review.reviewPeople.flatMap((p) => review.linesOf(p.personId).filter((l) => !review.missingWeight || l.rounds.some(needsWeight)).map((l) => l.exerciseName)),
  );
  const ask = review.missingWeight ? 'a weight' : 'reps';
  return names.size === 1 ? `${[...names][0]} still needs ${ask}.` : `${names.size} exercises still need ${ask}.`;
}

const setsDone = (lines) => lines.flatMap((l) => l.rounds).filter((r) => (r.ticked || r.saved) && r.section !== WARMUP).length;

const finishedOn = (run) => localeFormat(new Date(run.endedAt ?? Date.now()), CARD_DATE);

// One person's card. Their workout's, when it holds the routine; otherwise (it ended meanwhile, or a newer one began)
// the routine's alone, which has nothing to be compared with here.
function FinishCard({ run, person, personName, lines, rows, arrives, onProgram }) {
  const { personId } = person;
  const queryClient = useQueryClient();
  const { session } = useLiveSession(personId);
  const [openedAt] = useState(() => Date.now());
  const unsaved = useMemo(() => reviewWrites(run, personId, rows), [run, personId, rows]);
  const mine = runInLiveWorkout(queryClient, person);
  const card = useWorkoutCard(personId, {
    sessionId: session?.id ?? null,
    now: openedAt,
    endedAt: workoutEndOf(queryClient, run, person),
    startedBy: person.freshWorkout ? (person.startedAt ?? new Date(run.startedAt).toISOString()) : null,
    unsaved,
  });
  const facts = useMemo(
    () => ({ key: person.runKey, routineId: run.routineId, routineName: run.routineName, program: person.program ?? null }),
    [person.runKey, person.program, run.routineId, run.routineName],
  );
  const program = useProgramAfter(personId, person.program ? facts : null, card.stats);
  useEffect(() => {
    onProgram(program);
  });
  const alone = sessionRecapTiles({ exerciseCount: exercisesIn(doneLines(lines)), setCount: setsDone(lines), elapsedMs: runElapsedMs(run) });
  return (
    <WorkoutCard
      program={program}
      personName={personName}
      date={finishedOn(run)}
      tiles={(mine && card.tiles) || alone}
      headline={mine ? card.headline : null}
      arrives={arrives}
    />
  );
}
