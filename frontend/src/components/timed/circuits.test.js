import { describe, expect, it } from 'vitest';
import { circuitRoutine } from '../../test/circuitRoutine';
import { parseSnapshot, snapshotOf } from '../../utils/groupRun';
import { roundsLabel } from '../../utils/timedSteps';
import { reviewLines, reviewRows } from '../../utils/timedReview';
import { catchUp, createRun, done, partsOf, segmentsOf, skip, viewOf } from '../../utils/timedPlay';
import { buildPlaySteps } from './playSteps';
import { metaText, nextLine, nowTitle, placeShort, placeText, saysThreeThings } from './playText';
import { planGroups } from './planGroups';

// A Workout of several circuits (V206), from the routine to everything the player says and sends about it.

const stepsOf = (routine, personIds = [7]) => buildPlaySteps(routine, personIds, () => []);
const runOf = (routine = circuitRoutine()) =>
  createRun({
    key: 'k',
    routineId: routine.id,
    routineName: routine.name,
    startedAt: new Date(0).toISOString(),
    steps: stepsOf(routine),
    people: [{ personId: 7, key: 'k' }],
    rounds: routine.rounds,
    now: 0,
  });

// The run with everything before its `n`th step of that name skipped, and the view there.
function at(name, n = 1, routine = undefined) {
  let run = runOf(routine);
  for (let i = 0; i < 60; i += 1) {
    const view = viewOf(run, 0);
    if (view.kind === 'step' && view.step.exerciseName === name && (view.step.round ?? 1) === n) return { run, view };
    run = skip(run, 0);
  }
  throw new Error(`never at ${name} ${n}`);
}

describe('playing several circuits', () => {
  it('plays each circuit its own rounds, or every set of an exercise before the next', () => {
    expect(stepsOf(circuitRoutine()).map((s) => `${s.exerciseName} ${s.round ?? '-'}`)).toEqual([
      'Jacks -',
      'Squat 1', 'Row 1', 'Squat 2', 'Row 2',
      'Plank 1', 'Plank 2', 'Crunch 1', 'Crunch 2',
      'Run 1',
      'Stretch -',
    ]);
  });

  it('rests after an exercise, between rounds and before the next circuit, each its own', () => {
    const rests = segmentsOf(stepsOf(circuitRoutine())).filter((s) => s.kind === 'rest');
    const steps = stepsOf(circuitRoutine());
    expect(rests.map((s) => [`${steps[s.step].exerciseName} ${steps[s.step].round}`, s.seconds, s.before ?? 'step'])).toEqual([
      ['Squat 1', 20, 'step'],
      ['Row 1', 60, 'round'],
      ['Squat 2', 20, 'step'],
      ['Row 2', 120, 'circuit'],
      ['Plank 1', null, 'round'],
      ['Plank 2', 30, 'step'],
      ['Crunch 1', null, 'round'],
    ]);
  });

  it('gives a plain routine the run it always had', () => {
    const plain = circuitRoutine({ rounds: 2, circuits: [] });
    const [, first] = stepsOf(plain);
    expect(first).not.toHaveProperty('circuit');
    expect(first).not.toHaveProperty('rest');
    expect(snapshotOf(runOf(plain)).v).toBe(1);
  });

  // The step is then a line of its own on a phone, and the page dropped by it at each change.
  it('keeps room for circuit, round and step from start to end when any step says all three', () => {
    const viewsOf = (routine) => {
      let run = runOf(routine);
      const views = [];
      for (let i = 0; i < 60 && viewOf(run, 0).status === 'playing'; i += 1) {
        views.push(viewOf(run, 0));
        run = skip(run, 0);
      }
      return views;
    };
    const threes = (views) => views.filter((view) => metaText(view).split(' · ').length === 3).length;
    const several = viewsOf();
    expect(threes(several)).toBeGreaterThan(0);
    expect(threes(several)).toBeLessThan(several.length);
    expect(several.every(saysThreeThings)).toBe(true);
    const plain = viewsOf(circuitRoutine({ rounds: 2, circuits: [] }));
    expect(threes(plain)).toBe(0);
    expect(plain.some(saysThreeThings)).toBe(false);
  });

  it('gives each round the target the person planned for it', () => {
    const routine = circuitRoutine();
    const mine = { ...routine, exercises: routine.exercises.map((s) => (s.id === 2 ? { ...s, targetReps: 12, targetSets: [{ targetReps: 12 }, { targetReps: 8 }], ownTarget: true } : s)) };
    const squats = buildPlaySteps(routine, [7], () => [mine]).filter((s) => s.exerciseName === 'Squat');
    expect(squats.map((s) => s.targets[7].reps)).toEqual([12, 8]);
  });

  it('shows one part for each circuit in the progress bar', () => {
    expect(partsOf(runOf()).map((p) => p.key)).toEqual(['warmup', 'circuit-0', 'circuit-1', 'circuit-2', 'cooldown']);
  });
});

describe('exercises on their own', () => {
  // A superset, then a plank for three sets, then two done once.
  const routine = circuitRoutine({
    circuits: [
      { id: 101, rounds: 2 },
      { id: 102, rounds: 3, roundRestSeconds: 30, restAfterSeconds: 60 },
      { id: 103, rounds: 1 },
    ],
    exercises: circuitRoutine().exercises.slice(1, 6).map((s, i) => ({ ...s, circuitId: [101, 101, 102, 103, 103][i] })),
  });
  it('are one list in the player, each with its sets and the rest after it', () => {
    const { run, view } = at('Plank', 2, routine);
    const [circuit, own] = planGroups(run, view);
    expect(circuit.loose).toBeFalsy();
    expect(own).toMatchObject({ loose: true, rounds: 1, roundRest: null, status: undefined });
    expect(own.rows.map((r) => [r.step.exerciseName, r.step.round, r.own, r.rest])).toEqual([
      ['Plank', 2, ['3 sets', 'rest 0:30 between'], 'Rest 1:00'],
      ['Crunch', 1, [], null],
      ['Run', 1, [], null],
    ]);
  });

  it('are never called anything: no name to miss before them', () => {
    expect(nowTitle(viewOf(catchUp(at('Plank', 3, routine).run, 40500), 40500))).toBe('Rest');
    expect(placeText(at('Crunch', 1, routine).view)).toBe('');
  });
});

// The card and the player's finish both read it. A walk between two circuits is an exercise, and so is a pair done once.
describe('counting circuits', () => {
  const several = (circuits, ids) =>
    circuitRoutine({ circuits, exercises: ids.map((circuitId, i) => ({ id: i, exerciseId: i, exerciseName: `Move ${i}`, stepMode: 'countdown', durationSeconds: 30, section: 'main', circuitId })) });

  it('counts what repeats with several exercises, or has a name of its own', () => {
    expect(roundsLabel(circuitRoutine())).toBe('1 superset · 1 circuit');
    expect(roundsLabel(several([{ id: 1, rounds: 3 }, { id: 2, rounds: 1 }, { id: 3, rounds: 3 }], [1, 1, 2, 3, 3]))).toBe('2 supersets');
    expect(roundsLabel(several([{ id: 1, rounds: 3 }, { id: 2, rounds: 1 }], [1, 1, 2, 2]))).toBe('1 superset');
    expect(roundsLabel(several([{ id: 1, rounds: 3 }, { id: 2, rounds: 1, name: 'Finisher' }], [1, 1, 2, 2]))).toBe('2 supersets');
    expect(roundsLabel(several([{ id: 1, rounds: 3 }, { id: 2, rounds: 4 }], [1, 2]))).toBeNull();
  });
});

describe('saying where a run of circuits is', () => {
  it('says the circuit, and its round or set', () => {
    expect(placeText(at('Row', 2).view)).toBe('Superset · Round 2 of 2');
    expect(placeText(at('Plank', 2).view)).toBe('Circuit · Set 2 of 2');
    // One exercise on its own is no circuit to anybody: its name is already the title.
    expect(placeText(at('Run').view)).toBe('');
    expect(placeText(at('Stretch').view)).toBe('Cool-down');
  });

  it('is short on the Lock Screen and in the bottom bar', () => {
    expect(placeShort(at('Row', 2).view)).toBe('Round 2 of 2');
  });

  it('counts the step within the round, and not at all within sets of one exercise', () => {
    expect(metaText(at('Row', 2).view)).toBe('Superset · Round 2 of 2 · Step 2 of 2');
    expect(metaText(at('Plank', 1).view)).toBe('Circuit · Set 1 of 2');
  });

  it('says what comes next: a new circuit by name, a new round by its number', () => {
    expect(nextLine(at('Jacks').view)).toBe('Superset: Squat');
    expect(nextLine(at('Squat').view)).toBe('Row');
    expect(nextLine(at('Row', 1).view)).toBe('Round 2: Squat');
    expect(nextLine(at('Row', 2).view)).toBe('Circuit: Plank');
    expect(nextLine(at('Plank', 1).view)).toBe('Plank');
    expect(nextLine(at('Crunch', 2).view)).toBe('Run');
    expect(nextLine(at('Run').view)).toBe('Cool-down: Stretch');
  });

  it('says what a rest is before', () => {
    const restAfter = (name, n) => nowTitle(viewOf(catchUp(at(name, n).run, 40500), 40500));
    expect(restAfter('Squat', 1)).toBe('Rest');
    expect(restAfter('Row', 1)).toBe('Rest before round 2');
    expect(restAfter('Row', 2)).toBe('Rest before Circuit');
    expect(restAfter('Plank', 1)).toBe('Rest before set 2');
  });
});

describe("the player's list of circuits", () => {
  const listAt = (name, n) => {
    const { run, view } = at(name, n);
    return planGroups(run, view).map((g) => `${g.circuit?.name ?? g.section}: ${g.rows.map(({ step }) => step.exerciseName).join(', ')} | ${g.status ?? ''}`);
  };

  it('has each exercise once, and says how far each circuit is', () => {
    expect(listAt('Row', 2)).toEqual([
      'warmup: Jacks | ',
      'Superset: Squat, Row | Round 2 of 2',
      'Circuit: Plank, Crunch | 2 sets',
      'Run: Run | ',
      'cooldown: Stretch | ',
    ]);
    expect(listAt('Crunch', 1).slice(1, 3)).toEqual(['Superset: Squat, Row | Done', 'Circuit: Plank, Crunch | Set 1 of 2']);
  });
});

describe('sharing a run of circuits', () => {
  it('has a version of its own, and is read back whole', () => {
    const snapshot = snapshotOf(runOf());
    expect(snapshot.v).toBe(2);
    expect(parseSnapshot(JSON.stringify(snapshot)).steps[1].circuit).toMatchObject({ index: 0, name: 'Superset', rounds: 2 });
  });
});

describe('reviewing a run of circuits', () => {
  it('has one line for each exercise, with its circuit', () => {
    let run = runOf();
    for (let i = 0; i < 40 && viewOf(run, 0).kind !== 'over' && !run.finished; i += 1) run = done(run, 0) ?? run;
    const lines = reviewLines(reviewRows(run, 7));
    expect(lines.map((l) => [l.exerciseName, l.circuit?.name ?? null, l.rounds.length])).toEqual([
      ['Jacks', null, 1],
      ['Squat', 'Superset', 2],
      ['Row', 'Superset', 2],
      ['Plank', 'Circuit', 2],
      ['Crunch', 'Circuit', 2],
      ['Run', 'Run', 1],
      ['Stretch', null, 1],
    ]);
  });
});
