import { arrayMove } from '@dnd-kit/sortable';
import { timingOf } from '../../utils/circuitTiming';
import {
  CIRCUIT_ROUNDS_MAX,
  MAIN,
  ROUNDS_MAX,
  SETS_DEFAULT,
  circuitIndexOf,
  circuitsOf,
  isTimedRoutine,
  restOf,
  sectionOf,
  sectionRank,
  setCountOf,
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

const PLAIN = {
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
function restOnwards(circuit) {
  if (restOf(circuit.restAfterSeconds, circuit.restAfterUntilReady) || circuit.rounds < 2) return {};
  return { restAfterSeconds: circuit.roundRestSeconds ?? null, restAfterUntilReady: circuit.roundRestUntilReady === true };
}

// `circuit` after the others, the rest before it like the one before that: [draft, id].
function appended(draft, circuit) {
  const { circuits } = draft;
  const last = circuits.length - 1;
  const { restAfterSeconds = null, restAfterUntilReady = false } = circuits[last - 1] ?? restOnwards(circuits[last]);
  return inserted(patched(draft, last, { restAfterSeconds, restAfterUntilReady }), circuits.length, circuit);
}

/** A new circuit after the others, with nothing in it yet: [draft, id]. It starts like the last one that repeats. */
export function addCircuit(plain) {
  const draft = listed(plain);
  const like = draft.circuits.filter((c) => c.rounds > 1).pop();
  return appended(draft, {
    ...PLAIN,
    rounds: like?.rounds ?? SETS_DEFAULT,
    oneAtATime: like?.oneAtATime ?? false,
    roundRestSeconds: like?.roundRestSeconds ?? null,
    roundRestUntilReady: like?.roundRestUntilReady ?? false,
  });
}

/** Where an exercise that is done once goes: after the last superset or circuit that repeats. [draft, id] */
export function plainEnd(draft) {
  const circuits = circuitsOf(draft);
  const last = circuits[circuits.length - 1];
  return last.rounds < 2 ? [draft, last.id] : appended(listed(draft), PLAIN);
}

/** One circuit's name, order, rounds or rests. The only one becomes a list when it is more than plain rounds. */
export function setCircuit(draft, index, patch) {
  const rounds = patch.rounds == null ? null : Math.max(1, Math.min(CIRCUIT_ROUNDS_MAX, Math.floor(patch.rounds) || 1));
  const next = rounds == null ? patch : { ...patch, rounds };
  if (draft.circuits) return patched(draft, index, next);
  if (next.name || next.oneAtATime || rounds > ROUNDS_MAX) return patched(listed(draft), 0, next);
  const { rounds: _rounds, roundRestSeconds: _seconds, roundRestUntilReady: _ready, ...more } = next;
  return Object.values(more).some(Boolean) ? patched(listed(draft), 0, next) : { ...draft, ...next };
}

/** A circuit and its exercises, gone. */
export function removeCircuit(draft, index) {
  const gone = rowsAt(draft, { section: MAIN, index });
  return { ...draft, circuits: draft.circuits.filter((_, i) => i !== index), rows: draft.rows.filter((row) => !gone.includes(row)) };
}

/**
 * Undo for something removed since `was`, the draft before it: these rows and their circuits, back where they
 * were. What else changed since stays.
 */
export function putBack(draft, was, rows) {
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
  const copies = rowsAt(draft, { section: MAIN, index }).map((row, i) => ({ ...row, key: next.nextKey + i, stepId: null, loadedChoice: null, circuitId }));
  return { ...next, rows: inPlayOrder([...next.rows, ...copies], next), nextKey: next.nextKey + copies.length };
}

/** "Start a new circuit here": this exercise and the ones after it in its box become one of their own. */
export function splitCircuit(plain, key) {
  const draft = listed(plain);
  const index = circuitIndexOf(draft.rows.find((row) => row.key === key), draft.circuits);
  const from = draft.circuits[index];
  const box = rowsAt(draft, { section: MAIN, index });
  const moving = new Set(box.slice(box.findIndex((row) => row.key === key)));
  // The two were one, so nothing rests between them yet; the rest that followed goes on following.
  const [next, circuitId] = inserted(patched(draft, index, { restAfterSeconds: null, restAfterUntilReady: false }), index + 1, { ...from, name: null });
  return { ...next, rows: next.rows.map((row) => (moving.has(row) ? { ...row, circuitId } : row)) };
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

// ## Supersets in a self-paced routine: "Superset with Barbell Row" on an exercise's sheet, and Ungroup.

/** The exercise after this one, when the two could go around together; null when they do, or it does already. */
export function nextToPair(draft, key) {
  const at = draft.rows.findIndex((row) => row.key === key);
  const [row, next] = [draft.rows[at], draft.rows[at + 1]];
  if (!row || !next || !isMain(row) || !isMain(next)) return null;
  const circuits = circuitsOf(draft);
  return circuits[circuitIndexOf(next, circuits)].rounds > 1 ? null : next;
}

/** This exercise and the next become a superset, or the next one joins the superset this one ends. */
export function pairWithNext(plain, key) {
  const next = nextToPair(plain, key);
  if (!next) return plain;
  const draft = listed(plain);
  const row = draft.rows.find((r) => r.key === key);
  const index = circuitIndexOf(row, draft.circuits);
  if (draft.circuits[index].rounds > 1) {
    const { circuitId } = row;
    return withoutEmpty({ ...draft, rows: draft.rows.map((r) => (r.key === next.key ? { ...r, circuitId } : r)) });
  }
  // The plain exercises around them stay plain, before it and after it.
  const box = rowsAt(draft, { section: MAIN, index });
  const after = new Set(box.slice(box.findIndex((r) => r.key === next.key) + 1).map((r) => r.key));
  const sets = Math.max(...[row, next].map((r) => setCountOf(r) ?? 0));
  const [paired, pairId] = inserted(draft, index + 1, { ...PLAIN, rounds: sets > 1 ? sets : SETS_DEFAULT });
  const [whole, afterId] = inserted(paired, index + 2, PLAIN);
  const placeOf = (r) => (r.key === key || r.key === next.key ? pairId : after.has(r.key) ? afterId : r.circuitId);
  return withoutEmpty({ ...whole, rows: whole.rows.map((r) => ({ ...r, circuitId: placeOf(r) })) });
}

/** A superset or circuit back to separate exercises, joined to the plain ones beside it. */
export function ungroupCircuit(draft, index) {
  const { circuits } = patched(draft, index, { ...PLAIN });
  const isPlain = (c) => c.rounds < 2 && !c.name && !c.oneAtATime;
  const kept = [];
  const into = new Map();
  for (const circuit of circuits) {
    const before = kept[kept.length - 1];
    if (before && isPlain(before) && isPlain(circuit)) into.set(circuit.id, before.id);
    else kept.push(circuit);
  }
  return { ...draft, circuits: kept, rows: draft.rows.map((row) => (into.has(row.circuitId) ? { ...row, circuitId: into.get(row.circuitId) } : row)) };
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
