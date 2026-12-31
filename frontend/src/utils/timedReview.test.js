import { describe, expect, it } from 'vitest';
import {
  askText,
  editLine,
  editRow,
  editRows,
  lineNeeds,
  lineTakesReps,
  lineText,
  markStepSaved,
  needsReps,
  needsWeight,
  exercisesIn,
  reviewLines,
  reviewRows,
  reviewWrites,
  rowSet,
  savedSummary,
  setEveryWeight,
  setsToSave,
  setsToSaveText,
  splitWeight,
  splitsWeight,
  swapRounds,
} from './timedReview';
import { catchUp, createRun, done, REVIEW } from './timedPlay';

const T0 = Date.parse('2026-12-07T18:00:00.000Z');

const EXERCISES = {
  1: { id: 1, name: 'Plank', trackingType: 'duration', loadType: 'bodyweight' },
  2: { id: 2, name: 'Goblet Squat', trackingType: 'strength', loadType: 'external' },
  3: { id: 3, name: 'Push-up', trackingType: 'strength', loadType: 'bodyweight' },
  4: { id: 4, name: 'Curl', trackingType: 'strength', loadType: 'external' },
};
const exerciseOf = (id) => EXERCISES[id] ?? null;

function steps() {
  return [
    { stepId: 11, exerciseId: 1, exerciseName: 'Plank', stepMode: 'countdown', durationSeconds: 30, targets: {} },
    {
      stepId: 12, exerciseId: 2, exerciseName: 'Goblet Squat', stepMode: 'until_done', durationSeconds: null,
      targets: { 7: { weight: 50, unit: 'lb', reps: 12 } },
    },
    { stepId: 13, exerciseId: 3, exerciseName: 'Push-up', stepMode: 'until_done', durationSeconds: null, targets: {} },
    { stepId: 14, exerciseId: 4, exerciseName: 'Curl', stepMode: 'until_done', durationSeconds: null, targets: {} },
  ];
}

// A run that has reached its review, with results set by hand (timedPlay's own tests cover how a run
// produces them).
function reviewed(results, people = [{ personId: 7, runKey: 'rk7', groupKey: null, startedAt: '2026-12-07T18:00:00.000Z' }]) {
  const run = createRun({ key: 'run', routineId: 5, routineName: 'Core', steps: steps(), people, now: T0 });
  return { ...run, status: REVIEW, endedAt: T0 + 600_000, results };
}

const did = (seconds, endedAt, extra = {}) => ({ seconds, skipped: false, endedAt, clockTimed: false, ...extra });

describe('reviewRows', () => {
  it('has the tip of the exercise that was done', () => {
    const run = reviewed({ 2: { 7: did(30, T0 + 40_000) } });
    const alternatives = [{ exerciseId: 4, exerciseName: 'Curl', note: 'If you have dumbbells' }];
    Object.assign(run.steps[2], { note: 'Hands on the floor', alternatives });
    expect(reviewRows(run, 7, { exerciseOf })[2].note).toBe('Hands on the floor');
    run.steps[2].chosen = { 7: alternatives[0] };
    expect(reviewRows(run, 7, { exerciseOf })[2].note).toBe('If you have dumbbells');
  });

  it('takes the time from what happened and weight/reps from the person', () => {
    const run = reviewed({
      0: { 7: did(30, T0 + 40_000, { clockTimed: true }) },
      1: { 7: did(52, T0 + 100_000) },
      2: { 7: did(20, T0 + 130_000) },
      3: { 7: did(25, T0 + 160_000) },
    });
    const history = [{ entries: [{ exerciseId: 4, sets: [{ weight: 25, reps: 10, unit: 'lb' }, { weight: 30, reps: 8, unit: 'lb' }] }] }];
    const [plank, squat, pushup, curl] = reviewRows(run, 7, { exerciseOf, history, defaultUnit: 'lb' });

    expect(plank).toMatchObject({ timed: true, seconds: 30, clockTimed: true, weight: 0, reps: 0, ticked: true });
    expect(squat).toMatchObject({ timed: false, seconds: 52, weight: 50, reps: 12, ticked: true });
    // No target: a bodyweight exercise's weight is 0, its reps unknown.
    expect(pushup).toMatchObject({ weight: 0, reps: null });
    // No target: nothing is filled in from History (Nate, Dec 11), so both are unknown.
    expect(curl).toMatchObject({ weight: null, reps: null });
  });

  it('a skipped step, or one never reached, starts unticked', () => {
    const run = reviewed({ 0: { 7: { seconds: 2, skipped: true, endedAt: T0 + 12_000 } } });
    const rows = reviewRows(run, 7, { exerciseOf });
    expect(rows.map((r) => r.ticked)).toEqual([false, false, false, false]);
    expect(rows.every((r) => r.skipped)).toBe(true);
  });

  it('an external-load exercise with no target and no history has its weight not recorded', () => {
    const run = editRow(reviewed({ 3: { 7: did(25, T0 + 160_000) } }), 7, 3, { reps: 10 });
    const curl = reviewRows(run, 7, { exerciseOf })[3];
    expect(curl.weight).toBeNull();
    expect(rowSet(curl)).toMatchObject({ weight: 0, weightNotRecorded: true, reps: 10, elapsedSeconds: 25 });
  });

  it('a set already logged during the run shows as saved and saves nothing more', () => {
    const run = reviewed({ 1: { 7: did(52, T0 + 100_000, { set: { tempId: 'optimistic-x' } }) } });
    const squat = reviewRows(run, 7, { exerciseOf })[1];
    expect(squat.saved).toBe(true);
    expect(rowSet(squat)).toBeNull();
  });

  it("the person's edits win, and survive on the run", () => {
    let run = reviewed({ 1: { 7: did(52, T0 + 100_000) } });
    run = editRow(run, 7, 1, { weight: 55 });
    run = editRow(run, 7, 1, { reps: 10 });
    run = editRow(run, 7, 0, { ticked: true });
    const rows = reviewRows(run, 7, { exerciseOf });
    expect(rows[1]).toMatchObject({ weight: 55, reps: 10, ticked: true });
    expect(rows[0].ticked).toBe(true);
    expect(JSON.parse(JSON.stringify(run)).review[7][1]).toEqual({ weight: 55, reps: 10 });
  });
});

describe('an edited time', () => {
  it("wins over the Countdown's, and 0:00 (null) falls back to the step's set time", () => {
    const run = reviewed({ 0: { 7: did(30, T0, { clockTimed: true }) } });
    const lowered = reviewRows(editRow(run, 7, 0, { seconds: 22 }), 7, { exerciseOf })[0];
    expect(rowSet(lowered).durationSeconds).toBe(22);
    const cleared = reviewRows(editRow(run, 7, 0, { seconds: null }), 7, { exerciseOf })[0];
    expect(rowSet(cleared).durationSeconds).toBe(30);
  });
});

describe('rowSet', () => {
  it('a Countdown hold keeps its time and is clock-timed; a rep step keeps its time taken', () => {
    const run = reviewed({ 0: { 7: did(30, T0, { clockTimed: true }) }, 1: { 7: did(52, T0) } });
    const [plank, squat] = reviewRows(run, 7, { exerciseOf });
    expect(rowSet(plank)).toEqual({
      exerciseId: 1, exerciseName: 'Plank', unit: 'lb', weight: 0, reps: 0, durationSeconds: 30, clockTimed: true,
    });
    expect(rowSet(squat)).toEqual({
      exerciseId: 2, exerciseName: 'Goblet Squat', unit: 'lb', weight: 50, reps: 12, durationSeconds: null, elapsedSeconds: 52,
    });
  });

  it('a skipped hold ticked by hand takes its step time, never under a second', () => {
    const run = editRow(reviewed({}), 7, 0, { ticked: true });
    expect(rowSet(reviewRows(run, 7, { exerciseOf })[0])).toMatchObject({ durationSeconds: 30 });
    expect(rowSet({ ...reviewRows(run, 7, { exerciseOf })[0], fallbackSeconds: null, seconds: 0.2 })).toMatchObject({ durationSeconds: 1 });
  });
});

describe('reviewWrites', () => {
  // Nate, 2026-12-28: warm-ups whenever they are saved, cardio included.
  it('saves what was done in the warm-up as warm-ups, and nothing else as one', () => {
    const run = reviewed({ 0: { 7: did(30, T0 + 30_000) }, 1: { 7: did(40, T0 + 90_000) }, 2: { 7: did(20, T0 + 120_000) } });
    ['warmup', 'main', 'cooldown'].forEach((section, i) => { run.steps[i] = { ...run.steps[i], section }; });
    const writes = reviewWrites(run, 7, reviewRows(run, 7, { exerciseOf }));
    expect(writes.map((w) => [w.exerciseName, w.warmup])).toEqual([['Plank', true], ['Goblet Squat', undefined], ['Push-up', undefined]]);
  });

  it('one live set per ticked step, at the time it ended, keyed so a second save never doubles', () => {
    const run = reviewed({
      0: { 7: did(30, T0 + 40_000, { clockTimed: true }) },
      1: { 7: did(52, T0 + 100_000) },
      2: { 7: { seconds: 1, skipped: true, endedAt: T0 + 101_000 } },
    });
    const writes = reviewWrites(run, 7, reviewRows(run, 7, { exerciseOf }));
    expect(writes).toHaveLength(2);
    expect(writes[0]).toMatchObject({
      mode: 'live', personId: 7, sessionId: null, exerciseId: 1, durationSeconds: 30, clockTimed: true,
      tempId: 'optimistic-review-rk7-0', idempotencyKey: 'review-rk7-0',
      clientLoggedAt: new Date(T0 + 40_000).toISOString(),
      routineRun: { key: 'rk7', routineId: 5, routineName: 'Core', startedAt: '2026-12-07T18:00:00.000Z', groupKey: null, stepId: 11 },
    });
    expect(writes[1]).toMatchObject({ exerciseId: 2, elapsedSeconds: 52, idempotencyKey: 'review-rk7-1' });
  });

  it('says where the routine was started, not where it is saved; one kept by an older build says nothing', () => {
    const person = { personId: 7, runKey: 'rk7', groupKey: null, startedAt: '2026-12-07T18:00:00.000Z' };
    const from = (p) => {
      const run = reviewed({ 0: { 7: did(30, T0 + 40_000, { clockTimed: true }) } }, [p]);
      return reviewWrites(run, 7, reviewRows(run, 7, { exerciseOf }))[0];
    };
    expect(from({ ...person, timeZone: 'Pacific/Auckland' }).timeZone).toBe('Pacific/Auckland');
    expect(from(person)).not.toHaveProperty('timeZone');
  });

  it("each person's writes are their own", () => {
    const people = [
      { personId: 7, runKey: 'rk7', groupKey: 'g', startedAt: '2026-12-07T18:00:00.000Z' },
      { personId: 8, runKey: 'rk8', groupKey: 'g', startedAt: '2026-12-07T18:00:00.000Z' },
    ];
    // Person 8 has no target of their own on the squat, so the review asked for their reps.
    const run = editRow(reviewed({ 1: { 7: did(52, T0), 8: did(61, T0) } }, people), 8, 1, { reps: 9 });
    const eights = reviewWrites(run, 8, reviewRows(run, 8, { exerciseOf }));
    expect(eights).toHaveLength(1);
    expect(eights[0]).toMatchObject({ personId: 8, elapsedSeconds: 61, idempotencyKey: 'review-rk8-1', routineRun: { key: 'rk8', groupKey: 'g' } });
    // No weight of their own and none logged before: weight not recorded.
    expect(eights[0]).toMatchObject({ weight: 0, weightNotRecorded: true, reps: 9 });
  });

  it('saves reps nobody knows as not recorded, never as 0 (which reads as a failed set)', () => {
    const run = reviewed({ 2: { 7: did(40, T0) } });
    const rows = reviewRows(run, 7, { exerciseOf });
    const pushup = rows[2];
    expect(pushup).toMatchObject({ reps: null, ticked: true });
    expect(needsReps(pushup)).toBe(true);
    // Marked, never required (the review hand-off): it still saves, as done, with the reps not recorded.
    expect(rowSet(pushup)).toMatchObject({ weight: 0, reps: 0, repsNotRecorded: true });
    expect(rowSet(pushup).weightNotRecorded).toBeUndefined();
    expect(reviewWrites(run, 7, rows)).toHaveLength(1);

    // Typed in, or the step unticked, it no longer needs them.
    const typed = reviewRows(editRow(run, 7, 2, { reps: 15 }), 7, { exerciseOf })[2];
    expect(needsReps(typed)).toBe(false);
    expect(rowSet(typed)).toMatchObject({ weight: 0, reps: 15, elapsedSeconds: 40 });
    expect(rowSet(typed).repsNotRecorded).toBeUndefined();
    expect(needsReps(reviewRows(editRow(run, 7, 2, { ticked: false }), 7, { exerciseOf })[2])).toBe(false);
  });

  it('a weighted exercise with neither number saves both as not recorded', () => {
    const run = reviewed({ 3: { 7: did(25, T0) } });
    const curl = reviewRows(run, 7, { exerciseOf })[3];
    expect(needsWeight(curl)).toBe(true);
    expect(needsReps(curl)).toBe(true);
    expect(askText([curl])).toBe('weight and reps');
    expect(rowSet(curl)).toMatchObject({ weight: 0, reps: 0, weightNotRecorded: true, repsNotRecorded: true });
  });

  it('a typed 0 is a real failed set and saves', () => {
    const run = editRow(reviewed({ 2: { 7: did(40, T0) } }), 7, 2, { reps: 0 });
    const row = reviewRows(run, 7, { exerciseOf })[2];
    expect(needsReps(row)).toBe(false);
    expect(rowSet(row)).toMatchObject({ reps: 0 });
  });

  it('a hold never needs reps', () => {
    const run = reviewed({ 0: { 7: did(30, T0, { clockTimed: true }) } });
    expect(needsReps(reviewRows(run, 7, { exerciseOf })[0])).toBe(false);
  });

  it('nobody outside the run gets anything', () => {
    const run = reviewed({ 1: { 7: did(52, T0) } });
    expect(reviewWrites(run, 99, [])).toEqual([]);
  });
});

describe('markStepSaved', () => {
  it('marks a step saved for one person, and the review then skips it', () => {
    const run = markStepSaved(reviewed({ 1: { 7: did(52, T0) } }), 1, 7, { tempId: 'optimistic-a' });
    expect(run.results[1][7]).toMatchObject({ seconds: 52, set: { tempId: 'optimistic-a' } });
    const squat = reviewRows(run, 7, { exerciseOf })[1];
    expect(squat.saved).toBe(true);
    expect(reviewWrites(run, 7, [squat])).toEqual([]);
  });

  it('a mark on a step not yet left survives the step being left', () => {
    let run = createRun({
      key: 'run', routineId: 5, routineName: 'Core', steps: steps(),
      people: [{ personId: 7, runKey: 'rk7', groupKey: null, startedAt: '2026-12-07T18:00:00.000Z' }], now: T0,
    });
    // Into the Plank countdown (step 0, after the get-ready), marked, then left with Done.
    run = markStepSaved(catchUp(run, T0 + 20_000), 0, 7, { tempId: 'optimistic-b' });
    run = done(run, T0 + 25_000);
    expect(run.results[0][7]).toMatchObject({ skipped: false, set: { tempId: 'optimistic-b' } });
  });
});

describe('savedSummary', () => {
  it('counts steps: done when any round is ticked or already saved', () => {
    let base = 0;
    const line = (...rounds) => ({ rounds, base: base++ });
    expect(
      savedSummary([
        line({ ticked: true }, { ticked: false }),
        line({ saved: true, ticked: false }),
        line({ ticked: false }, { ticked: false }),
      ]),
    ).toEqual({ done: 2, total: 3, skipped: 1 });
  });
});

describe('exercisesIn', () => {
  it('counts an exercise once however many steps it has, and one done instead as the one it replaced', () => {
    const at = (exerciseId, chosen) => ({ exerciseId, exerciseName: `E${exerciseId}`, stepMode: 'until_done', durationSeconds: null, targets: {}, chosen });
    const run = createRun({
      key: 'run', routineId: 5, routineName: 'Pyramid', now: T0,
      steps: [at(1), at(2), at(1), at(2, { 7: { exerciseId: 9, exerciseName: 'E9', trackingType: 'strength' } })],
      people: [{ personId: 7, runKey: 'rk7', groupKey: null, startedAt: '2026-12-07T18:00:00.000Z' }],
    });
    const lines = reviewLines(reviewRows(run, 7));
    expect(lines.map((l) => l.exerciseId)).toEqual([1, 2, 1, 9]);
    expect(exercisesIn(lines)).toBe(2);
  });
});

describe('lines', () => {
  // A routine of two rounds: the player expands it into one step per round (playSteps.js).
  function roundsRun(results, review) {
    const squat = { exerciseId: 2, exerciseName: 'Goblet Squat', stepMode: 'until_done', durationSeconds: null, section: 'main' };
    const plank = { exerciseId: 1, exerciseName: 'Plank', stepMode: 'countdown', durationSeconds: 20, section: 'main' };
    const stepsByRound = [1, 2].flatMap((round) => [
      { ...squat, stepId: 12, baseIndex: 0, round, targets: { 7: { weight: 35, unit: 'lb', reps: 12 } } },
      { ...plank, stepId: 11, baseIndex: 1, round, targets: {} },
    ]);
    const run = createRun({
      key: 'run', routineId: 5, routineName: 'Core', steps: stepsByRound, rounds: 2,
      people: [{ personId: 7, runKey: 'rk7', groupKey: null, startedAt: '2026-12-07T18:00:00.000Z' }], now: T0,
    });
    return { ...run, steps: stepsByRound, status: REVIEW, endedAt: T0 + 600_000, results, review };
  }

  it('groups each exercise\'s rounds into one line, the builder\'s way', () => {
    const run = roundsRun({
      0: { 7: did(40, T0) }, 1: { 7: did(20, T0) },
      2: { 7: did(45, T0) }, 3: { 7: did(15, T0, { clockTimed: true }) },
    });
    const lines = reviewLines(reviewRows(run, 7, { exerciseOf }));
    expect(lines.map((l) => l.rounds.length)).toEqual([2, 2]);
    expect(lineText(lines[0])).toEqual({ text: '35 lb × 12, 12', state: '' });
    expect(lineText(lines[1]).text).toBe('0:20, 0:15');
    expect(setsToSave(lines)).toBe(4);
  });

  it('counts warm-ups apart from the sets, as everywhere else', () => {
    const line = (section, n, over) => ({ rounds: Array.from({ length: n }, () => ({ section, ticked: true, saved: false, ...over })) });
    expect(setsToSaveText([line('warmup', 1), line('main', 7), line('cooldown', 1), line('main', 2, { saved: true })])).toBe('8 sets and 1 warm-up');
    expect(setsToSaveText([line('main', 1)])).toBe('1 set');
    expect(setsToSaveText([line('warmup', 2), line('main', 3, { ticked: false })])).toBe('2 warm-ups');
    expect(setsToSaveText([line('main', 3, { ticked: false })])).toBe('');
  });

  it('a round not done shows "–"; a line with nothing on is Skipped; a split weight lists each', () => {
    const run = roundsRun({ 0: { 7: did(40, T0) }, 2: { 7: { seconds: 1, skipped: true } } });
    let lines = reviewLines(reviewRows(run, 7, { exerciseOf }));
    expect(lineText(lines[0]).text).toBe('35 lb × 12, –');
    expect(lineText(lines[1])).toEqual({ text: 'Skipped', state: 'off' });

    const edited = editRow(editRow(run, 7, 2, { ticked: true }), 7, 2, { weight: 30 });
    lines = reviewLines(reviewRows(edited, 7, { exerciseOf }));
    expect(lineText(lines[0]).text).toBe('35×12, 30×12 lb');
    expect(splitsWeight(edited, 7, lines[0])).toBe(true);
    expect(splitsWeight(editLine(edited, 7, 0, { split: false }), 7, lines[0])).toBe(false);
  });

  // Nate, 2026-12-29 ("Seems pretty straightforward"): the timer kept the time, so the round is done.
  it('reps nobody counted show the time instead, and miss nothing', () => {
    const run = roundsRun({ 0: { 7: did(40, T0) }, 2: { 7: did(35.4, T0 + 60) } }, { 7: { 0: { reps: null }, 2: { reps: null } } });
    const lineOf = (r) => reviewLines(reviewRows(r, 7, { exerciseOf }))[0];
    expect(lineText(lineOf(run))).toEqual({ text: '35 lb · 0:40, 0:35', state: 'reps' });
    expect(lineNeeds(lineOf(run))).toBe(false);
    expect(lineTakesReps(lineOf(run))).toBe(true);
    // Some counted, some not; and a different weight each round.
    expect(lineText(lineOf(editRow(run, 7, 0, { reps: 12 }))).text).toBe('35 lb · 12 reps, 0:35');
    expect(lineText(lineOf(editRow(run, 7, 2, { weight: 30 }))).text).toBe('35 lb · 0:40, 30 lb · 0:35');
    // All of them counted, it reads as any line does.
    const counted = lineOf(editRows(run, 7, [0, 2], { reps: 10 }));
    expect(lineText(counted)).toEqual({ text: '35 lb × 10, 10', state: '' });
    expect(lineTakesReps(counted)).toBe(false);
    // Saved, the reps are still marked as not recorded.
    expect(rowSet(lineOf(run).rounds[0])).toMatchObject({ weight: 35, reps: 0, repsNotRecorded: true, elapsedSeconds: 40 });
  });

  it('a weight nobody knows still asks, and for the reps with it', () => {
    const run = roundsRun({ 0: { 7: did(40, T0) } }, { 7: { 0: { weight: null, reps: null } } });
    const [squat] = reviewLines(reviewRows(run, 7, { exerciseOf }));
    expect(lineText(squat)).toEqual({ text: '? lb × ?, –', state: 'need' });
    expect(lineTakesReps(squat)).toBe(false);
  });

  it('a round with no time and no reps is "?" and marks the line', () => {
    // Not done, then turned on in the sheet: the timer has nothing to say about it.
    const run = roundsRun({ 0: { 7: { seconds: 1, skipped: true } } }, { 7: { 0: { reps: null, ticked: true } } });
    const [squat] = reviewLines(reviewRows(run, 7, { exerciseOf }));
    expect(lineText(squat)).toEqual({ text: '35 lb × ?, –', state: 'need' });
    expect(lineNeeds(squat)).toBe(true);
    // Turned off, it no longer asks.
    const off = reviewLines(reviewRows(editRows(run, 7, [0], { ticked: false }), 7, { exerciseOf }))[0];
    expect(lineNeeds(off)).toBe(false);
  });

  it('at bodyweight the reps alone', () => {
    const run = reviewed({ 2: { 7: did(40, T0) } });
    const run2 = editRow(run, 7, 2, { reps: 15 });
    const lines = reviewLines(reviewRows(run2, 7, { exerciseOf }));
    expect(lineText(lines[2]).text).toBe('15 reps');
  });
});

describe('the switch for a different weight each round', () => {
  const step = (round, weight, reps) => ({
    exerciseId: 1, exerciseName: 'Bench', baseIndex: 0, round, section: 'main',
    targets: { 7: { weight, unit: weight == null ? null : 'kg', reps } },
  });
  const did = { 7: { seconds: 10 } };
  const run = { steps: [step(1, 40, 12), step(2, null, 10), step(3, 60, 8)], results: { 0: did, 1: did, 2: did } };
  const lineOf = (r) => reviewLines(reviewRows(r, 7, { defaultUnit: 'kg' }))[0];
  const weights = (r) => lineOf(r).rounds.map((x) => x.weight);

  it('off makes every round the first one, and back on restores them', () => {
    expect(splitsWeight(run, 7, lineOf(run))).toBe(true);
    const off = splitWeight(run, 7, lineOf(run), false);
    expect(splitsWeight(off, 7, lineOf(off))).toBe(false);
    expect(weights(off)).toEqual([40, 40, 40]);
    const on = splitWeight(off, 7, lineOf(off), true);
    expect(splitsWeight(on, 7, lineOf(on))).toBe(true);
    expect(weights(on)).toEqual([40, null, 60]);
  });

  it('typing the one weight is choosing it: the parked ones are gone', () => {
    const off = splitWeight(run, 7, lineOf(run), false);
    const typed = setEveryWeight(off, 7, lineOf(off), 45);
    expect(weights(splitWeight(typed, 7, lineOf(typed), true))).toEqual([45, 45, 45]);
  });

  // Saved as it was, a target from before the household changed its units became that many kilos: 95 lb was 95 kg.
  it.each([
    ['lb', 95, 'kg', 43],
    ['kg', 62.5, 'lb', 138],
    ['lb', 95, 'lb', 95],
  ])('a target in %s (%s) for a household in %s is %s of theirs, shown and saved', (unit, weight, defaultUnit, theirs) => {
    const planned = { ...step(1, weight, 8), targets: { 7: { weight, unit, reps: 8 } } };
    const rows = reviewRows({ steps: [planned, step(2, null, 8)], results: { 0: did, 1: did } }, 7, { defaultUnit });
    expect(rows.map((r) => r.unit)).toEqual([defaultUnit, defaultUnit]);
    expect(lineText(reviewLines(rows.slice(0, 1))[0]).text).toBe(`${theirs} ${defaultUnit} × 8`);
    expect(rowSet(rows[0])).toMatchObject({ weight: theirs, unit: defaultUnit });
  });

  it('says BW beside rounds with weight added', () => {
    const plan = { ...run, steps: [step(1, null, 15), step(2, 5, 10)] };
    const rows = reviewRows(plan, 7, { exerciseOf: () => ({ loadType: 'bodyweight' }), defaultUnit: 'kg' });
    expect(lineText(reviewLines(rows)[0]).text).toBe('BW×15, 5×10 kg');
  });
});

describe('swapRounds', () => {
  const run = reviewed({ 1: { 7: did(52, T0 + 100_000) } });
  const squat = { exerciseId: 2, exerciseName: 'Goblet Squat', trackingType: 'strength' };
  const curl = { exerciseId: 4, exerciseName: 'Curl', trackingType: 'strength' };
  const rowOf = (r) => reviewRows(r, 7, { exerciseOf, defaultUnit: 'lb' })[1];

  it('drops the numbers typed for the exercise it was, and keeps them when it is the same one', () => {
    const typed = editRow(run, 7, 1, { weight: 70, reps: 9 });
    expect(rowOf(swapRounds(typed, 7, [1], squat))).toMatchObject({ exerciseId: 2, weight: 70, reps: 9 });

    const other = editRow(swapRounds(typed, 7, [1], curl), 7, 1, { weight: 30, reps: 8 });
    expect(rowOf(other)).toMatchObject({ exerciseId: 4, weight: 30, reps: 8 });
    // Done again on the curl, for its "Keep for next time" switch alone.
    expect(rowOf(swapRounds(other, 7, [1], curl))).toMatchObject({ exerciseId: 4, weight: 30, reps: 8 });
    // Back to the squat: the curl's numbers go.
    expect(rowOf(swapRounds(other, 7, [1], squat))).toMatchObject({ exerciseId: 2, weight: 50, reps: 12 });
  });
});
