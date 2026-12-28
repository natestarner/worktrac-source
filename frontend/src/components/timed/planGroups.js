import { shownStep } from '../../utils/stepAlternatives';
import { SEGMENT } from '../../utils/timedPlay';
import { COOLDOWN, MAIN, SECTIONS, isLoose, joinLoose, ownSets, restAfter, restText, sectionOf } from '../../utils/timedSteps';
import { formatRestTime } from '../../utils/datetime';
import { RoundWord, roundWord } from './playText';

// The whole routine as the player's list draws it: its boxes in order, each exercise in one once, whatever its
// rounds. [{ key, section, circuit, rounds, roundRest, status, loose, after, rows: [{ step, index, own, rest }] }], where `index`
// is the step in the run that stands for the exercise: the round under way, the last once past it, else the first.
// Exercises on their own that follow each other are one list (`loose`), each with its `own` sets in words; `rest` is
// the one after a row and `after` the one after a circuit, in words.
export function planGroups(run, view) {
  const focus = view.kind === SEGMENT.STEP ? view.stepIndex : view.nextStepIndex;
  const placed = run.steps.map((_, index) => ({ step: shownStep(run, index, view.people), index }));
  const groups = SECTIONS.flatMap((section) => {
    const here = placed.filter(({ step }) => sectionOf(step) === section);
    const circuits = new Map(here.filter(({ step }) => step.circuit).map(({ step }) => [step.circuit.index, step.circuit]));
    if (circuits.size === 0) return [plainGroup(run, view, section, here)];
    return [...circuits.values()].map((circuit) =>
      circuitGroup(circuit, here.filter(({ step }) => step.circuit.index === circuit.index), focus, view),
    );
  }).filter((group) => group.rows.length > 0);
  return joinLoose(groups, (list, { rows }) => ({ ...list, rows: [...list.rows, ...rows] }));
}

const restWords = (rest) => (rest ? `Rest ${restText(rest).replace('Until', 'until')}` : null);

// `after` is the rest that follows the last of them.
function withRests(rows, { own = [], after = null } = {}) {
  return rows.map((row, i) => {
    const seconds = restAfter(row.step, i, rows.length, rows[i + 1]?.step);
    return { ...row, own, rest: i === rows.length - 1 ? restWords(after) : seconds > 0 ? `Rest ${formatRestTime(seconds)}` : null };
  });
}

// One list: no name, no rounds at its top or its foot.
function looseGroup(group, after) {
  return { ...group, loose: true, rounds: 1, roundRest: null, status: undefined, rows: withRests(group.rows, { own: ownSets(group.rounds, group.roundRest), after }) };
}

// A warm-up, a cool-down, or a Workout with no circuits of its own.
function plainGroup(run, view, section, placed) {
  const rounds = section === MAIN ? (run.rounds ?? 1) : 1;
  const shown = view.section === MAIN ? (view.round ?? 1) : view.section === COOLDOWN ? rounds : 1;
  const group = {
    key: section,
    section,
    circuit: null,
    rounds,
    roundRest: section === MAIN ? run.roundRest : null,
    status: section === MAIN && view.section === MAIN ? `Round ${shown} of ${rounds}` : undefined,
    rows: section === MAIN ? placed.filter(({ step }) => (step.round ?? 1) === shown) : placed,
  };
  if (section === MAIN && isLoose({ rounds }, group.rows.length)) return looseGroup(group);
  return { ...group, rows: withRests(group.rows) };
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
  const group = {
    key: `circuit-${circuit.index}`,
    section: MAIN,
    circuit,
    rounds,
    roundRest: placed.find(({ step }) => step.rest?.before === 'round')?.step.rest ?? null,
    status: last < focus ? 'Done' : underWay && rounds > 1 ? `${RoundWord(circuit)} ${view.round} of ${rounds}` : plays,
    rows: exercises.map((base) => standsFor(placed.filter(({ step }) => step.baseIndex === base))),
  };
  const after = placed.find(({ step }) => step.rest?.before === 'circuit')?.step.rest;
  return circuit.loose ? looseGroup(group, after) : { ...group, after: restWords(after), rows: withRests(group.rows) };
}
