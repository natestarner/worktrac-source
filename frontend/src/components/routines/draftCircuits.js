import { arrayMove } from '@dnd-kit/sortable';
import { timingOf } from '../../utils/circuitTiming';
import {
  CIRCUIT_ROUNDS_MAX,
  COOLDOWN,
  MAIN,
  ROUNDS_MAX,
  SETS_DEFAULT,
  WARMUP,
  circuitIndexOf,
  circuitsOf,
  groupsOf,
  isLoose,
  isTimedRoutine,
  restAfterCircuit,
  restOf,
  roundRestOf,
  sectionOf,
  sectionRank,
  withStepDefaults,
} from '../../utils/timedSteps';

// The circuits of the routine builder's draft (V206; routineDraft.js is the rest of it). Pure, like that file.
//
// `draft.circuits` is null while the Workout is one plain group: its rounds and rest are then the draft's own,
// as before circuits, and nothing is converted until something needs more than they can say. Otherwise it is
// the list timedSteps.js describes, and each Workout row names its own by `circuitId`. A new circuit's id is
// "c" and a number no key has had; the server gives it a real one.
//
// Rows are kept in play order after every change, and a circuit with no rows left goes, so what the page draws,
// what is saved and what is played are the same list.

/** Where exercises can go besides a circuit there already is: one that adding them makes, or no circuit. */
export const NEW_CIRCUIT = 'new';
export const OWN = 'own';

const isMain = (row) => sectionOf(row) === MAIN;

// Stable: each section and each circuit keeps its own order.
export function inPlayOrder(rows, draft) {
  const circuits = circuitsOf(draft);
  const place = (row) => [sectionRank(sectionOf(row)), isMain(row) ? circuitIndexOf(row, circuits) : 0];
  return rows
    .map((row, i) => ({ row, at: [...place(row), i] }))
    .sort((a, b) => a.at[0] - b.at[0] || a.at[1] - b.at[1] || a.at[2] - b.at[2])
    .map(({ row }) => row);
}

/** Whether two rows are in one box: the same section, and the same circuit in the Workout. */
export function sameBox(draft, a, b) {
  if (sectionOf(a) !== sectionOf(b)) return false;
  const circuits = circuitsOf(draft);
  return !isMain(a) || circuitIndexOf(a, circuits) === circuitIndexOf(b, circuits);
}

/** The rows of one box: `at` is { section, index }, a circuit's place in the Workout. */
export function rowsAt(draft, { section, index }) {
  const circuits = circuitsOf(draft);
  return draft.rows.filter((row) => sectionOf(row) === section && (section !== MAIN || circuitIndexOf(row, circuits) === index));
}

/** The draft without its empty circuits. The last one stays: it is the Workout. */
export function withoutEmpty(draft) {
  if (!draft.circuits) return draft;
  const used = draft.circuits.filter((_, index) => rowsAt(draft, { section: MAIN, index }).length > 0);
  return used.length === 0 || used.length === draft.circuits.length ? draft : { ...draft, circuits: used };
}

// The draft with its circuits as a list, the routine's own rounds and rest as the first.
function listed(draft) {
  if (draft.circuits) return draft;
  const id = `c${draft.nextKey}`;
  return {
    ...draft,
    circuits: [{ ...circuitsOf(draft)[0], id }],
    rows: draft.rows.map((row) => (isMain(row) ? { ...row, circuitId: id } : row)),
    nextKey: draft.nextKey + 1,
  };
}

// A circuit put in the list at `index`, with an id of its own: [draft, id].
function inserted(draft, index, circuit) {
  const id = `c${draft.nextKey}`;
  const circuits = [...draft.circuits.slice(0, index), { ...circuit, id }, ...draft.circuits.slice(index)];
  return [{ ...draft, circuits, nextKey: draft.nextKey + 1 }, id];
}

export const PLAIN = {
  name: null,
  rounds: 1,
  oneAtATime: false,
  roundRestSeconds: null,
  roundRestUntilReady: false,
  restAfterSeconds: null,
  restAfterUntilReady: false,
};

const patched = (draft, index, patch) => ({ ...draft, circuits: draft.circuits.map((c, i) => (i === index ? { ...c, ...patch } : c)) });

// The rest before the next circuit, where a circuit has none yet: the one between its rounds.
export function restOnwards(circuit) {
  if (restOf(circuit.restAfterSeconds, circuit.restAfterUntilReady) || circuit.rounds < 2) return {};
  return { restAfterSeconds: circuit.roundRestSeconds ?? null, restAfterUntilReady: circuit.roundRestUntilReady === true };
}

// `circuit` after the others, the rest before it like the one before that, or the one the last exercise had while it
// was on its own: [draft, id].
function appended(draft, circuit) {
  const { circuits } = draft;
  const last = circuits.length - 1;
  const { restAfterSeconds = null, restAfterUntilReady = false } = looseAt(draft, last)
    ? restOfLast(draft, last)
    : (circuits[last - 1] ?? restOnwards(circuits[last]));
  return inserted(patched(draft, last, { restAfterSeconds, restAfterUntilReady }), circuits.length, circuit);
}

const looseAt = (draft, index) => isLoose(circuitsOf(draft)[index], rowsAt(draft, { section: MAIN, index }).length, isTimedRoutine(draft));

// Whether exercises on their own can join the one there: not one with sets, or with a rest between them that a
// self-paced routine keeps, hidden (draftItems.js#setsAsTargets).
function takesMore(draft, index) {
  const circuit = circuitsOf(draft)[index];
  return looseAt(draft, index) && circuit.rounds < 2 && (isTimedRoutine(draft) || !roundRestOf(circuit) || rowsAt(draft, { section: MAIN, index }).length > 1);
}

function restOfLast(draft, index) {
  const circuit = draft.circuits[index];
  if (restAfterCircuit(circuit)) return circuit;
  const row = rowsAt(draft, { section: MAIN, index }).pop();
  return row ? { restAfterSeconds: row.restAfterSeconds ?? null } : {};
}

// ## "Add a circuit" (Nate, 2026-12-28): an empty box at the end of the Workout, to add exercises to or drag them into.
//
// It is `draft.emptyCircuit`, what somebody already set on it (a name, rounds), and never one of `draft.circuits`: an
// empty one there goes. The first exercise makes it a real circuit; until then nothing of it is saved. One at a time.

/** The draft with an empty circuit waiting at the end of the Workout; the one there is, if there is one. */
export const startCircuit = (draft) => ({ ...draft, emptyCircuit: draft.emptyCircuit ?? {} });
export const setEmptyCircuit = (draft, patch) => (draft.emptyCircuit ? { ...draft, emptyCircuit: { ...draft.emptyCircuit, ...patch } } : draft);
export const dropEmptyCircuit = (draft) => ({ ...draft, emptyCircuit: null });

/** What the page draws: every box in order, the empty one last in the Workout, marked `empty`. */
export function groupsWithEmpty(draft, nameOf) {
  const groups = groupsOf(draft, draft.rows, nameOf);
  if (!draft.emptyCircuit) return groups;
  // As it is with one exercise in it, which is no superset and no circuit yet.
  const [next, id] = addCircuit(draft);
  const empty = groupsOf(next, [...next.rows, { key: 'new', section: MAIN, circuitId: id }], nameOf).find((g) => g.circuit?.id === id);
  const inSection = (section) => groups.filter((g) => g.section === section);
  const main = inSection(MAIN);
  return [...inSection(WARMUP), ...main, { ...empty, index: main.length, last: true, steps: [], empty: true }, ...inSection(COOLDOWN)];
}

/**
 * A new circuit after the others, with nothing in it yet: [draft, id]. It is the empty one, if there is one, and starts
 * like the last one that repeats.
 */
export function addCircuit({ emptyCircuit, ...plain }) {
  const draft = listed(plain);
  // Not an exercise on its own for several sets: a plank for 5 sets says nothing about a circuit's rounds.
  const isBox = (c, index) => c.rounds > 1 && !isLoose(c, rowsAt(draft, { section: MAIN, index }).length, isTimedRoutine(draft));
  const like = draft.circuits.filter(isBox).pop();
  return appended(draft, {
    ...PLAIN,
    rounds: like?.rounds ?? SETS_DEFAULT,
    boxed: true,
    roundRestSeconds: like?.roundRestSeconds ?? null,
    roundRestUntilReady: like?.roundRestUntilReady ?? false,
    ...emptyCircuit,
  });
}

/** Where exercises on their own go: at the end of the Workout. [draft, id] */
export function plainEnd(draft) {
  const circuits = circuitsOf(draft);
  const last = circuits.length - 1;
  return takesMore(draft, last) ? [draft, circuits[last].id] : appended(listed(draft), PLAIN);
}

/** Where exercises go that were asked for at one of the Workout's boxes: into it, or on their own after its last. */
export function endOf(plain, circuitId) {
  const index = circuitIndexOf({ circuitId }, circuitsOf(plain));
  if (!looseAt(plain, index) || takesMore(plain, index)) return [plain, circuitId];
  if (index === circuitsOf(plain).length - 1) return plainEnd(plain);
  return inserted(listed(plain), index + 1, PLAIN);
}

/** One circuit's name, rounds or rests. The only one becomes a list when it is more than plain rounds. */
export function setCircuit(draft, index, patch) {
  const rounds = patch.rounds == null ? null : Math.max(1, Math.min(CIRCUIT_ROUNDS_MAX, Math.floor(patch.rounds) || 1));
  const next = rounds == null ? patch : { ...patch, rounds };
  if (draft.circuits) return patched(draft, index, next);
  if (next.name || rounds > ROUNDS_MAX) return patched(listed(draft), 0, next);
  const { rounds: _rounds, roundRestSeconds: _seconds, roundRestUntilReady: _ready, ...more } = next;
  return Object.values(more).some(Boolean) ? patched(listed(draft), 0, next) : { ...draft, ...next };
}

/** A circuit and its exercises, gone. */
export function removeCircuit(draft, index) {
  const gone = rowsAt(draft, { section: MAIN, index });
  return { ...draft, circuits: draft.circuits.filter((_, i) => i !== index), rows: draft.rows.filter((row) => !gone.includes(row)) };
}

/**
 * Undo for something removed since `was`, the draft before it, which left `after`: these rows and their circuits,
 * back where they were. What else changed since stays.
 */
export function putBack(draft, was, rows, after) {
  if (same(draft, after)) return was;
  if (same(placesOf(draft), placesOf(after))) return undone(draft, was, after);
  const next = { ...draft, rows: [...draft.rows] };
  if (was.circuits && draft.circuits) {
    next.circuits = [...draft.circuits];
    was.circuits.forEach((circuit, index) => {
      if (rows.some((row) => row.circuitId === circuit.id) && !next.circuits.some((c) => c.id === circuit.id)) next.circuits.splice(index, 0, circuit);
    });
  }
  for (const row of rows) next.rows.splice(was.rows.indexOf(row), 0, row);
  return { ...next, rows: inPlayOrder(next.rows, next) };
}

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const placesOf = ({ rows, circuits }) => [rows.map((row) => [row.key, row.section, row.circuitId]), circuits?.map((c) => c.id)];

// Removing one exercise can change the ones around it (draftItems.js), so with nothing moved since, everything is as
// it was but for what somebody changed after it: a name, a time.
function undone(draft, was, after) {
  const merged = (now, before, then) =>
    now && then ? { ...before, ...Object.fromEntries(Object.entries(now).filter(([field, value]) => !same(value, then[field]))) } : before;
  const each = (list, id) => was[list]?.map((item) => merged(...[draft, was, after].map((d) => d[list]?.find((other) => other[id] === item[id]))));
  return { ...merged(draft, was, after), rows: each('rows', 'key'), circuits: each('circuits', 'id') ?? was.circuits };
}

/** The rows of a circuit, for Undo. */
export const rowsInCircuit = (draft, index) => rowsAt(draft, { section: MAIN, index });

export function moveCircuit(draft, index, dir) {
  const next = { ...draft, circuits: arrayMove(draft.circuits, index, index + dir) };
  return { ...next, rows: inPlayOrder(draft.rows, next) };
}

/** The same again, right after it. A name is for one of them, so the copy has none. */
export function duplicateCircuit(plain, index) {
  const draft = listed(plain);
  const from = draft.circuits[index];
  const [next, circuitId] = inserted(patched(draft, index, restOnwards(from)), index + 1, { ...from, name: null });
  const copies = rowsAt(draft, { section: MAIN, index }).map((row, i) => ({ ...row, key: next.nextKey + i, stepId: null, replaces: undefined, loadedChoice: null, circuitId }));
  return { ...next, rows: inPlayOrder([...next.rows, ...copies], next), nextKey: next.nextKey + copies.length };
}

/**
 * One time or rest for a whole box (rowsAt). A first rest goes between a circuit's rounds too while nobody has
 * set one there: "40 on, 20 off" rests after the last exercise as well.
 */
export function setEvery(draft, at, patch) {
  const box = new Set(rowsAt(draft, at));
  const next = { ...draft, rows: draft.rows.map((row) => (box.has(row) ? { ...row, ...patch } : row)) };
  if (at.section !== MAIN || !(patch.restAfterSeconds > 0)) return next;
  const { roundRestSeconds, roundRestUntilReady } = circuitsOf(draft)[at.index];
  return restOf(roundRestSeconds, roundRestUntilReady) ? next : setCircuit(next, at.index, { roundRestSeconds: patch.restAfterSeconds });
}

/**
 * Timed going off. The rounds of a plain Workout have never shown on a self-paced routine, so a Workout that
 * repeats becomes a circuit there: what goes around still does. Not rounds that were hidden to begin with, on a
 * self-paced routine whose Timed switch went on and off again.
 */
export function keepingRounds(draft) {
  const hidden = draft.base?.timed === false && draft.rounds === draft.base.rounds;
  return isTimedRoutine(draft) && !draft.circuits && draft.rounds > 1 && !hidden && draft.rows.some(isMain) ? listed(draft) : draft;
}

// ## What a new exercise's time and rest start as

const TIMES = ['stepMode', 'durationSeconds', 'restAfterSeconds'];
const timesOf = (row) => Object.fromEntries(TIMES.map((field) => [field, row[field] ?? null]));

// Whether somebody chose a time or a rest here, or every exercise still has the ones it came with.
function anyChosen(rows, exerciseOf) {
  return rows.some((row) => {
    const { stepMode, durationSeconds } = withStepDefaults({}, exerciseOf?.(row.exerciseId));
    return row.stepMode !== stepMode || (row.durationSeconds ?? null) !== (durationSeconds ?? null) || row.restAfterSeconds > 0;
  });
}

// What most of a box's exercises have, once somebody chose it: one with a time of its own changes nothing.
function usualTimes(rows, exerciseOf) {
  if (!anyChosen(rows, exerciseOf)) return null;
  const like = (kind, asked) => {
    const timing = timingOf(rows, kind);
    return timing.hasUsual ? asked.find((row) => !timing.others.some((other) => other.step === row)) : null;
  };
  const time = like('time', rows);
  const rest = rows.length > 1 ? like('rest', rows.slice(0, -1)) : rows[0];
  return time && rest ? { ...timesOf(time), restAfterSeconds: rest.restAfterSeconds ?? null } : null;
}

/**
 * The times `count` new exercises start with in a box of a timed routine, one each, or null for their own
 * defaults. What the box already shares; for the first ones in a new circuit, exercise by exercise like the
 * nearest circuit before it with several (a superset's 40 and 30).
 */
export function startingTimes(draft, at, count, exerciseOf) {
  const box = rowsAt(draft, at);
  const each = (times) => times && Array.from({ length: count }, (_, i) => times[Math.min(i, times.length - 1)]);
  if (box.length > 0) {
    const usual = usualTimes(box, exerciseOf);
    return each(usual && [usual]);
  }
  if (at.section !== MAIN) return null;
  const before = Array.from({ length: at.index }, (_, index) => rowsAt(draft, { section: MAIN, index })).filter((rows) => rows.length > 0);
  const like = before.filter((rows) => rows.length > 1).pop() ?? before[before.length - 1];
  return like && anyChosen(like, exerciseOf) ? each(like.map(timesOf)) : null;
}
