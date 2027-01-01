import { Fragment, useState } from 'react';
import { formatRestTime } from '../../utils/datetime';
import { targetIn } from '../../utils/formulas';
import {
  COUNTDOWN,
  MAIN,
  SECTION_NAMES,
  countsSets,
  groupsOf,
  hasCircuits,
  hasSections,
  namesSections,
  isTimedRoutine,
  joinLoose,
  ownSets,
  repeatsText,
  restAfter,
  restAfterCircuit,
  restText,
  roundRestOf,
  stepTargetText,
  timedTargetText,
} from '../../utils/timedSteps';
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
// if they have one, in the household's `unit`; a shared link's steps carry none.
//
// A step with alternatives is a button, to its sheet: choosing yours (`onChoose`), or only looking, at what a link
// shares (`shared`: 'routine' or 'program', whichever has to be added first) and at one of somebody you can't log for.
export default function RoutineSteps({ routine, exerciseById, unit = null, onChoose = null, shared = null }) {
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
  return (
    <section className="routine-page-steps" aria-label="Steps">
      {hint && <p className="routine-page-alternatives">{hint}</p>}
      {groupsIn(routine).map(({ key, heading, name, rounds, rows, status, roundRest, sets, next }) => (
        <Fragment key={key}>
          <RoutineSection
            heading={heading}
            headingAs="h2"
            name={name}
            rounds={rounds}
            repeats={rounds > 1}
            status={status}
            footer={roundRest && <RoundRestLine value={roundRest} sets={sets} />}
          >
            {rows.map(({ step, plays, own, rest }, i) => (
              <Step
                key={step.id ?? `${step.exerciseId}-${i}`}
                step={step}
                exercise={exerciseById.get(step.exerciseId)}
                unit={unit}
                timed={timed}
                rounds={plays}
                own={own}
                rest={rest}
                onOpen={open}
              />
            ))}
          </RoutineSection>
          {next && <p className="circuit-between">{next}</p>}
        </Fragment>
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

// The routine's lists (timedSteps.js#groupsOf), as this page draws them. A self-paced routine has no rests, and with
// nothing to go around and no warm-up or cool-down it is one list. Each row: how often it `plays`, its `own` sets where
// it is an exercise on its own, and the `rest` after it, in words.
function groupsIn(routine) {
  const timed = isTimedRoutine(routine);
  const several = hasCircuits(routine);
  if (!several && !namesSections(routine.exercises) && !(timed && hasSections(routine))) {
    return [{ key: 'all', heading: SECTION_NAMES[MAIN], rounds: 1, rows: rowsOf(routine.exercises, { timed }) }];
  }
  const lists = groupsOf(routine).map((group) => {
    const { key, circuit, rounds, loose } = group;
    const steps = group.steps.map(({ step }) => step);
    const after = timed && !group.last ? restWords(restAfterCircuit(circuit)) : null;
    if (loose) {
      const own = ownSets(rounds, timed ? roundRestOf(circuit) : null);
      return { key, heading: SECTION_NAMES[group.section], loose, rounds: 1, rows: rowsOf(steps, { timed, plays: rounds, own, after }) };
    }
    return {
      key,
      heading: SECTION_NAMES[group.section],
      name: several && circuit ? group.name : null,
      rounds,
      rows: rowsOf(steps, { timed, plays: rounds }),
      status: several && circuit ? repeatsText(circuit, steps.length) : undefined,
      roundRest: timed && rounds > 1 ? restText(roundRestOf(circuit)) : null,
      sets: countsSets(circuit, steps.length),
      next: after,
    };
  });
  return joinLoose(lists, (list, { rows }) => ({ ...list, rows: [...list.rows, ...rows] })).map((list, i, all) =>
    i > 0 && all[i - 1].heading === list.heading ? { ...list, heading: null } : list,
  );
}

const restWords = (rest) => (rest ? `Rest ${restText(rest).replace('Until', 'until')}` : null);

function rowsOf(steps, { timed, plays = 1, own = [], after = null }) {
  return steps.map((step, i) => {
    const seconds = timed ? restAfter(step, i, steps.length, steps[i + 1]) : 0;
    return { step, plays, own, rest: i === steps.length - 1 ? after : seconds > 0 ? `Rest ${formatRestTime(seconds)}` : null };
  });
}

// How many exercises have alternatives. On your own routine until you have opened one, or chosen.
function alternativesHint(routine, { shared, seen, canChoose }) {
  const count = routine.exercises.filter(hasAlternatives).length;
  if (count === 0) return null;
  if (shared) {
    const then = `Choose yours once ${shared === 'program' ? 'the program is' : 'it’s'} saved.`;
    return count === 1 ? `1 exercise has alternatives. ${then}` : `${count} exercises have alternatives. ${then}`;
  }
  if (!canChoose || seen || routine.exercises.some((step) => step.insteadOf)) return null;
  return count === 1
    ? '1 exercise has alternatives. Tap it to choose yours.'
    : `${count} exercises have alternatives. Tap one to choose yours.`;
}

// Only to look at, the title says what the list is: under the exercise's name alone, it read as anything
// (Nate, 2026-12-30). The exercise itself is in the title and on the page behind, so it isn't a row too.
function AlternativesSheet({ step, exerciseById, shared, onChoose, onClose }) {
  const written = writtenStep(step);
  const options = stepOptions(step);
  const hint = onChoose ? 'Used every time, until you change it.' : shared && `Add the ${shared}, then choose the one you do.`;
  return (
    <Modal
      align="bottom"
      width={480}
      title={onChoose ? 'Which one will you do?' : `Alternatives to ${written.exerciseName}`}
      onClose={onClose}
      initialFocus="dialog"
    >
      {hint && <p className="exercise-options-hint">{hint}</p>}
      <ExerciseOptions
        label={onChoose ? written.exerciseName : 'Alternatives'}
        options={onChoose ? options : options.filter((option) => !option.own)}
        value={step.exerciseId}
        onPick={onChoose}
        exerciseOf={(id) => exerciseById.get(id)}
        detailOf={(option) => (option.own ? 'The routine\u2019s exercise' : null)}
      />
    </Modal>
  );
}

function Step({ step, exercise, unit, timed, rounds, own: [sets, between], rest, onOpen }) {
  const numbers = (timed ? timedTargetText : stepTargetText)(targetIn(step, unit), exercise, rounds);
  const target = [sets, numbers, between].filter(Boolean).join(' · ');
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
      {rest && <p className="plan-rest">{rest}</p>}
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
