import { Children } from 'react';
import ExerciseThumb from '../shared/ExerciseThumb';
import Facts from '../shared/Facts';
import SectionLabel from '../shared/SectionLabel';
import { IconRepeat } from '../shared/icons';
import { LoopWord, MAIN, SECTION_NAMES } from '../../utils/timedSteps';

// The pieces the routine builder, a routine's own page, the player's routine list and the review draw alike (the
// review hand-off: the review is the builder's look). One copy each, so the screens cannot drift apart.

// One section of a routine: a bare heading (no "Plays once" on either screen: Nate, Dec 9 for the
// builder, Dec 13 for the review), and its steps in one container. A circuit is the accent box, its name and "3 rounds"
// at its top; `footer` goes at its foot (the rest between rounds). `status` takes the rounds' place (the player's
// "Round 2 of 3"). Exercises on their own have no top and no accent (timedSteps.js#isLoose; Nate, 2026-12-28).
//
// A Workout of several circuits (V206) is a container for each, `name` at its top, under the one `heading`: the
// ones after the first have none.
export function RoutineSection({ heading, headingAs, rounds = 1, repeats = false, status, footer, children, name = null }) {
  const title = name ?? (repeats ? LoopWord(Children.count(children)) : null);
  return (
    <div className={heading ? 'routine-section' : 'routine-section routine-section--next'} role="group" aria-label={title ?? heading ?? SECTION_NAMES[MAIN]}>
      {heading && (
        <SectionLabel as={headingAs} className="routine-section-head">
          {heading}
        </SectionLabel>
      )}
      <div className={repeats ? 'routine-list routine-list--repeats' : 'routine-list'}>
        {title && (
          <p className={repeats ? 'routine-repeats-label' : 'routine-repeats-label routine-repeats-label--once'}>
            {repeats && <IconRepeat size={14} />}
            <strong>{title}</strong>
            <span>{status ?? `${rounds} rounds`}</span>
          </p>
        )}
        <ol className="routine-steps">{children}</ol>
        {footer}
      </div>
    </div>
  );
}

// "Rest between rounds 1:00" at the foot of the repeating box, to read (the builder's own is a button). `sets`:
// where a round is a set of one exercise.
export function RoundRestLine({ value, sets = false }) {
  return (
    <p className="routine-round-rest">
      <span>Rest between {sets ? 'sets' : 'rounds'}</span>
      <span className="routine-round-rest-value">{value}</span>
    </p>
  );
}

// The top of a step's bottom sheet: the exercise's picture beside a context line and, optionally, a
// second line (the builder's muscles).
export function StepSheetHead({ exercise, context, contextClassName, end = null, children }) {
  return (
    <div className="step-editor-head">
      <ExerciseThumb exercise={exercise} />
      <span className="step-editor-head-text">
        <span className={`step-editor-context${contextClassName ? ` ${contextClassName}` : ''}`}>{typeof context === 'string' ? <Facts parts={context} /> : context}</span>
        {children}
      </span>
      {end}
    </div>
  );
}
