import ExerciseThumb from '../shared/ExerciseThumb';
import SectionLabel from '../shared/SectionLabel';
import { IconRepeat } from '../shared/icons';

// The pieces the routine builder, a routine's own page, the player's routine list and the review draw alike (the
// review hand-off: the review is the builder's look). One copy each, so the screens cannot drift apart.

// One section of a routine: a bare heading (no "Plays once" on either screen: Nate, Dec 9 for the
// builder, Dec 13 for the review), and its steps in one container. A repeating Workout is the accent box, "Repeats N times" at its
// top; `footer` goes at its foot (the rest between rounds). `status` takes the exercise count's place
// (the player's "Round 2 of 3").
//
// A Workout of several circuits (V205) is a container for each, `name` at its top, under the one `heading`: the
// ones after the first have none.
export function RoutineSection({ heading, headingAs, rounds = 1, repeats = false, count, status, footer, children, name = null }) {
  const title = name ?? (repeats ? `Repeats ${rounds} times` : null);
  return (
    <div className={heading ? 'routine-section' : 'routine-section routine-section--next'} role="group" aria-label={name ?? heading ?? 'Exercises'}>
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
            <span>{status ?? `${count} ${count === 1 ? 'exercise' : 'exercises'}`}</span>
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
        <span className={`step-editor-context${contextClassName ? ` ${contextClassName}` : ''}`}>{context}</span>
        {children}
      </span>
      {end}
    </div>
  );
}
