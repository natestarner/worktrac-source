import { Fragment } from 'react';
import { exerciseCount } from '../../utils/routineCard';
import {
  CIRCUIT_ROUNDS_MAX,
  COOLDOWN,
  MAIN,
  SECTION_NAMES,
  WARMUP,
  countsSets,
  hasCircuits,
  repeatsText,
  restAfterCircuit,
  restText,
} from '../../utils/timedSteps';
import { timingText } from '../../utils/circuitTiming';
import Button from '../shared/Button';
import IconButton from '../shared/IconButton';
import SectionLabel from '../shared/SectionLabel';
import { IconChevronRight, IconMinus, IconPencil, IconPlus } from '../shared/icons';

// The routine builder's list: a box for the warm-up, each circuit and the cool-down (timedSteps.js#groupsOf).
// What a plain routine doesn't use isn't here (Nate, Dec 27, "the calmer builder"): its one box says only that
// it plays once, with the rounds beside it, and the rest is under More options (MoreOptions.jsx) until used.

/** Names a box while its sheet is open. Not `group.key`: naming the only circuit gives it another key. */
export const boxOf = (group) => (group.circuit ? group.index : group.section);

export function TimedBoxes({ draft, groups, headed, locked, canRepeat, stepRow, onRounds, onOpen, onRestAfter, onAddTo, onAddAfter, onAddCircuit }) {
  const circuits = hasCircuits(draft);
  const canChange = !locked && canRepeat;
  const boxes = locked || groups.some((g) => g.circuit) ? groups : withEmptyWorkout(groups);
  return boxes.map((group, i) => {
    if (group === EMPTY_WORKOUT) return <Box key="empty" heading={SECTION_NAMES[MAIN]} group={group} onAdd={() => onAddTo(MAIN)} />;
    const { circuit, section } = group;
    const headingOf = (g) => (headed ? SECTION_NAMES[g.section] : 'Exercises');
    return (
      <Fragment key={group.key}>
        <Box
          heading={i > 0 && headingOf(boxes[i - 1]) === headingOf(group) ? null : headingOf(group)}
          group={group}
          head={
            circuit && (
              <BoxHead
                group={group}
                onOpen={circuits && canChange ? () => onOpen(boxOf(group)) : null}
                onRounds={canChange ? onRounds : null}
              />
            )
          }
          onAdd={locked ? null : () => onAddTo(section, circuit?.id ?? null)}
          footer={<Timing group={group} onOpen={canChange ? () => onOpen(boxOf(group)) : null} />}
        >
          {stepRow}
        </Box>
        {circuit && group.last && group.rounds > 1 && onAddAfter && (
          <Button variant="secondary" fullWidth onClick={onAddAfter} className="routine-builder-add routine-builder-add--after" aria-label={`Add exercises after ${group.name}`}>
            <IconPlus size={16} />
            Add exercises
          </Button>
        )}
        {circuit && group.last && onAddCircuit && (
          <Button variant="ghost" fullWidth onClick={onAddCircuit} className="routine-builder-add-circuit">
            Add a circuit
          </Button>
        )}
        {circuit && !group.last && <Between circuit={circuit} next={boxes[i + 1]} onOpen={canChange ? () => onRestAfter(group.index) : null} />}
      </Fragment>
    );
  });
}

// With only a warm-up or a cool-down so far, the Workout is still on the page, between them, to be added to.
const EMPTY_WORKOUT = { rounds: 1, steps: [] };
function withEmptyWorkout(groups) {
  const after = groups.filter((g) => g.section === WARMUP);
  return [...after, EMPTY_WORKOUT, ...groups.slice(after.length)];
}

// The same boxes without a clock: a head only on what goes around, and none on the exercises between.
export function SelfPacedBoxes({ groups, locked, stepRow, onRounds, onOpen, onAddTo }) {
  return groups.map((group) => {
    const loops = group.rounds > 1;
    return (
      <Box
        key={group.key}
        group={group}
        head={loops && <BoxHead group={group} fewest={2} onOpen={locked ? null : () => onOpen(boxOf(group))} onRounds={locked ? null : onRounds} />}
        onAdd={locked ? null : () => onAddTo(MAIN, group.circuit?.id ?? null)}
      >
        {stepRow}
      </Box>
    );
  });
}

function Box({ heading = null, group, head, onAdd, footer = null, children: stepRow }) {
  const { name, rounds, steps } = group;
  const boxName = name ?? heading ?? 'Exercises';
  return (
    <div className={heading ? 'routine-section' : 'routine-section routine-section--next'} role="group" aria-label={boxName}>
      {heading && <SectionLabel className="routine-section-head">{heading}</SectionLabel>}
      <div className={rounds > 1 ? 'routine-list routine-list--repeats' : 'routine-list'}>
        {head}
        {steps.length > 0 && <ol className="routine-steps">{steps.map(({ step, index }, i) => stepRow(step, index, i === steps.length - 1))}</ol>}
        {onAdd && (
          <button type="button" className="circuit-add pressable" aria-label={boxName === 'Exercises' ? 'Add exercises' : `Add exercises to ${boxName}`} onClick={onAdd}>
            <IconPlus size={16} />
            Add exercises
          </button>
        )}
        {footer}
      </div>
    </div>
  );
}

// What a circuit is and how often it plays: "Repeats 3 times · 4 exercises", or by its name once it has one or
// there are others. `onOpen` makes the words the way to its sheet, `onRounds` adds the stepper.
function BoxHead({ group, fewest = 1, onOpen, onRounds }) {
  const { circuit, index, name, rounds, steps } = group;
  const { title, detail } = headText(group);
  const words = (
    <>
      <strong>
        <span className="circuit-head-name">{title}</span>
        {onOpen && <IconPencil size={14} />}
      </strong>
      <span>{detail}</span>
    </>
  );
  const noun = countsSets(circuit, steps.length) ? 'sets' : 'rounds';
  return (
    <div className={rounds > 1 ? 'circuit-head' : 'circuit-head circuit-head--once'}>
      {onOpen ? (
        <button type="button" className="circuit-head-text pressable" aria-label={`Edit ${title}, ${detail}`} onClick={onOpen}>
          {words}
        </button>
      ) : (
        <span className="circuit-head-text">{words}</span>
      )}
      {onRounds && (
        <div className="routine-rounds-stepper" role="group" aria-label={name ? `Rounds, ${name}` : 'Rounds'}>
          <IconButton icon={IconMinus} label={`Fewer ${noun}`} disabled={rounds <= fewest} onClick={() => onRounds(index, rounds - 1)} />
          <span className="routine-rounds-value" aria-live="polite">
            {rounds}
          </span>
          <IconButton icon={IconPlus} label={`More ${noun}`} disabled={rounds >= CIRCUIT_ROUNDS_MAX} onClick={() => onRounds(index, rounds + 1)} />
        </div>
      )}
    </div>
  );
}

function headText({ circuit, name, rounds, steps }) {
  if (name) return { title: name, detail: repeatsText(circuit, steps.length) };
  if (circuit.oneAtATime && rounds > 1) return { title: repeatsText(circuit, steps.length), detail: 'One exercise at a time' };
  const count = exerciseCount({ exercises: steps.map(({ step }) => step) });
  return { title: rounds > 1 ? `Repeats ${rounds} times` : 'Plays once', detail: `${count} ${count === 1 ? 'exercise' : 'exercises'}` };
}

// The foot of a box: every time in it, in words, and the way to change them together. One exercise that plays
// once has its time on its own row already.
function Timing({ group, onOpen }) {
  const { circuit, name, rounds, steps } = group;
  if (steps.length < 2 && rounds < 2) return null;
  const title = circuit && rounds > 1 && steps.length > 1 ? 'Timing and repeats' : 'Timing';
  const text = timingText(group);
  const words = (
    <span>
      <strong>{title}</strong>
      <span>{text}</span>
    </span>
  );
  if (!onOpen) return <p className="circuit-timing">{words}</p>;
  return (
    <button type="button" className="circuit-timing pressable" aria-label={`${title}${name ? `, ${name}` : ''}: ${text}`} onClick={onOpen}>
      {words}
      <IconChevronRight size={16} />
    </button>
  );
}

// The rest before the next circuit, between their boxes.
function Between({ circuit, next, onOpen }) {
  const rest = restText(restAfterCircuit(circuit));
  const text = rest ? `Rest ${rest.replace('Until', 'until')}` : null;
  if (!onOpen) return text && <p className="circuit-between">{text}</p>;
  return (
    <div className="circuit-between">
      <button type="button" className="circuit-between-button pressable" aria-label={`${text ?? 'Add rest'} before ${next.name}`} onClick={onOpen}>
        {text ?? 'Add rest'}
        {text && <IconChevronRight size={14} />}
      </button>
    </div>
  );
}

/** What More options still has to offer a routine: { circuit, after, warmup, cooldown }. */
export function unusedExtras(groups, { timed, circuits }) {
  const has = (section) => groups.some((g) => g.section === section);
  // A timed Workout with nothing in it yet has its own way in on the page (TimedBoxes).
  const circuit = !circuits && (!timed || has(MAIN));
  return { circuit, after: circuit && timed && groups.some((g) => g.circuit && g.rounds > 1), warmup: timed && !has(WARMUP), cooldown: timed && !has(COOLDOWN) };
}
