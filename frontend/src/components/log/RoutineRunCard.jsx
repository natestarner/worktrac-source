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
// exercises as a row of pictures to jump between, and one big panel for what comes next. The design,
// and what was turned down: docs/architecture/log-screen.md, "The routine card".
//
// With nothing left ahead there is no panel: the card's own End routine is the way out, and once every
// exercise has its check it reads Finish routine, tinted (Nate, 2026-12-25).
//
// The panel is the card's right end from 600px up. On a phone it is hidden and Next lives in the
// bottom bar (layout/RoutineBar.jsx), which is on every tab -- unless the bar's place is taken
// (`barHasNext` false), when the card shows it under the row.
//
// Its motion is only ever about a change made while it is on screen: opening Log on a routine that is
// half done draws it still.
export default function RoutineRunCard({ routine, index, progress, catalog, barHasNext, onJump, onNext, onEnd }) {
  const steps = routine.exercises;
  const rowRef = useRef(null);
  const scroll = useSideScroll(rowRef, steps.length);
  const { justDone, moved } = useRunChanges(progress);
  useCurrentStepInView(rowRef, index);
  // One guard for Next and the pictures: on the last step the panel goes, and the second half of a
  // double tap on it would land on whichever picture took its place.
  const isRepeat = useMultiTapGuard();
  const allDone = progress.done.every(Boolean);

  return (
    <section
      className={`card card-flush routine-run${barHasNext ? '' : ' routine-run--own-next'}`}
      aria-label={`Routine: ${routine.name}`}
    >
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
      {progress.nextIndex != null && (
        <NextPanel
          exercise={stepExercise(steps[progress.nextIndex], catalog)}
          index={progress.nextIndex}
          moved={moved}
          isRepeat={isRepeat}
          onNext={onNext}
        />
      )}
    </section>
  );
}

// Names longer than this take the panel's smaller size and its full width. The library's longest is
// 48 letters; a household's own can be 200, cut after three lines (the exercise screen has it all).
const LONG_NAME = 30;

// The whole panel is the button. Its name is "Next exercise" and never the exercise's own, which is
// its description: the picture in the row has that name (log-screen.md).
function NextPanel({ exercise, index, moved, isRepeat, onNext }) {
  const long = exercise.name.length > LONG_NAME;

  return (
    <button
      type="button"
      className={`routine-next${long ? ' routine-next--long' : ''}`}
      aria-label="Next exercise"
      aria-describedby="routine-next-what"
      onClick={(e) => {
        if (!isRepeat(e)) onNext();
      }}
    >
      {/* Keyed by what it shows, so a change draws the new one in. */}
      <span key={index} className={`routine-next-body${moved ? ' routine-next-body--new' : ''}`}>
        <span className="routine-next-eyebrow">Up next</span>
        <span className="routine-next-picture">
          <ExerciseThumb exercise={exercise} large />
        </span>
        <span className="routine-next-foot">
          <span className="routine-next-name" id="routine-next-what">
            {exercise.name}
          </span>
          <span className="routine-next-arrow">
            <IconChevronRight size={20} />
          </span>
        </span>
      </span>
    </button>
  );
}

// What changed since this card first drew, for its motion: `justDone`, the step a set was last logged
// for, and `moved`, whether what comes next has changed. Kept in state and compared while rendering,
// so the change and its motion land in one paint.
function useRunChanges(progress) {
  const doneKey = progress.done.map(Number).join('');
  const [seen, setSeen] = useState({ doneKey, nextIndex: progress.nextIndex, justDone: null, moved: false });
  if (seen.doneKey === doneKey && seen.nextIndex === progress.nextIndex) return seen;
  const added = progress.done.findIndex((isDone, k) => isDone && seen.doneKey[k] !== '1');
  const next = {
    doneKey,
    nextIndex: progress.nextIndex,
    justDone: added >= 0 ? added : null,
    moved: seen.moved || seen.nextIndex !== progress.nextIndex,
  };
  setSeen(next);
  return next;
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
