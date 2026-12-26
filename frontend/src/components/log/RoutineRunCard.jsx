import { useEffect, useRef, useState } from 'react';
import { useMultiTapGuard } from '../../hooks/useMultiTapGuard';
import { useSideScroll } from '../../hooks/useSideScroll';
import { stepExercise } from '../../utils/routineProgress';
import { setsLabel } from '../../utils/timedSteps';
import Button from '../shared/Button';
import ExerciseThumb from '../shared/ExerciseThumb';
import ScrollArrows from '../shared/ScrollArrows';
import { IconCheck, IconChevronRight } from '../shared/icons';

// A self-paced routine while it runs, above the Log page and the exercise screen (LogTab): its
// exercises as a row of pictures to jump between. The design, and what was turned down:
// docs/architecture/log-screen.md, "The routine card".
//
// End routine is the way out, and once every exercise has its check it reads Finish routine, tinted
// (Nate, 2026-12-25).
//
// Next lives in the bottom bar (layout/RoutineBar.jsx), which is on every tab and at every width --
// unless the bar's place is taken (`barHasNext` false), when the card shows it under the row.
//
// Its motion is only ever about a change made while it is on screen: opening Log on a routine that is
// half done draws it still.
export default function RoutineRunCard({ routine, index, progress, catalog, barHasNext, onJump, onNext, onEnd }) {
  const steps = routine.exercises;
  const rowRef = useRef(null);
  const scroll = useSideScroll(rowRef, steps.length);
  const justDone = useJustDone(progress.done);
  useCurrentStepInView(rowRef, index);
  // One guard for Next and the pictures: after the last step the row goes, and the second half of a
  // double tap on it would land on whatever took its place.
  const isRepeat = useMultiTapGuard();
  const allDone = progress.done.every(Boolean);

  return (
    <section className="card card-flush routine-run" aria-label={`Routine: ${routine.name}`}>
      <div className="routine-run-main">
        <div className="routine-run-head">
          <span className="routine-run-name">{routine.name}</span>
          <span className="routine-run-place">
            {Math.min(index + 1, steps.length)} of {steps.length}
          </span>
          <ScrollArrows scroll={scroll} noun="exercises" />
          {/* On screen for the routine's whole life, or leaving early would mean stepping to the end.
              Muted until every exercise is done, when it is the thing to tap. Both words ask the same
              question. */}
          <Button
            variant="ghost"
            size="sm"
            onClick={onEnd}
            className={`routine-run-end${allDone ? ' routine-run-end--finish' : ''}`}
          >
            {allDone && <IconCheck size={16} />}
            {allDone ? 'Finish routine' : 'End routine'}
          </Button>
        </div>
        <div
          ref={rowRef}
          data-testid="routine-pills"
          className={`routine-run-row${scroll.left ? ' routine-run-row--left' : ''}${scroll.right ? ' routine-run-row--right' : ''}`}
        >
          {/* One outline that glides, rather than one per picture, so a step reads as a move. */}
          <span className="routine-run-outline" aria-hidden="true" style={{ '--step': index }} />
          {steps.map((step, idx) => {
            const isDone = progress.done[idx];
            const isSkipped = progress.skipped[idx];
            const { logged, of } = progress.sets[idx];
            const setsLeft = of != null && !isDone;
            const status = [
              isDone ? 'done' : setsLeft && (logged > 0 ? `${logged} of ${setsLabel(of)}` : setsLabel(of)),
              isSkipped && 'skipped',
            ]
              .filter(Boolean)
              .join(', ');
            return (
              <button
                key={`${step.exerciseId}-${idx}`}
                type="button"
                className={`routine-run-step${isSkipped ? ' routine-run-step--skipped' : ''}`}
                onClick={(e) => {
                  if (!isRepeat(e)) onJump(idx);
                }}
                aria-current={idx === index ? 'step' : undefined}
                // A check means its sets were logged at that step, not that it is behind you (utils/
                // routineProgress.js), and the status is in the name: no colour has to be seen.
                aria-label={status ? `${step.exerciseName}, ${status}` : undefined}
                title={step.exerciseName}
              >
                <span className="routine-run-picture">
                  <ExerciseThumb exercise={stepExercise(step, catalog)} />
                  {/* In the check's own corner, and it becomes the check (Nate, 2026-12-25): how many
                      sets the target is, then how many of them are in. */}
                  {setsLeft && (
                    <span className={`routine-run-sets${logged > 0 ? ' routine-run-sets--on' : ''}`} aria-hidden="true">
                      {logged > 0 ? `${logged}/${of}` : `×${of}`}
                    </span>
                  )}
                  {isDone && (
                    <span className={`routine-run-check${idx === justDone ? ' routine-run-check--new' : ''}`} aria-hidden="true">
                      <IconCheck size={12} />
                    </span>
                  )}
                </span>
                <span className="routine-run-step-name">{step.exerciseName}</span>
              </button>
            );
          })}
        </div>
      </div>
      {!barHasNext && progress.nextIndex != null && (
        <NextRow
          exercise={stepExercise(steps[progress.nextIndex], catalog)}
          isRepeat={isRepeat}
          onNext={onNext}
        />
      )}
    </section>
  );
}

// The whole row is the button. Its name is "Next exercise" and never the exercise's own, which is its
// description: the picture above has that name (log-screen.md).
function NextRow({ exercise, isRepeat, onNext }) {
  return (
    <button
      type="button"
      className="routine-next"
      aria-label="Next exercise"
      aria-describedby="routine-next-what"
      onClick={(e) => {
        if (!isRepeat(e)) onNext();
      }}
    >
      <span className="routine-next-picture">
        <ExerciseThumb exercise={exercise} />
      </span>
      <span className="routine-next-words">
        <span className="routine-next-eyebrow">Next</span>
        <span className="routine-next-name" id="routine-next-what">
          {exercise.name}
        </span>
      </span>
      <IconChevronRight size={20} />
    </button>
  );
}

// The step a set was last logged for since this card first drew, or null: its check pops in. Kept in
// state and compared while rendering, so the change and its motion land in one paint.
function useJustDone(done) {
  const doneKey = done.map(Number).join('');
  const [seen, setSeen] = useState({ doneKey, justDone: null });
  if (seen.doneKey === doneKey) return seen.justDone;
  const added = done.findIndex((isDone, k) => isDone && seen.doneKey[k] !== '1');
  const justDone = added >= 0 ? added : null;
  setSeen({ doneKey, justDone });
  return justDone;
}

// Keeps the current exercise in the middle of the row as the routine moves on, so Next never leaves
// it off-screen. Only the row scrolls, never the page (scrollIntoView moves both).
function useCurrentStepInView(rowRef, index) {
  const settled = useRef(false);
  useEffect(() => {
    const row = rowRef.current;
    const step = row?.querySelectorAll('.routine-run-step')[index];
    // jsdom has no scrollTo on elements.
    if (!step || !row.scrollTo) return;
    const still = !settled.current || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    settled.current = true;
    row.scrollTo({
      left: step.offsetLeft - (row.clientWidth - step.offsetWidth) / 2,
      behavior: still ? 'auto' : 'smooth',
    });
  }, [rowRef, index]);
}
