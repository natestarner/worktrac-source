import { describe, expect, it } from 'vitest';
import { groupsOf, joinLoose, restAfterCircuit, roundRestOf } from '../../utils/timedSteps';
import { draftFromRoutine, routineRequest, setDraftTimed } from './routineDraft';
import { moveRow } from './draftItems';

// Nate, 2026-12-28: "switching between timed and untimed changes the order of things". Switching Timed changes no
// more than whether there is a clock: the order, the groups, the sets, the targets, the rests, the warm-up and the
// cool-down are the same after it, and back as they were with it on again, before a save and after one.

let seed = 1;
// The high bits: this generator's low ones only take turns.
function next(n) {
  seed = (seed * 1103515245 + 12345) % 2147483648;
  return Math.floor(seed / 65536) % n;
}
const oneOf = (...list) => list[next(list.length)];
const rest = () => oneOf({ seconds: null, ready: false }, { seconds: 30, ready: false }, { seconds: 90, ready: false }, { seconds: null, ready: true });

let steps = 0;
function step(section, circuitId, { sets = 1, last = false } = {}) {
  steps += 1;
  const list = sets > 1 && next(2) === 0 ? Array.from({ length: sets }, (_, i) => ({ targetWeight: 95 + 10 * i, targetReps: 12 - i, targetUnit: 'lb' })) : [];
  return {
    id: steps, exerciseId: steps, exerciseName: `E${steps}`, section, circuitId,
    ...oneOf({ stepMode: 'until_done', durationSeconds: null }, { stepMode: 'countdown', durationSeconds: 40 }),
    restAfterSeconds: last ? null : oneOf(null, 15, 60),
    note: oneOf(null, 'Slow'),
    ...(list[0] ?? oneOf({}, { targetWeight: 135, targetReps: 8, targetUnit: 'lb' })),
    targetSets: list,
    targetSetCount: null,
  };
}

/** Any timed routine: exercises on their own, once or for several sets, among circuits, with or without a warm-up and a cool-down. */
function anyRoutine() {
  steps = 0;
  const warmup = Array.from({ length: next(3) }, () => step('warmup', null));
  const circuits = [];
  const main = [];
  const count = 1 + next(5);
  for (let i = 0; i < count; i++) {
    const [between, after] = [rest(), rest()];
    const id = 100 + i;
    const size = oneOf(1, 1, 2, 3);
    const rounds = size > 1 ? 2 + next(3) : 1 + next(4);
    circuits.push({
      id, name: oneOf(null, null, size > 1 ? 'Finisher' : null), rounds, oneAtATime: false,
      roundRestSeconds: rounds > 1 ? between.seconds : null, roundRestUntilReady: rounds > 1 && between.ready,
      restAfterSeconds: after.seconds, restAfterUntilReady: after.ready,
    });
    for (let n = 0; n < size; n++) main.push(step('main', id, { sets: rounds, last: n === size - 1 }));
  }
  const cooldown = Array.from({ length: next(3) }, () => step('cooldown', null));
  return saved({ name: 'Any', routineType: 'timed', circuits, exercises: [...warmup, ...main, ...cooldown].map(({ circuitId, ...e }) => ({ ...e, circuit: circuits.findIndex((c) => c.id === circuitId) })) });
}

// The routine as the server gives it back: one plain circuit is the routine's own rounds (RoutineCircuits.java).
function saved(request) {
  const { circuits, exercises } = request;
  const used = circuits.filter((_, i) => exercises.some((e) => e.section === 'main' && e.circuit === i));
  const most = request.routineType === 'timed' ? 10 : 1;
  const plain = used.length === 0 || (used.length === 1 && !used[0].name && !used[0].oneAtATime && used[0].rounds <= most);
  const only = circuits.length === 0 ? request : used.length === 1 ? used[0] : null;
  const listed = used.map((c, i) => ({ ...c, id: 200 + i, roundRestSeconds: c.roundRestSeconds || null, restAfterSeconds: c.restAfterSeconds || null }));
  return {
    ...request, id: 9,
    rounds: only?.rounds ?? 1, roundRestSeconds: only?.roundRestSeconds || null, roundRestUntilReady: only?.roundRestUntilReady ?? false,
    circuits: plain ? [] : listed,
    exercises: exercises.map(({ circuit, ...e }, i) => ({ ...e, id: i + 1, targetSetCount: e.targetSetCount || null, circuitId: plain || e.section !== 'main' ? null : listed[used.indexOf(circuits[circuit])].id })),
  };
}
const reopened = (draft) => draftFromRoutine(saved(routineRequest(draft, 'lb')));

const exercises = (draft) => draft.rows.map((r) => r.exerciseId);
const restIn = (r) => r && (r.untilReady ? 'ready' : r.seconds);

/** What the builder shows: its lists, and everything on an exercise. */
function shown(draft) {
  const lists = groupsOf(draft, draft.rows, (r) => r.exerciseId).map((g) => ({
    loose: g.loose,
    box: g.loose ? null : [g.section, g.circuit?.name || null, g.rounds, draft.timed && g.circuit ? restIn(roundRestOf(g.circuit)) : null],
    rows: g.steps.map(({ step: r }, i) => {
      const last = i === g.steps.length - 1;
      const after = last && g.circuit ? restIn(restAfterCircuit(g.circuit)) : r.restAfterSeconds;
      const sets = !g.loose ? null : draft.timed ? g.rounds : (r.targetSetCount ?? 1);
      const clock = draft.timed ? [r.stepMode, r.durationSeconds, g.last && last ? null : (after ?? null), g.loose && sets > 1 ? restIn(roundRestOf(g.circuit)) : null] : [];
      return [r.exerciseId, r.section, sets, r.note, r.targetWeight ?? null, r.targetReps ?? null, (r.targetSets ?? []).map((t) => t.targetWeight), ...clock];
    }),
  }));
  return joinLoose(lists, (list, { rows }) => ({ ...list, rows: [...list.rows, ...rows] })).map(({ box, rows }) => [box, rows]);
}

describe('switching Timed', () => {
  it('there and back, any number of times, saved or not, changes nothing', () => {
    for (let run = 0; run < 400; run++) {
      const start = draftFromRoutine(anyRoutine());
      const order = exercises(start);
      const looks = { true: shown(start), false: shown(setDraftTimed(start, false)) };
      let draft = start;
      for (let i = 0; i < 8; i++) {
        draft = next(3) === 0 ? reopened(draft) : setDraftTimed(draft, !draft.timed);
        expect(exercises(draft)).toEqual(order);
        expect(shown(draft)).toEqual(looks[draft.timed]);
      }
    }
  });

  it('keeps the rests between sets of what is moved while it is off', () => {
    const at = (id) => ({ id, name: null, rounds: 3, oneAtATime: false, roundRestSeconds: id, roundRestUntilReady: false, restAfterSeconds: null, restAfterUntilReady: false });
    const timed = draftFromRoutine({ id: 9, name: 'Any', routineType: 'timed', circuits: [at(10), at(20), at(30)], exercises: [10, 20, 30].map((circuitId) => ({ ...step('main', circuitId), restAfterSeconds: null })) });
    const order = exercises(timed);
    const back = setDraftTimed(moveRow(setDraftTimed(timed, false), 0, 2), true);
    expect(exercises(back)).toEqual([order[1], order[2], order[0]]);
    expect(back.circuits.map((c) => [c.rounds, c.roundRestSeconds])).toEqual([[3, 20], [3, 30], [3, 10]]);
  });

  it('opens a self-paced exercise saved in a box of its own as a plain row for as many sets', () => {
    const boxed = draftFromRoutine({
      id: 9, name: 'Any', routineType: 'standard',
      circuits: [{ id: 1, rounds: 3 }, { id: 2, rounds: 1 }],
      exercises: [{ id: 1, exerciseId: 1, circuitId: 1 }, { id: 2, exerciseId: 2, circuitId: 2 }],
    });
    expect(groupsOf(boxed, boxed.rows).every((g) => g.loose)).toBe(true);
    expect(boxed.rows.map((r) => r.targetSetCount ?? null)).toEqual([3, null]);
  });
});
