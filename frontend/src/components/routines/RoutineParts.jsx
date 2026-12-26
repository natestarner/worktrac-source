import ExerciseThumb from '../shared/ExerciseThumb';
import SectionLabel from '../shared/SectionLabel';
import { IconRepeat } from '../shared/icons';

// The pieces the routine builder and the routine review draw alike (the review hand-off: the review
// is the builder's look). One copy each, so the two screens cannot drift apart.

// One section of a routine: a bare heading (no "Plays once" on either screen: Nate, Dec 9 for the
// builder, Dec 13 for the review), and its steps in one container. A repeating Workout is the accent box, "Repeats N times" at its
// top; `footer` goes at its foot (the builder's round rest).
export function RoutineSection({ heading, rounds = 1, repeats = false, count, footer, children }) {
  return (
    <div className="routine-section" role="group" aria-label={heading}>
      <SectionLabel className="routine-section-head">
        {heading}
      </SectionLabel>
      <div className={repeats ? 'routine-list routine-list--repeats' : 'routine-list'}>
        {repeats && (
          <p className="routine-repeats-label">
            <IconRepeat size={14} />
            <strong>Repeats {rounds} times</strong>
            <span>
              {count} {count === 1 ? 'exercise' : 'exercises'}
            </span>
          </p>
        )}
        <ol className="routine-steps">{children}</ol>
        {footer}
      </div>
    </div>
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
