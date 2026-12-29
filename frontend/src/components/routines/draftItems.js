import {
  CIRCUIT_ROUNDS_MAX,
  MAIN,
  ROUNDS_MAX,
  SECTIONS,
  WARMUP,
  circuitsOf,
  isLoose,
  isTimedRoutine,
  restAfterCircuit,
  restOf,
  roundRestOf,
  sectionOf,
  setCountOf,
} from '../../utils/timedSteps';
import { NEW_CIRCUIT, OWN, PLAIN, addCircuit, inPlayOrder, restOnwards, rowsAt, withoutEmpty } from './draftCircuits';
import { asOwn } from './routineDraft';

// Moving exercises about in the builder's draft (draftCircuits.js), as somebody sees it: the Workout is a list of
// exercises on their own and of circuits (timedSteps.js#isLoose). Underneath, exercises on their own are circuits
// that play once, or one exercise's sets, so everything here reads the draft as that list, changes it, and writes
// it back. Pure, like that file.
//
//   { warmup: [row], main: [item], cooldown: [row] }, where an item is a circuit { circuit, rows }, or an
//   exercise on its own { row, rounds, roundRestSeconds, roundRestUntilReady, after }.
//
// `after` is the rest before whatever comes next, { seconds, untilReady } or null, so it goes where its exercise
// goes. Kept on the row between two exercises and on the circuit before anything else, it was lost on the way.

const NONE = { seconds: null, untilReady: false };

function itemsOf(draft) {
  const timed = isTimedRoutine(draft);
  const circuits = circuitsOf(draft);
  return circuits.flatMap((circuit, index) => {
    const rows = rowsAt(draft, { section: MAIN, index });
    if (rows.length === 0) return [];
    if (!isLoose(circuit, rows.length, timed)) return [{ circuit, rows }];
    // The last exercise's rest is the circuit's. What its row has is only hidden at the end of the routine, and in
    // a self-paced one, which shows none.
    const end = restAfterCircuit(circuit) ?? (timed && index < circuits.length - 1 ? null : restOf(rows[rows.length - 1].restAfterSeconds));
    const { rounds } = circuit;
    // The rest between its sets, kept hidden while they are a self-paced target (setsAsTargets): one exercise's only.
    const { roundRestSeconds, roundRestUntilReady } = rounds > 1 || rows.length === 1 ? circuit : PLAIN;
    return rows.map((row, i) => ({ row, id: circuit.id, rounds, roundRestSeconds, roundRestUntilReady, after: i < rows.length - 1 ? restOf(row.restAfterSeconds) : end }));
  });
}

const partsOf = (draft) => {
  const inSection = (section) => draft.rows.filter((row) => sectionOf(row) === section);
  return Object.fromEntries(SECTIONS.map((section) => [section, section === MAIN ? itemsOf(draft) : inSection(section)]));
};

// The parts as a draft again. Exercises on their own that follow each other and are done once are one circuit,
// but for one that keeps a rest between sets.
function draftOf(draft, parts) {
  const { warmup, main, cooldown } = parts;
  if (main.length === 0) return { ...draft, rows: [...warmup, ...cooldown], ...(draft.circuits ? { circuits: draft.circuits.slice(0, 1) } : {}) };
  let { nextKey } = draft;
  const used = new Set();
  const idFor = (id) => {
    const own = id != null && !used.has(id) ? id : `c${nextKey++}`;
    used.add(own);
    return own;
  };
  const circuits = [];
  const rows = [];
  let open = false; // the last circuit takes another exercise done once
  // A circuit that ended the Workout had no rest to show after it. Now that something follows it does.
  const all = circuitsOf(draft);
  const ended = all[all.length - 1].id;
  for (const item of main) {
    if (item.circuit) {
      const id = idFor(item.circuit.id);
      const followed = item.circuit.id === ended && item !== main[main.length - 1];
      circuits.push({ ...item.circuit, ...(followed ? restOnwards(item.circuit) : {}), id });
      rows.push(...item.rows.map((row) => ({ ...row, circuitId: id })));
      open = false;
      continue;
    }
    const { seconds, untilReady } = item.after ?? NONE;
    const { roundRestSeconds = null, roundRestUntilReady = false } = item;
    const once = item.rounds < 2 && !restOf(roundRestSeconds, roundRestUntilReady);
    if (!open || !once) {
      circuits.push({ ...PLAIN, id: idFor(item.id), rounds: item.rounds, roundRestSeconds, roundRestUntilReady });
    }
    const last = circuits.length - 1;
    circuits[last] = { ...circuits[last], restAfterSeconds: seconds, restAfterUntilReady: untilReady };
    rows.push({ ...item.row, circuitId: circuits[last].id, restAfterSeconds: untilReady ? (item.row.restAfterSeconds ?? null) : seconds });
    // A row has no "Until ready" of its own, so an exercise with one ends its circuit.
    open = once && !untilReady;
  }
  const next = { ...draft, rows: [...warmup, ...rows, ...cooldown], circuits, nextKey };
  return draft.circuits ? next : (asRounds(draft, next, rows) ?? next);
}

// A routine that never had a list of circuits still needs none while its rounds can say it (draftCircuits.js).
function asRounds(draft, next, main) {
  const [only, ...others] = next.circuits;
  const timed = isTimedRoutine(draft);
  if (others.length > 0 || only.name || only.oneAtATime || only.rounds > (timed ? ROUNDS_MAX : 1)) return null;
  if (only.boxed && main.length < 2) return null;
  const { rounds, roundRestSeconds, roundRestUntilReady } = only;
  return {
    ...draft,
    ...(timed ? { rounds, roundRestSeconds, roundRestUntilReady } : {}),
    rows: next.rows.map((row) => ({ ...row, circuitId: null })),
  };
}

const rowsOf = (item) => (item.circuit ? item.rows : [item.row]);
const holds = (key) => (item) => rowsOf(item).some((row) => row.key === key);
const sameKey = (key) => (row) => row.key === key;
const at = (list, index, ...items) => [...list.slice(0, index), ...items, ...list.slice(index)];

const onItsOwn = (row) => ({ row: { ...row, section: MAIN }, rounds: 1, after: restOf(row.restAfterSeconds) });

// A circuit with an exercise fewer. Two exercises without one of them are no circuit: the other is on its own again,
// for as many sets (which a self-paced routine keeps as that person's target).
function without(item, key, timed) {
  const rows = item.rows.filter((row) => row.key !== key);
  const circuit = { ...item.circuit, boxed: false };
  if (rows.length !== 1 || circuit.name?.trim()) return rows.length > 0 ? [{ circuit, rows }] : [];
  return [{ ...onItsOwnForSets(circuit, rows[0], timed, true), id: circuit.id }];
}

// An exercise of a circuit on its own, for as many sets as the circuit has rounds, resting between them as it did.
function onItsOwnForSets(circuit, row, timed, last) {
  const { rounds, roundRestSeconds, roundRestUntilReady } = circuit;
  const end = last ? restAfterCircuit(circuit) : null;
  if (timed) return { row, rounds, roundRestSeconds, roundRestUntilReady, after: end ?? (last ? null : restOf(row.restAfterSeconds)) };
  return { row: { ...row, targetSetCount: setCountOf(row) ?? rounds }, rounds: 1, after: end ?? restOf(row.restAfterSeconds) };
}

// The parts without one exercise, and that exercise as one on its own.
function takeOut(parts, key, timed) {
  for (const section of SECTIONS) {
    if (section === MAIN) {
      const n = parts.main.findIndex(holds(key));
      if (n === -1) continue;
      const item = parts.main[n];
      if (!item.circuit) {
        // Its rest goes along into a circuit or another section, where only the row can have it.
        const row = item.after?.untilReady ? item.row : { ...item.row, restAfterSeconds: item.after?.seconds ?? null };
        return [{ ...parts, main: parts.main.filter((_, i) => i !== n) }, { ...item, row }];
      }
      const main = parts.main.flatMap((other, i) => (i === n ? without(item, key, timed) : [other]));
      return [{ ...parts, main }, onItsOwn(item.rows.find(sameKey(key)))];
    }
    const row = parts[section].find(sameKey(key));
    if (row) return [{ ...parts, [section]: parts[section].filter((r) => r !== row) }, onItsOwn(row)];
  }
  return [parts, null];
}

const intoSection = (parts, section, index, { row }) => ({ ...parts, [section]: at(parts[section], index, { ...row, section, circuitId: null }) });

// Next to another exercise: in its section, in its circuit, or on its own beside it.
function putBeside(parts, item, key, after) {
  const side = after ? 1 : 0;
  const section = SECTIONS.find((s) => s !== MAIN && parts[s].some(sameKey(key)));
  if (section) return intoSection(parts, section, parts[section].findIndex(sameKey(key)) + side, item);
  const n = parts.main.findIndex(holds(key));
  const beside = parts.main[n];
  if (!beside.circuit) return { ...parts, main: at(parts.main, n + side, item) };
  return { ...parts, main: joined(parts.main, n, item, beside.rows.findIndex(sameKey(key)) + side) };
}

const joined = (main, n, item, index) => main.map((other, i) => (i === n ? { ...other, rows: at(other.rows, index, item.row) } : other));

/** A drag's drop on another exercise, from one index to the other: after it on the way down, before it going up. */
export function moveRow(draft, fromIndex, toIndex) {
  const [row, over] = [draft.rows[fromIndex], draft.rows[toIndex]];
  if (!row || !over || fromIndex === toIndex) return draft;
  const [parts, item] = takeOut(partsOf(draft), row.key, isTimedRoutine(draft));
  return draftOf(draft, putBeside(parts, item, over.key, fromIndex < toIndex));
}

/** A drop between two boxes: on its own, before the circuit at `index` in the Workout, or at its end. */
export function moveRowBetween(draft, key, index) {
  const whole = partsOf(draft);
  // The exercise after that place, unless it is the one being moved.
  const next = draft.circuits
    ? draft.circuits.flatMap((_, i) => (i < index ? [] : rowsAt(draft, { section: MAIN, index: i }))).find((row) => row.key !== key)
    : index === 0 && draft.rows.find((row) => sectionOf(row) === MAIN && row.key !== key);
  const [parts, item] = takeOut(whole, key, isTimedRoutine(draft));
  if (!item) return draft;
  const n = next ? parts.main.findIndex(holds(next.key)) : parts.main.length;
  return draftOf(draft, { ...parts, main: at(parts.main, n, item) });
}

/**
 * The grip's arrow keys: one place up or down. Out of a circuit an exercise is on its own first, and from there it
 * goes into the next one, so every place a drag can reach the keyboard can too. At the end of a section it crosses
 * into the next; with `sections` (the builder shows its headings) also into an empty one, which has no heading on
 * screen, or an exercise moved out of the Warm-up could never go back (Duet, Dec 13).
 */
export function moveRowByOne(draft, index, dir, { sections = false } = {}) {
  const row = draft.rows[index];
  if (!row) return draft;
  const parts = partsOf(draft);
  const section = sectionOf(row);
  const list = section === MAIN ? parts.main : parts[section];
  const n = section === MAIN ? list.findIndex(holds(row.key)) : list.indexOf(row);
  const step = Math.max(dir, 0);

  const box = section === MAIN && list[n].circuit ? list[n] : null;
  const inBox = box?.rows[box.rows.indexOf(row) + dir];
  if (inBox) return moveRow(draft, index, index + dir);
  const [left, item] = takeOut(parts, row.key, isTimedRoutine(draft));
  if (box?.rows.length > 1) return draftOf(draft, { ...left, main: at(left.main, n + step, item) });
  const beside = list[n + dir];
  if (beside) {
    if (section !== MAIN) return moveRow(draft, index, index + dir);
    const to = left.main.indexOf(beside);
    if (!beside.circuit) return draftOf(draft, { ...left, main: at(left.main, to + step, item) });
    return draftOf(draft, { ...left, main: joined(left.main, to, item, dir > 0 ? 0 : beside.rows.length) });
  }

  if (section === MAIN && dir > 0 && draft.emptyCircuit) return intoEmptyCircuit(draft, row.key);
  const neighbour = draft.rows[index + dir];
  const next = sections ? SECTIONS[SECTIONS.indexOf(section) + dir] : neighbour && sectionOf(neighbour);
  if (!next) return draft;
  if (next === MAIN) return draftOf(draft, { ...left, main: at(left.main, dir > 0 ? 0 : left.main.length, item) });
  return draftOf(draft, intoSection(left, next, next === WARMUP ? left[next].length : 0, item));
}

// The first exercise in the circuit that waited, empty, at the end of the Workout. The rounds rest as it did after it,
// while nobody has set a rest there and no circuit before it has one ("40 on, 20 off" rests after the last one too).
// One done for several sets on its own brings them as the rounds, and the rest between them, unless the rounds were set.
function intoEmptyCircuit(draft, key) {
  const alone = partsOf(draft).main.find((item) => !item.circuit && item.row.key === key);
  const [parts, item] = takeOut(partsOf(draft), key, isTimedRoutine(draft));
  if (!item) return draft;
  const sets = (isTimedRoutine(draft) ? alone?.rounds : alone && setCountOf(alone.row)) ?? 1;
  const { roundRestSeconds, roundRestUntilReady } = item;
  const own = sets > 1 ? { rounds: Math.min(sets, CIRCUIT_ROUNDS_MAX), ...(roundRestOf(item) && { roundRestSeconds, roundRestUntilReady }) } : {};
  const [next, circuitId] = addCircuit({ ...draftOf(draft, parts), emptyCircuit: { ...own, ...draft.emptyCircuit } });
  const resting = (c) => (c.id === circuitId && !roundRestOf(c) ? { ...c, roundRestSeconds: restOf(item.row.restAfterSeconds)?.seconds ?? null } : c);
  const rows = inPlayOrder([...next.rows, { ...item.row, section: MAIN, circuitId }], next);
  return withoutEmpty({ ...next, circuits: next.circuits.map(resting), rows });
}

/**
 * Where an exercise goes, from its sheet or a drop: OWN, a circuit's id, or NEW_CIRCUIT for the empty one, where one
 * waits: nothing here makes a circuit (Nate, 2026-12-28). Out of a circuit, right after it.
 */
export function placeRow(draft, key, to) {
  if (to === NEW_CIRCUIT) return draft.emptyCircuit ? intoEmptyCircuit(draft, key) : draft;
  const whole = partsOf(draft);
  const n = whole.main.findIndex(holds(key));
  if (n === -1) return draft;
  const from = whole.main[n];
  if (to === OWN ? !from.circuit : from.circuit && from.circuit.id === to) return draft;
  const [parts, item] = takeOut(whole, key, isTimedRoutine(draft));
  if (to !== OWN) {
    const into = parts.main.findIndex((other) => other.circuit && other.circuit.id === to);
    return into === -1 ? draft : draftOf(draft, { ...parts, main: joined(parts.main, into, item, parts.main[into].rows.length) });
  }
  const after = from.circuit && from.rows.length > 1 ? n + 1 : n;
  return draftOf(draft, { ...parts, main: at(parts.main, after, item) });
}

/** How many sets of an exercise on its own. */
export function setRowSets(draft, key, value) {
  const rounds = Math.max(1, Math.min(CIRCUIT_ROUNDS_MAX, Math.floor(value) || 1));
  const parts = partsOf(draft);
  const main = parts.main.map((item) => (item.circuit || item.row.key !== key ? item : forSets(item, rounds)));
  return draftOf(draft, { ...parts, main });
}

/**
 * Timed switched on or off keeps an exercise's sets, each way in the words of its kind: a timed routine's own sets
 * and the rest between them, or the number of sets a person aims for, that rest kept with it and hidden, through a
 * save too. `draft` is still, or already, timed.
 */
export function setsAsTargets(draft) {
  return withOwnSets(draft, (item) => item.rounds > 1, (item) => ({ ...item, row: { ...item.row, targetSetCount: item.rounds }, rounds: 1 }));
}
export function setsFromTargets(draft) {
  return withOwnSets(
    draft,
    (item) => item.rounds < 2 && (setCountOf(item.row) > 1 || !!roundRestOf(item)),
    // One with no rest kept had none, and has none now: its rest after is no guess at one.
    (item) => forSets({ ...item, rounds: 2 }, setCountOf(item.row) ?? 1),
  );
}

/** A self-paced routine saved with a circuit of one exercise opens as that exercise, for as many sets. */
export function loneSetsAsTargets(draft) {
  return isTimedRoutine(draft) || !draft.circuits ? draft : { ...setsAsTargets({ ...draft, timed: true }), timed: false };
}

function withOwnSets(draft, asked, change) {
  const parts = partsOf(draft);
  const isAsked = (item) => !item.circuit && asked(item);
  if (!parts.main.some(isAsked)) return draft;
  return draftOf(draft, { ...parts, main: parts.main.map((item) => (isAsked(item) ? change(item) : item)) });
}

// The first time an exercise has several sets, they rest between them as it did after it. How many sets a person
// aims for, hidden while the routine is timed, is as many: it is what shows with Timed off.
function forSets(item, rounds) {
  const between = rounds < 2 ? null : (roundRestOf(item) ?? (item.rounds < 2 ? item.after : null));
  const row = item.row.targetSetCount == null ? item.row : { ...item.row, targetSetCount: rounds };
  return { ...item, row, rounds, roundRestSeconds: between?.seconds ?? null, roundRestUntilReady: between?.untilReady ?? false };
}

/**
 * Duplicate (Nate, Dec 3): an exact copy right below it, settings, sets and targets included, as a NEW step (no
 * stepId), in its circuit if it has one. Whoever adds a step plans it, so the copy's sets and reps are theirs.
 */
export function duplicateRow(draft, key) {
  const row = draft.rows.find(sameKey(key));
  if (!row) return draft;
  const copy = { ...asOwn(row), plan: null, key: draft.nextKey, stepId: null, replaces: undefined, loadedChoice: null };
  const parts = partsOf(draft);
  const own = parts.main.find((item) => !item.circuit && item.row === row);
  return draftOf({ ...draft, nextKey: draft.nextKey + 1 }, putBeside(parts, { ...(own ?? onItsOwn(row)), row: copy }, key, true));
}

/** An exercise gone. */
export function removeRow(draft, key) {
  return draftOf(draft, takeOut(partsOf(draft), key, isTimedRoutine(draft))[0]);
}

/** A circuit back to separate exercises, each where it was, with the rests it had. */
export function ungroupCircuit(draft, index) {
  const parts = partsOf(draft);
  const { id } = circuitsOf(draft)[index];
  const main = parts.main.flatMap((item) => {
    if (item.circuit?.id !== id) return [item];
    const end = restAfterCircuit(item.circuit);
    return item.rows.map((row, i) => (i === item.rows.length - 1 && end ? { ...onItsOwn(row), after: end } : onItsOwn(row)));
  });
  return draftOf(draft, { ...parts, main });
}

/**
 * A circuit goes around; every set of one exercise and then the next is exercises on their own with sets (Nate,
 * 2026-12-28). Until then a circuit could do that too, "One at a time", so one saved like that opens as what it is
 * now: the same sets and rests, in the same order.
 */
export function straightSetsApart(draft) {
  if (!draft.circuits?.some((c) => c.oneAtATime)) return draft;
  const timed = isTimedRoutine(draft);
  const parts = partsOf(draft);
  const main = parts.main.flatMap((item) => {
    if (!item.circuit?.oneAtATime) return [item];
    return item.rows.map((row, i) => onItsOwnForSets(item.circuit, row, timed, i === item.rows.length - 1));
  });
  return draftOf(draft, { ...parts, main });
}
