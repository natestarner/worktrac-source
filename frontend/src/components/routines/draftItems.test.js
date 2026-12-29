import { describe, expect, it } from 'vitest';
import { buildPlaySteps } from '../timed/playSteps';
import { groupsOf, restAfterCircuit, restText, roundRestOf } from '../../utils/timedSteps';
import { NEW_CIRCUIT, OWN, addCircuit, endOf, groupsWithEmpty, plainEnd, putBack, setEmptyCircuit, startCircuit } from './draftCircuits';
import { duplicateRow, moveRow, moveRowBetween, moveRowByOne, placeRow, removeRow, setRowSets, ungroupCircuit } from './draftItems';
import { appendExercises, draftFromRoutine, isDraftDirty, routineRequest, setDraftTimed } from './routineDraft';

const NAMES = { 1: 'Jacks', 2: 'Squat', 3: 'Row', 4: 'Plank', 5: 'Burpee', 6: 'Climber', 7: 'Curl', 21: 'Lunge' };
const step = (id, circuitId, more) => ({ id, exerciseId: id, stepMode: 'countdown', durationSeconds: 40, section: 'main', circuitId, ...more });

// Jacks; Squat and Row three times; Plank for 3 sets; Burpee and Climber twice; Curl.
const mixed = (patch) =>
  draftFromRoutine({
    id: 9,
    name: 'Mixed',
    routineType: 'timed',
    rounds: 1,
    circuits: [
      { id: 10, rounds: 1, restAfterSeconds: 30 },
      { id: 20, rounds: 3, roundRestSeconds: 60, restAfterSeconds: 90 },
      { id: 30, rounds: 3, roundRestSeconds: 15, restAfterSeconds: 45 },
      { id: 40, rounds: 2, restAfterUntilReady: true },
      { id: 50, rounds: 1 },
    ],
    exercises: [step(1, 10), step(2, 20, { restAfterSeconds: 20 }), step(3, 20), step(4, 30), step(5, 40, { restAfterSeconds: 10 }), step(6, 40), step(7, 50)],
    ...patch,
  });
const list = (patch) =>
  draftFromRoutine({ id: 9, name: 'List', routineType: 'timed', rounds: 1, circuits: [], exercises: [step(2, null, { restAfterSeconds: 20 }), step(3, null, { restAfterSeconds: 25 }), step(4)], ...patch });
const keyOf = (draft, exerciseId) => draft.rows.find((r) => r.exerciseId === exerciseId).key;
const indexOf = (draft, exerciseId) => draft.rows.findIndex((r) => r.exerciseId === exerciseId);

// As the page reads: "Squat 0:20, Row [3 rounds, 1:00] 1:30" is a circuit, "Plank ×3 (0:15) 0:45" an exercise on its own.
function read(draft) {
  const groups = groupsOf(draft, draft.rows, (row) => NAMES[row.exerciseId]);
  return groups.flatMap((g) => {
    const rest = (r) => (r ? ` ${restText(r)}` : '');
    const rows = g.steps.map(({ step: row }, i) => {
      const last = i === g.steps.length - 1;
      return `${NAMES[row.exerciseId]}${last ? '' : rest(row.restAfterSeconds > 0 ? { seconds: row.restAfterSeconds } : null)}`;
    });
    if (!g.circuit) return [`${g.section}: ${rows.join(', ')}`];
    const after = g.last ? '' : rest(restAfterCircuit(g.circuit));
    if (!g.loose) return [`[${rows.join(', ')}] ×${g.rounds}${rest(roundRestOf(g.circuit))}${after}`];
    const sets = g.rounds > 1 ? ` ×${g.rounds} (${rest(roundRestOf(g.circuit)).trim()})` : '';
    return rows.map((row, i) => (i === rows.length - 1 ? `${row}${sets}${after}` : row));
  });
}

const START = ['Jacks 0:30', '[Squat 0:20, Row] ×3 1:00 1:30', 'Plank ×3 (0:15) 0:45', '[Burpee 0:10, Climber] ×2 Until ready', 'Curl'];

// At the end nothing follows, so its rest is kept and not read.
const LAST = '[Burpee 0:10, Climber] ×2';

describe('exercises on their own among circuits', () => {
  it('are plain rows, and nothing has changed on opening', () => {
    expect(read(mixed())).toEqual(START);
    expect(isDraftDirty(mixed())).toBe(false);
  });

  it('go between two boxes, before them all and after them all, each with its own sets and rest', () => {
    const curlFirst = moveRowBetween(mixed(), keyOf(mixed(), 7), 1);
    expect(read(curlFirst)).toEqual(['Jacks 0:30', 'Curl', ...START.slice(1, 3), LAST]);
    const plank = moveRowBetween(mixed(), keyOf(mixed(), 4), 0);
    expect(read(plank)).toEqual(['Plank ×3 (0:15) 0:45', ...START.slice(0, 2), ...START.slice(3)]);
    const last = moveRowBetween(mixed(), keyOf(mixed(), 1), 5);
    expect(read(last)).toEqual([...START.slice(1), 'Jacks']);
    // Where it is already.
    expect(read(moveRowBetween(mixed(), keyOf(mixed(), 4), 2))).toEqual(START);
    expect(read(moveRowBetween(mixed(), keyOf(mixed(), 4), 3))).toEqual(START);
  });

  it('come out of a circuit with the rest they had, and the one left behind keeps its sets', () => {
    const out = moveRowBetween(mixed(), keyOf(mixed(), 2), 2);
    expect(read(out)).toEqual(['Jacks 0:30', 'Row ×3 (1:00) 1:30', 'Squat 0:20', ...START.slice(2)]);
    expect(read(placeRow(mixed(), keyOf(mixed(), 3), OWN))).toEqual(['Jacks 0:30', 'Squat ×3 (1:00) 1:30', 'Row', ...START.slice(2)]);
  });

  it('join the circuit of the exercise they are dropped on, for its rounds', () => {
    const draft = mixed();
    expect(read(moveRow(draft, indexOf(draft, 4), indexOf(draft, 5)))).toEqual([...START.slice(0, 2), '[Burpee 0:10, Plank 0:45, Climber] ×2 Until ready', 'Curl']);
    expect(read(moveRow(draft, indexOf(draft, 4), indexOf(draft, 3)))[1]).toBe('[Squat 0:20, Plank 0:45, Row] ×3 1:00 1:30');
  });

  it('stay on their own when dropped on one that is, even one done for several sets', () => {
    const draft = mixed();
    expect(read(moveRow(draft, indexOf(draft, 7), indexOf(draft, 4)))).toEqual([...START.slice(0, 2), 'Curl', START[2], LAST]);
  });

  // More options is the one place that makes a circuit (Nate, 2026-12-28).
  it('go from the sheet into a circuit there is, and make none', () => {
    expect(read(placeRow(mixed(), keyOf(mixed(), 7), 20))).toEqual(['Jacks 0:30', '[Squat 0:20, Row, Curl] ×3 1:00 1:30', START[2], LAST]);
    expect(read(placeRow(mixed(), keyOf(mixed(), 4), NEW_CIRCUIT))).toEqual(START);
    expect(placeRow(list(), keyOf(list(), 4), OWN).circuits).toBeNull();
  });
});

describe('the arrow keys', () => {
  it('stop on its own between a circuit and the next, all the way down and back', () => {
    let draft = mixed();
    const seen = [];
    for (let i = 0; i < 9; i++) {
      draft = moveRowByOne(draft, indexOf(draft, 1), 1, { sections: false });
      seen.push(read(draft).findIndex((line) => line.includes('Jacks')) + (read(draft).find((line) => line.includes('Jacks')).startsWith('[') ? ' in' : ' own'));
    }
    expect(seen).toEqual(['0 in', '0 in', '0 in', '1 own', '2 own', '2 in', '2 in', '2 in', '3 own']);
    for (let i = 0; i < 9; i++) draft = moveRowByOne(draft, indexOf(draft, 1), -1, { sections: false });
    expect(read(draft)).toEqual(START);
  });

  it('cross between the warm-up, the Workout and the cool-down', () => {
    const draft = mixed();
    const warm = moveRowByOne(draft, 0, -1, { sections: true });
    expect(read(warm)[0]).toBe('warmup: Jacks');
    expect(read(moveRowByOne(warm, 0, 1, { sections: true }))).toEqual(START);
    const cool = moveRowByOne(draft, 6, 1, { sections: true });
    expect(read(cool).pop()).toBe('cooldown: Curl');
    expect(read(moveRowByOne(cool, 6, -1, { sections: true }))).toEqual(START);
  });
});

describe('sets of an exercise on its own', () => {
  it('rest between them as after it, and one set is one of the list again', () => {
    const draft = setRowSets(list(), keyOf(list(), 3), 4);
    expect(read(draft)).toEqual(['Squat 0:20', 'Row ×4 (0:25) 0:25', 'Plank']);
    expect(routineRequest(draft, 'lb', () => null).circuits.map((c) => c.rounds)).toEqual([1, 4, 1]);
    const back = setRowSets(draft, keyOf(draft, 3), 1);
    expect(read(back)).toEqual(['Squat 0:20', 'Row 0:25', 'Plank']);
    expect(isDraftDirty(back)).toBe(false);
  });

  it('are copied with it', () => {
    const copy = duplicateRow(mixed(), keyOf(mixed(), 4));
    expect(read(copy).slice(2, 4)).toEqual(['Plank ×3 (0:15) 0:45', 'Plank ×3 (0:15) 0:45']);
    expect(copy.rows[4].stepId).toBeNull();
  });

  it('stay its own when exercises are added after it', () => {
    const [draft, id] = endOf(mixed(), 30);
    expect(read(appendExercises(draft, [21], () => null, 'main', id)).slice(1, 5)).toEqual([START[1], START[2], 'Lunge', START[3]]);
    const [end, last] = plainEnd(list({ rounds: 3, exercises: [step(4)] }));
    expect(read(appendExercises(end, [21], () => null, 'main', last))).toEqual(['Plank ×3 ()', 'Lunge']);
  });
});

describe('circuits and lists', () => {
  // Nate, 2026-12-28: "it places the circuit on the screen with the add exercise button ... or drag things into it", and
  // "No functionality is actually lost with taking this approach, right?"
  describe('an empty circuit', () => {
    const drop = (draft, exerciseId) => placeRow(draft, keyOf(draft, exerciseId), NEW_CIRCUIT);
    const names = (draft) => groupsWithEmpty(draft, (row) => NAMES[row.exerciseId]).map((g) => (g.empty ? `(${g.name})` : g.name));

    it('takes a whole list, exercise by exercise, with its rests, and rests between rounds as between them', () => {
      let draft = drop(startCircuit(list()), 2);
      expect(read(draft)).toEqual(['Row 0:25', 'Plank', '[Squat] ×3 0:20']);
      for (const exerciseId of [3, 4]) draft = placeRow(draft, keyOf(draft, exerciseId), draft.circuits[draft.circuits.length - 1].id);
      expect(read(draft)).toEqual(['[Squat 0:20, Row 0:25, Plank] ×3 0:20']);
      expect(draft.emptyCircuit).toBeFalsy();
      const { circuits, exercises } = routineRequest(draft, 'lb', () => null);
      expect(circuits).toHaveLength(1);
      expect(exercises.map((e) => [e.exerciseId, e.restAfterSeconds, e.durationSeconds])).toEqual(list().rows.map((r) => [r.exerciseId, r.restAfterSeconds ?? null, r.durationSeconds ?? null]));
    });

    it('is not saved, and changes nothing on its own', () => {
      const draft = startCircuit(mixed());
      expect(read(draft)).toEqual(START);
      expect(isDraftDirty(draft)).toBe(false);
      expect(routineRequest(draft, 'lb', () => null)).toEqual(routineRequest(mixed(), 'lb', () => null));
    });

    it('keeps the name and rounds given to it before its first exercise, and there is one at a time', () => {
      const draft = startCircuit(setEmptyCircuit(startCircuit(mixed()), { name: 'Core', rounds: 5 }));
      expect(names(draft).pop()).toBe('(Core)');
      expect(drop(draft, 7).circuits.pop()).toMatchObject({ name: 'Core', rounds: 5 });
    });

    it('comes last in the Workout, and is no superset or circuit yet', () => {
      const cooled = { ...list({ rounds: 3 }), rows: [...list({ rounds: 3 }).rows, { key: 99, exerciseId: 7, section: 'cooldown' }] };
      expect(names(startCircuit(cooled))).toEqual(['Circuit', '(Superset/circuit)', 'Cool-down']);
      expect(names(startCircuit(list()))).toEqual([null, '(Superset/circuit)']);
      expect(names(startCircuit(setDraftTimed(list(), false)))).toEqual([null, '(Superset/circuit)']);
    });

    it('takes exercises from a circuit, a warm-up and the arrow keys, with nothing lost', () => {
      const from = drop(startCircuit(mixed()), 2);
      expect(read(from)).toEqual(['Jacks 0:30', 'Row ×3 (1:00) 1:30', START[2], START[3], 'Curl', '[Squat] ×2 0:20']);
      const warm = { ...list(), rows: [{ key: 98, exerciseId: 1, section: 'warmup' }, ...list().rows] };
      expect(read(placeRow(startCircuit(warm), 98, NEW_CIRCUIT)).pop()).toMatch(/^\[Jacks\] ×3/);
      const down = moveRowByOne(startCircuit(list()), 2, 1);
      expect(read(down)).toEqual(['Squat 0:20', 'Row 0:25', '[Plank] ×3']);
      // Taken out again, the box goes and the exercise is on its own.
      expect(read(placeRow(down, keyOf(down, 4), OWN)).join()).not.toContain('[');
    });

    it('goes around as often as its first exercise was done for sets, unless its rounds were set', () => {
      const plank = drop(startCircuit(list({ circuits: [{ id: 1, rounds: 1 }, { id: 2, rounds: 5, roundRestSeconds: 45 }], exercises: [step(2, 1), step(4, 2)] })), 4);
      expect(plank.circuits.pop()).toMatchObject({ rounds: 5, roundRestSeconds: 45 });
      const gym = list({ routineType: 'standard', exercises: [step(2, null, { targetSetCount: 4, ownTarget: true }), step(3)] });
      expect(drop(startCircuit(gym), 2).circuits.pop()).toMatchObject({ rounds: 4 });
      expect(drop(setEmptyCircuit(startCircuit(gym), { rounds: 2 }), 2).circuits.pop()).toMatchObject({ rounds: 2 });
    });

    it('is the whole Workout when its only exercise goes in', () => {
      const one = list({ exercises: [step(4)] });
      expect(read(drop(startCircuit(one), 4))).toEqual(['[Plank] ×3']);
      expect(drop(startCircuit(one), 4).circuits).toHaveLength(1);
    });
  });

  it('ungroups a circuit into its exercises, each with its rest', () => {
    expect(read(ungroupCircuit(mixed(), 1))).toEqual(['Jacks 0:30', 'Squat 0:20', 'Row 1:30', ...START.slice(2)]);
    const plain = ungroupCircuit(list({ rounds: 3 }), 0);
    expect(plain).toMatchObject({ circuits: null, rounds: 1 });
  });

  it('keeps a circuit being made a box while it has one exercise', () => {
    const [draft, id] = addCircuit(list());
    const one = appendExercises(draft, [21], () => null, 'main', id);
    expect(read(one)[3]).toBe('[Lunge] ×3');
    expect(read(appendExercises(one, [7], () => null, 'main', id))[3]).toMatch(/^\[Lunge.*, Curl\] ×3$/);
  });

  it('gives back exactly what was there on Undo', () => {
    for (const exerciseId of [1, 2, 4, 7]) {
      const was = mixed();
      const row = was.rows.find((r) => r.exerciseId === exerciseId);
      const after = removeRow(was, row.key);
      expect(putBack(after, was, [row], after)).toBe(was);
      expect(read(after).join()).not.toContain(NAMES[exerciseId]);
    }
  });

  it('gives it back in its place, with its rests, and keeps what was changed since', () => {
    for (const exerciseId of [1, 2, 3, 4, 7]) {
      const was = mixed();
      const row = was.rows.find((r) => r.exerciseId === exerciseId);
      const after = removeRow(was, row.key);
      const { key } = after.rows[after.rows.length - 1];
      const since = { ...after, name: 'New name', rows: after.rows.map((r) => (r.key === key ? { ...r, durationSeconds: 75 } : r)) };
      const undone = putBack(since, was, [row], after);
      expect(read(undone)).toEqual(read(was));
      expect(undone.name).toBe('New name');
      expect(undone.rows.find((r) => r.key === key).durationSeconds).toBe(75);
    }
  });

  it('rests after a circuit once something follows it, as between its rounds', () => {
    const circuit = list({ rounds: 3, roundRestSeconds: 45 });
    const rested = ['[Squat 0:20, Row] ×3 0:45 0:45', 'Plank'];
    expect(read(placeRow(circuit, keyOf(circuit, 4), OWN))).toEqual(rested);
    expect(read(moveRowByOne(circuit, 2, 1))).toEqual(rested);
  });

  it('leaves the other one of a self-paced superset on its own, with as many sets', () => {
    const selfPaced = draftFromRoutine({ id: 9, name: 'Upper', routineType: 'standard', circuits: [], exercises: [2, 3, 4].map((id) => ({ id, exerciseId: id })) });
    const one = placeRow(startCircuit(selfPaced), keyOf(selfPaced, 2), NEW_CIRCUIT);
    const paired = placeRow(one, keyOf(one, 3), one.rows.find((r) => r.exerciseId === 2).circuitId);
    expect(read(paired)).toEqual(['Plank', '[Squat, Row] ×3']);
    const left = removeRow(paired, keyOf(paired, 2));
    expect(read(left)).toEqual(['Plank', 'Row']);
    expect(left.rows[1].targetSetCount).toBe(3);
  });
});

// A circuit could do every set of one exercise before the next, "One at a time" (gone, Nate, 2026-12-28).
describe('a circuit saved as one at a time', () => {
  const sets = [90, 100, 110].map((targetWeight) => ({ targetWeight, targetReps: 5, targetUnit: 'lb' }));
  const saved = (patch) => ({
    id: 9,
    name: 'Strength',
    routineType: 'timed',
    rounds: 1,
    circuits: [
      { id: 10, rounds: 2, roundRestSeconds: 30, restAfterSeconds: 60 },
      { id: 20, name: 'Heavy', rounds: 3, oneAtATime: true, roundRestSeconds: 90, restAfterUntilReady: true },
      { id: 30, rounds: 4, oneAtATime: true, roundRestUntilReady: true },
    ],
    exercises: [
      step(1, null, { section: 'warmup' }),
      step(2, 10, { restAfterSeconds: 10 }),
      step(3, 10),
      step(4, 20, { restAfterSeconds: 45, targetSets: sets, alternatives: [{ exerciseId: 21, note: 'No bar' }] }),
      step(5, 20, { stepMode: 'until_done', durationSeconds: null, note: 'Slow', restAfterSeconds: 25 }),
      step(6, 30, { restAfterSeconds: 20 }),
      step(7, 30),
    ],
    ...patch,
  });

  it('opens as exercises on their own, each for its sets, with nothing to save yet', () => {
    const draft = draftFromRoutine(saved());
    expect(read(draft)).toEqual([
      'warmup: Jacks',
      '[Squat 0:10, Row] ×2 0:30 1:00',
      'Plank ×3 (1:30) 0:45',
      'Burpee ×3 (1:30) Until ready',
      'Climber ×4 (Until ready) 0:20',
      'Curl ×4 (Until ready)',
    ]);
    expect(isDraftDirty(draft)).toBe(false);
  });

  it('plays the same once saved: every set, rest, target, alternative and note, in the same order', () => {
    const was = saved();
    const draft = draftFromRoutine(was);
    const { circuits, exercises } = routineRequest(draft);
    const now = { ...was, circuits: circuits.map((c, i) => ({ ...c, id: i + 1 })), exercises: exercises.map((e) => ({ ...e, circuitId: e.circuit == null ? null : e.circuit + 1 })) };
    const played = (routine) =>
      buildPlaySteps(routine, [1], () => [routine], () => ({ trackingType: 'reps' })).map(({ circuit: _circuit, rest, ...turn }) => ({
        ...turn,
        restAfterSeconds: undefined,
        rest: rest && { seconds: rest.seconds, untilReady: rest.untilReady },
      }));
    expect(played(now)).toEqual(played(was));
    expect(played(now)).toHaveLength(1 + 4 + 6 + 8);
    expect(circuits.some((c) => c.oneAtATime)).toBe(false);
  });

  it('is a goal of that many sets for each in a self-paced routine', () => {
    const draft = draftFromRoutine(saved({ routineType: 'standard', circuits: [{ id: 20, rounds: 3, oneAtATime: true }], exercises: [step(4, 20), step(5, 20)] }));
    expect(read(draft)).toEqual(['Plank', 'Burpee']);
    expect(draft.rows.map((row) => row.targetSetCount)).toEqual([3, 3]);
  });
});

describe('an exercise’s sets when Timed is switched', () => {
  const sets = (draft) => draft.rows.map((r) => r.targetSetCount);

  it('are the number of sets to aim for in a self-paced routine, on a plain row', () => {
    const off = setDraftTimed(mixed(), false);
    expect(read(off)).toEqual(['Jacks 0:30', '[Squat 0:20, Row] ×3 1:00 1:30', 'Plank 0:45', '[Burpee 0:10, Climber] ×2 Until ready', 'Curl']);
    expect(sets(off)[3]).toBe(3);
    const only = setDraftTimed(list({ rounds: 4, exercises: [step(4)] }), false);
    expect(only).toMatchObject({ circuits: null, rounds: 1, rows: [{ targetSetCount: 4 }] });
  });

  it('are its own sets in a timed one', () => {
    const selfPaced = list({ routineType: 'standard', exercises: [step(2, null, { targetSetCount: 3, restAfterSeconds: null }), step(3, null, { restAfterSeconds: null }), step(4, null, { targetSetCount: 5 })] });
    expect(read(setDraftTimed(selfPaced, true))).toEqual(['Squat ×3 ()', 'Row', 'Plank ×5 ()']);
  });

  it('are exactly as they were, rests too, switched there and back', () => {
    for (const draft of [mixed(), list({ rounds: 3, roundRestSeconds: 45, exercises: [step(4)] }), list({ routineType: 'standard', exercises: [step(2, null, { targetSetCount: 3 }), step(3)] })]) {
      const back = setDraftTimed(setDraftTimed(draft, !draft.timed), draft.timed);
      expect(read(back)).toEqual(read(draft));
      expect(isDraftDirty(back)).toBe(false);
    }
  });
});

// Whatever is done, in any order: no exercise lost or doubled, every circuit in use, and the rows in play order.
it('never loses an exercise or leaves an empty circuit behind', () => {
  let seed = 7;
  const next = (n) => (seed = (seed * 1103515245 + 12345) % 2147483648) % n;
  for (let run = 0; run < 60; run++) {
    let draft = run % 3 === 0 ? list({ rounds: 1 + (run % 4) }) : mixed();
    const ids = draft.rows.map((r) => r.exerciseId).sort();
    for (let i = 0; i < 25; i++) {
      const { key } = draft.rows[next(draft.rows.length)];
      const index = draft.rows.findIndex((r) => r.key === key);
      const circuits = groupsOf(draft, draft.rows, () => '').filter((g) => g.circuit);
      const boxes = circuits.filter((g) => !g.loose);
      draft = [
        () => moveRow(draft, index, next(draft.rows.length)),
        () => moveRowBetween(draft, key, next(circuits.length + 1)),
        () => moveRowByOne(draft, index, next(2) ? 1 : -1, { sections: true }),
        () => placeRow(next(2) ? startCircuit(draft) : draft, key, [OWN, NEW_CIRCUIT, ...boxes.map((g) => g.circuit.id)][next(boxes.length + 2)]),
        () => setRowSets(draft, key, 1 + next(4)),
        () => (boxes.length > 0 ? ungroupCircuit(draft, boxes[next(boxes.length)].index) : draft),
      ][next(6)]();
      expect(draft.rows.map((r) => r.exerciseId).sort()).toEqual(ids);
      const groups = groupsOf(draft);
      const inOrder = groupsOf(draft, draft.rows).flatMap((g) => g.steps.map(({ step: row }) => row.key));
      expect(inOrder).toEqual(draft.rows.map((r) => r.key));
      if (draft.circuits && draft.rows.some((r) => r.section === 'main')) {
        expect(groups.length).toBeGreaterThanOrEqual(0);
        expect(draft.circuits.every((c) => draft.rows.some((r) => r.section === 'main' && r.circuitId === c.id))).toBe(true);
      }
    }
  }
});
