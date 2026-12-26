import { formatRestTime } from '../../utils/datetime';
import { COUNTDOWN, MAIN, SECTIONS, SECTION_NAMES, hasSections, isTimedRoutine, restAfter, roundsOf, sectionOf, stepTargetText, timedTargetText } from '../../utils/timedSteps';
import ExerciseThumb from '../shared/ExerciseThumb';
import { RoundRestLine, RoutineSection } from './RoutineParts';

// The steps as the builder, the player's list and the review draw them (RoutineParts; Nate, 2026-12-26: one
// routine had four looks). Sections, rounds, times and rests only on a timed routine: on a standard one
// they are not played (Nate, Dec 13), so its steps are one box. Each step says this person's own target,
// if they have one; a shared link's steps carry none.
export default function RoutineSteps({ routine, exerciseById }) {
  const timed = isTimedRoutine(routine);
  const rounds = roundsOf(routine);
  const groups =
    timed && hasSections(routine)
      ? SECTIONS.map((section) => ({
          heading: SECTION_NAMES[section],
          steps: routine.exercises.filter((s) => sectionOf(s) === section),
          repeats: section === MAIN && rounds > 1,
        }))
      : [{ heading: 'Exercises', steps: routine.exercises, repeats: false }];
  const roundRest = routine.roundRestUntilReady === true ? 'Until ready' : routine.roundRestSeconds > 0 ? formatRestTime(routine.roundRestSeconds) : null;
  return (
    <section className="routine-page-steps" aria-label="Steps">
      {groups
        .filter(({ steps }) => steps.length > 0)
        .map(({ heading, steps, repeats }) => (
          <RoutineSection
            key={heading}
            heading={heading}
            headingAs="h2"
            rounds={rounds}
            repeats={repeats}
            count={steps.length}
            footer={repeats && roundRest && <RoundRestLine value={roundRest} />}
          >
            {steps.map((step, i) => (
              <Step
                key={step.id ?? `${step.exerciseId}-${i}`}
                step={step}
                exercise={exerciseById.get(step.exerciseId)}
                timed={timed}
                rounds={rounds}
                rest={timed ? restAfter(step, i, steps.length, steps[i + 1]) : 0}
              />
            ))}
          </RoutineSection>
        ))}
    </section>
  );
}

function Step({ step, exercise, timed, rounds, rest }) {
  const target = timed ? timedTargetText(step, exercise, rounds) : stepTargetText(step, exercise);
  return (
    <li className="routine-step plan-item">
      <div className="plan-row routine-page-step-row">
        <span className="plan-thumb">
          <ExerciseThumb exercise={exercise ?? { name: step.exerciseName }} />
        </span>
        <span className="plan-text">
          <span className="plan-name routine-page-step-name">{step.exerciseName}</span>
          {target && <span className="routine-page-step-target">{target}</span>}
        </span>
        {timed && <span className="plan-time">{stepTime(step)}</span>}
      </div>
      {/* The step note (Duet loop 3, S1): a quiet secondary line, as in the builder, running the
          full width UNDER the step's row (round 1: beside the time it squeezed to a sliver at
          320px). Its line breaks are kept. Your own routine and a shared one alike. */}
      {step.note && <p className="routine-step-setting-line routine-page-step-note">{step.note}</p>}
      {rest > 0 && <p className="plan-rest">Rest {formatRestTime(rest)}</p>}
    </li>
  );
}

// "0:40" for a countdown with a time, else "Until done" (an Until done step, or a countdown with no
// time yet, which plays as Until done).
function stepTime(step) {
  return step.stepMode === COUNTDOWN && step.durationSeconds > 0 ? formatRestTime(step.durationSeconds) : 'Until done';
}
