import { Fragment } from 'react';
import { useDroppable } from '@dnd-kit/core';
import {
  CIRCUIT_ROUNDS_MAX,
  COOLDOWN,
  MAIN,
  SECTION_NAMES,
  SUPERSET_OR_CIRCUIT,
  WARMUP,
  countsSets,
  joinLoose,
  loopWord,
  repeatsText,
  restAfterCircuit,
  restText,
} from '../../utils/timedSteps';
import { timingText } from '../../utils/circuitTiming';
import Button from '../shared/Button';
import Facts from '../shared/Facts';
import IconButton from '../shared/IconButton';
import SectionLabel from '../shared/SectionLabel';
import { IconChevronRight, IconMinus, IconPencil, IconPlus } from '../shared/icons';
import { NEW_CIRCUIT } from './draftCircuits';

// The routine builder's list: a box for the warm-up, each circuit and the cool-down (timedSteps.js#groupsOf).
// Only a circuit is a box with a head; an exercise on its own is a plain row, for several sets too (Nate, 2026-12-28).
// What a plain routine doesn't use isn't here ("the calmer builder"): it is under More options (MoreOptions.jsx).

/** Names a box while its sheet is open. Not `group.key`: naming the only circuit gives it another key. */
export const boxOf = (group) => (group.circuit ? group.index : group.section);

export function TimedBoxes({ groups, locked, canRepeat, nameOf, stepRow, onRounds, onOpen, onRestAfter, onAddTo, onAddAfter }) {
  const canChange = !locked && canRepeat;
  const boxes = listsOf(locked || groups.some((g) => g.circuit) ? groups : withEmptyWorkout(groups));
  return boxes.map((box, i) => {
    if (box === EMPTY_WORKOUT) return <Box key="empty" heading={SECTION_NAMES[MAIN]} box={box} onAdd={() => onAddTo(MAIN)} />;
    if (box.empty) return <EmptyCircuit key={box.key} box={box} before={boxes[i - 1]} alone={boxes.length === 1} onRounds={onRounds} onOpen={onOpen} onAddTo={onAddTo} />;
    const { circuit, section, loose, last } = box;
    // Exercises on their own have no one time where some are done for several sets, and one alone has its own sheet.
    const timing = !loose || (box.end === box.index && box.steps.length > 1);
    return (
      <Fragment key={box.key}>
        <Box
          dropFirst={circuit && !loose && box.index === 0 && !locked}
          heading={boxes[i - 1]?.section === section ? null : SECTION_NAMES[section]}
          box={box}
          head={circuit && !loose && <BoxHead group={box} onOpen={canChange ? () => onOpen(boxOf(box)) : null} onRounds={canChange ? onRounds : null} />}
          onAdd={locked ? null : () => onAddTo(section, box.addTo)}
          addLabel={addLabel(box)}
          footer={timing && <Timing group={box} onOpen={canChange ? () => onOpen(boxOf(box)) : null} />}
        >
          {stepRow}
        </Box>
        {circuit && !last && (
          <Between rest={loose ? null : restText(restAfterCircuit(circuit))} next={nextName(boxes[i + 1], nameOf)} index={box.end + 1} locked={locked} onOpen={canChange && !loose ? () => onRestAfter(box.index) : null} />
        )}
        {circuit && last && !loose && !locked && <DropBetween index={box.end + 1} />}
        {circuit && last && !loose && onAddAfter && !boxes[i + 1]?.empty && <AddAfter onClick={onAddAfter} />}
      </Fragment>
    );
  });
}

// The way in for an exercise on its own after a last circuit, whose own button adds to the circuit.
function AddAfter({ onClick }) {
  return (
    <Button variant="secondary" fullWidth onClick={onClick} className="routine-builder-add routine-builder-add--after">
      <IconPlus size={16} />
      Add exercises
    </Button>
  );
}

const addLabel = ({ circuit, loose, steps }) =>
  !circuit || loose ? 'Add exercises' : `Add to ${steps.length < 2 ? SUPERSET_OR_CIRCUIT.toLowerCase() : loopWord(steps.length, circuit.oneAtATime)}`;

// The groups as they are drawn: exercises on their own that follow each other are one list, whether each is done
// once or for several sets. `end` is the last circuit a box holds, `addTo` where its "Add exercises" puts them.
function listsOf(groups) {
  const boxes = groups.map((group) => (group === EMPTY_WORKOUT ? group : { ...group, end: group.index, addTo: group.circuit?.id ?? null }));
  return joinLoose(boxes, (list, { end, last, addTo, steps }) => ({ ...list, end, last, addTo, steps: [...list.steps, ...steps] }));
}

// With only a warm-up or a cool-down so far, the Workout is still on the page, between them, to be added to.
const EMPTY_WORKOUT = { rounds: 1, steps: [] };
function withEmptyWorkout(groups) {
  const after = groups.filter((g) => g.section === WARMUP);
  return [...after, EMPTY_WORKOUT, ...groups.slice(after.length)];
}

// The same boxes without a clock.
export function SelfPacedBoxes({ groups, locked, stepRow, onRounds, onOpen, onAddTo, onAddAfter }) {
  return listsOf(locked || groups.some((g) => g.circuit) ? groups : withEmptyWorkout(groups)).map((box, i, all) => {
    if (box === EMPTY_WORKOUT) return <Box key="empty" heading={SECTION_NAMES[MAIN]} box={box} onAdd={() => onAddTo(MAIN)} />;
    if (box.empty) return <EmptyCircuit key={box.key} box={box} before={all[i - 1]} alone={all.length === 1} onRounds={onRounds} onOpen={onOpen} onAddTo={onAddTo} />;
    const loops = !!box.circuit && !box.loose;
    return (
      <Fragment key={box.key}>
        <Box
          dropFirst={loops && box.index === 0 && !locked}
          box={box}
          heading={all[i - 1]?.section === box.section ? null : SECTION_NAMES[box.section]}
          head={loops && <BoxHead group={box} onOpen={locked ? null : () => onOpen(boxOf(box))} onRounds={locked ? null : onRounds} />}
          onAdd={locked ? null : () => onAddTo(box.section, box.addTo)}
          addLabel={addLabel(box)}
        >
          {stepRow}
        </Box>
        {box.end != null && !locked && (!box.last || loops) && <DropBetween index={box.end + 1} />}
        {loops && box.last && onAddAfter && !all[i + 1]?.empty && <AddAfter onClick={onAddAfter} />}
      </Fragment>
    );
  });
}

// A circuit just added, with nothing in it yet: the same box, for either kind of routine. Its exercises come from its
// button, or are dragged in, where there are any to drag.
function EmptyCircuit({ box, before, alone, onRounds, onOpen, onAddTo }) {
  return (
    <Box
      heading={before?.section === MAIN ? null : SECTION_NAMES[MAIN]}
      box={box}
      head={<BoxHead group={box} onOpen={() => onOpen(boxOf(box))} onRounds={onRounds} />}
      onAdd={() => onAddTo(MAIN, NEW_CIRCUIT)}
    >
      {!alone && (
        <DropBetween id={EMPTY_CIRCUIT} className="circuit-empty">
          <p>Drag exercises here, or add new ones.</p>
        </DropBetween>
      )}
    </Box>
  );
}

function Box({ heading = null, dropFirst = false, box, head, onAdd, addLabel = 'Add exercises', footer = null, children: stepRow }) {
  const { rounds, steps, empty } = box;
  const boxName = head ? titleOf(box) : (heading ?? SECTION_NAMES[MAIN]);
  return (
    <div className={heading ? 'routine-section' : 'routine-section routine-section--next'} role="group" aria-label={boxName} data-empty-circuit={empty || undefined}>
      {heading && <SectionLabel className="routine-section-head">{heading}</SectionLabel>}
      {dropFirst && <DropBetween index={0} className="drop-between--first" />}
      <div className={head && rounds > 1 ? 'routine-list routine-list--repeats' : 'routine-list'}>
        {head}
        {steps.length > 0 && <ol className="routine-steps">{steps.map(({ step, index }, i) => stepRow(step, index, i === steps.length - 1))}</ol>}
        {empty && stepRow}
        {onAdd && (
          <button type="button" className="circuit-add pressable" aria-label={head ? `Add exercises to ${boxName}` : box.section && box.section !== MAIN ? `Add exercises to ${boxName}` : 'Add exercises'} onClick={onAdd}>
            <IconPlus size={16} />
            {addLabel}
          </button>
        )}
        {footer}
      </div>
    </div>
  );
}

/** What a box is called: exercises on their own have only the section's name. */
export const titleOf = ({ name }) => name ?? SECTION_NAMES[MAIN];

// What a circuit is called and how often it plays. `onOpen` makes the words the way to its sheet, `onRounds` adds the
// stepper. Down to 2: a circuit that plays once is only its exercises (Ungroup), unless it has a name to keep.
function BoxHead({ group, onOpen, onRounds }) {
  const { circuit, index, rounds, steps } = group;
  const title = titleOf(group);
  const detail = repeatsText(circuit, steps.length);
  const fewest = circuit.name?.trim() ? 1 : 2;
  const words = (
    <>
      <strong>
        {/* Too narrow for it, it breaks after the slash, not inside "circuit". */}
        <span className="circuit-head-name">{title === SUPERSET_OR_CIRCUIT ? <>Superset/<wbr />circuit</> : title}</span>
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
        <div className="routine-rounds-stepper" role="group" aria-label={`Rounds, ${title}`}>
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

// The foot of a box: every time in it, in words, and the way to change them together. One exercise that plays
// once has its time on its own row already.
function Timing({ group, onOpen }) {
  const { name, rounds, steps } = group;
  if (steps.length < 2 && rounds < 2) return null;
  const text = timingText(group);
  const words = (
    <span>
      <strong>Timing</strong>
      <Facts parts={text} />
    </span>
  );
  if (!onOpen) return <p className="circuit-timing">{words}</p>;
  return (
    <button type="button" className="circuit-timing pressable" aria-label={`Timing${name ? `, ${name}` : ''}: ${text}`} onClick={onOpen}>
      {words}
      <IconChevronRight size={16} />
    </button>
  );
}

// Between two boxes: the rest before the next one, and a place to drop an exercise on its own.
function Between({ rest, next, index, locked, onOpen }) {
  const text = rest ? `Rest ${rest.replace('Until', 'until')}` : null;
  if (locked || !onOpen) return text ? <p className="circuit-between">{text}</p> : locked ? null : <DropBetween index={index} />;
  return (
    <DropBetween index={index} className="circuit-between">
      <button type="button" className="circuit-between-button pressable" aria-label={`${text ?? 'Add rest'} before ${next}`} onClick={onOpen}>
        {text ?? 'Add rest'}
        {text && <IconChevronRight size={14} />}
      </button>
    </DropBetween>
  );
}

/** What comes after a rest, in words: a circuit by its name, else the exercise itself. */
export const nextName = (box, nameOf) => (box.loose || !box.name ? nameOf(box.steps[0].step) : box.name);

/** Where a drag was dropped that goes into the empty circuit. */
export const EMPTY_CIRCUIT = 'empty-circuit';
const DROP = 'between-';
/** The place in the Workout a drag was dropped at, before the circuit at that index, or null for on an exercise. */
export const droppedBetween = (id) => (String(id).startsWith(DROP) ? Number(String(id).slice(DROP.length)) : null);

function DropBetween({ index, id = `${DROP}${index}`, className = '', children }) {
  const { setNodeRef, isOver } = useDroppable({ id });
  return (
    <div ref={setNodeRef} className={`drop-between ${className}${isOver ? ' drop-between--over' : ''}`}>
      {children}
    </div>
  );
}

/** What More options still has to offer a routine: { circuit, warmup, cooldown }. There can always be another circuit. */
export function unusedExtras(groups, { sections }) {
  const has = (section) => groups.some((g) => g.section === section);
  return { circuit: true, warmup: sections && !has(WARMUP), cooldown: sections && !has(COOLDOWN) };
}
