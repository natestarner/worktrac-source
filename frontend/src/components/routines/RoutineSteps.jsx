import { useState } from 'react';
import { formatRestTime } from '../../utils/datetime';
import { exerciseCount } from '../../utils/routineCard';
import { COUNTDOWN, MAIN, SECTIONS, SECTION_NAMES, hasSections, isTimedRoutine, restAfter, roundsOf, sectionOf, stepTargetText, timedTargetText } from '../../utils/timedSteps';
import { alternativesLine, hasAlternatives, stepOptions, writtenStep } from '../../utils/stepAlternatives';
import ExerciseThumb from '../shared/ExerciseThumb';
import Modal from '../shared/Modal';
import { IconChevronRight } from '../shared/icons';
import { ExerciseOptions } from '../swap/ExerciseOptions';
import { RoundRestLine, RoutineSection } from './RoutineParts';
import { haveSeenAlternatives, markAlternativesSeen } from './alternativesSeen';

// The steps as the builder, the player's list and the review draw them (RoutineParts; Nate, 2026-12-26: one
// routine had four looks). Sections, rounds, times and rests only on a timed routine: on a standard one
// they are not played (Nate, Dec 13), so its steps are one box. Each step says this person's own target,
// if they have one; a shared link's steps carry none.
//
// A step with alternatives is a button, to its sheet: choosing yours (`onChoose`), or only looking, on a
// routine shared with you (`shared`) and on one of somebody you can't log for.
export default function RoutineSteps({ routine, exerciseById, onChoose = null, shared = false }) {
  const [openId, setOpenId] = useState(null);
  const [seen, setSeen] = useState(() => haveSeenAlternatives(routine.id));
  const open = (step) => {
    setOpenId(step.id);
    if (shared) return;
    markAlternativesSeen(routine.id);
    setSeen(true);
  };
  const opened = openId == null ? null : routine.exercises.find((s) => s.id === openId);
  const hint = alternativesHint(routine, { shared, seen, canChoose: onChoose != null });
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
      {hint && <p className="routine-page-alternatives">{hint}</p>}
      {groups
        .filter(({ steps }) => steps.length > 0)
        .map(({ heading, steps, repeats }) => (
          <RoutineSection
            key={heading}
            heading={heading}
            headingAs="h2"
            rounds={rounds}
            repeats={repeats}
            count={exerciseCount({ exercises: steps })}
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
                onOpen={open}
              />
            ))}
          </RoutineSection>
        ))}
      {opened && (
        <AlternativesSheet
          step={opened}
          exerciseById={exerciseById}
          shared={shared}
          onChoose={onChoose && ((exercise) => {
            onChoose(opened, exercise);
            setOpenId(null);
          })}
          onClose={() => setOpenId(null)}
        />
      )}
    </section>
  );
}

// How many exercises have alternatives. On your own routine until you have opened one, or chosen.
function alternativesHint(routine, { shared, seen, canChoose }) {
  const count = routine.exercises.filter(hasAlternatives).length;
  if (count === 0) return null;
  if (shared) return `${count} ${count === 1 ? 'has' : 'have'} alternatives. Choose yours after you add it.`;
  if (!canChoose || seen || routine.exercises.some((step) => step.insteadOf)) return null;
  return count === 1
    ? '1 exercise has alternatives. Tap it to choose yours.'
    : `${count} exercises have alternatives. Tap one to choose yours.`;
}

function AlternativesSheet({ step, exerciseById, shared, onChoose, onClose }) {
  const written = writtenStep(step);
  return (
    <Modal
      align="bottom"
      width={480}
      title={onChoose ? 'Which one will you do?' : written.exerciseName}
      onClose={onClose}
      initialFocus="dialog"
    >
      {(onChoose || shared) && (
        <p className="exercise-options-hint">{onChoose ? 'Used every time, until you change it.' : 'Add the routine, then choose the one you do.'}</p>
      )}
      <ExerciseOptions
        label={written.exerciseName}
        options={stepOptions(step)}
        value={step.exerciseId}
        onPick={onChoose}
        exerciseOf={(id) => exerciseById.get(id)}
        detailOf={(option) => (option.own ? 'The routine\u2019s exercise' : null)}
      />
    </Modal>
  );
}

function Step({ step, exercise, timed, rounds, rest, onOpen }) {
  const target = timed ? timedTargetText(step, exercise, rounds) : stepTargetText(step, exercise);
  return (
    <li className="routine-step plan-item">
      <StepRow step={step} onOpen={onOpen}>
        <span className="plan-thumb">
          <ExerciseThumb exercise={exercise ?? { name: step.exerciseName }} />
        </span>
        <span className="plan-text">
          <span className="plan-name routine-page-step-name">{step.exerciseName}</span>
          {target && <span className="routine-page-step-target">{target}</span>}
          {stepLine(step) && <span className="routine-page-step-or">{stepLine(step)}</span>}
        </span>
        {timed && <span className="plan-time">{stepTime(step)}</span>}
      </StepRow>
      {/* The step note (Duet loop 3, S1): a quiet secondary line, as in the builder, running the
          full width UNDER the step's row (round 1: beside the time it squeezed to a sliver at
          320px). Its line breaks are kept. Your own routine and a shared one alike. */}
      {step.note && <p className="routine-step-setting-line routine-page-step-note">{step.note}</p>}
      {rest > 0 && <p className="plan-rest">Rest {formatRestTime(rest)}</p>}
    </li>
  );
}

// What else there is to a step, under its name: what they do instead of, or what they could.
function stepLine(step) {
  return step.insteadOf ? `Instead of ${step.insteadOf.exerciseName}` : alternativesLine(step);
}

// A button only where there is something to choose. One they do instead without it being an alternative
// (picked from all exercises) opens too: it is the way back.
function StepRow({ step, onOpen, children }) {
  if (!hasAlternatives(step) && !step.insteadOf) return <div className="plan-row routine-page-step-row">{children}</div>;
  return (
    <button type="button" className="plan-row routine-page-step-row routine-page-step-open pressable" onClick={() => onOpen(step)}>
      {children}
      <IconChevronRight size={18} className="routine-page-step-chevron" />
    </button>
  );
}

// "0:40" for a countdown with a time, else "Until done" (an Until done step, or a countdown with no
// time yet, which plays as Until done).
function stepTime(step) {
  return step.stepMode === COUNTDOWN && step.durationSeconds > 0 ? formatRestTime(step.durationSeconds) : 'Until done';
}
