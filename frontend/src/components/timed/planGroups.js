import { shownStep } from '../../utils/stepAlternatives';
import { SEGMENT } from '../../utils/timedPlay';
import { COOLDOWN, MAIN, SECTIONS, sectionOf } from '../../utils/timedSteps';
import { RoundWord, roundWord } from './playText';

// The whole routine as the player's list draws it: its boxes in order, each exercise in one once, whatever its
// rounds. [{ key, section, circuit, rounds, roundRest, status, rows: [{ step, index }] }], where `index` is the step in the
// run that stands for the exercise: the round under way, the last once past it, else the first.
export function planGroups(run, view) {
  const focus = view.kind === SEGMENT.STEP ? view.stepIndex : view.nextStepIndex;
  const placed = run.steps.map((_, index) => ({ step: shownStep(run, index, view.people), index }));
  return SECTIONS.flatMap((section) => {
    const here = placed.filter(({ step }) => sectionOf(step) === section);
    const circuits = new Map(here.filter(({ step }) => step.circuit).map(({ step }) => [step.circuit.index, step.circuit]));
    if (circuits.size === 0) return [plainGroup(run, view, section, here)];
    return [...circuits.values()].map((circuit) =>
      circuitGroup(circuit, here.filter(({ step }) => step.circuit.index === circuit.index), focus, view),
    );
  }).filter((group) => group.rows.length > 0);
}

// A warm-up, a cool-down, or a Workout with no circuits of its own.
function plainGroup(run, view, section, placed) {
  const rounds = section === MAIN ? (run.rounds ?? 1) : 1;
  const shown = view.section === MAIN ? (view.round ?? 1) : view.section === COOLDOWN ? rounds : 1;
  return {
    key: section,
    section,
    circuit: null,
    rounds,
    roundRest: section === MAIN ? run.roundRest : null,
    status: section === MAIN && view.section === MAIN ? `Round ${shown} of ${rounds}` : undefined,
    rows: section === MAIN ? placed.filter(({ step }) => (step.round ?? 1) === shown) : placed,
  };
}

function circuitGroup(circuit, placed, focus, view) {
  const { rounds, sets } = circuit;
  const last = placed[placed.length - 1].index;
  const underWay = placed[0].index <= focus && focus <= last;
  const round = underWay ? view.round : last < focus ? rounds : 1;
  // Set after set, each exercise is at a round of its own.
  const standsFor = (same) => (sets ? (same.filter(({ index }) => index <= focus).pop() ?? same[0]) : same.find(({ step }) => step.round === round));
  const exercises = [...new Set(placed.map(({ step }) => step.baseIndex))];
  const plays = rounds > 1 ? `${rounds} ${roundWord(circuit)}s` : 'Plays once';
  return {
    key: `circuit-${circuit.index}`,
    section: MAIN,
    circuit,
    rounds,
    roundRest: placed.find(({ step }) => step.rest?.before === 'round')?.step.rest ?? null,
    status: last < focus ? 'Done' : underWay && rounds > 1 ? `${RoundWord(circuit)} ${view.round} of ${rounds}` : plays,
    rows: exercises.map((base) => standsFor(placed.filter(({ step }) => step.baseIndex === base))),
  };
}
