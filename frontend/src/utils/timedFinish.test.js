import { describe, expect, it } from 'vitest';
import { finishLine } from './timedFinish';
import { reviewLines, reviewRows } from './timedReview';
import { buildPlaySteps } from '../components/timed/playSteps';
import { circuitRoutine } from '../test/circuitRoutine';

// Nate, 2026-12-30: a routine stopped early says how far it went, and never "complete".
const ME = 7;
const at = Date.parse('2026-12-30T18:00:00Z');
const step = (stepId, round, baseIndex) => ({ stepId, exerciseId: 20 + stepId, exerciseName: `Exercise ${stepId}`, stepMode: 'countdown', durationSeconds: 40, section: 'main', baseIndex, round, targets: {} });
const twoRounds = [1, 2].flatMap((round) => [step(1, round, 0), step(2, round, 1)]);

function line(steps, doneCount, patch = {}, how) {
  const results = Object.fromEntries(steps.slice(0, doneCount).map((_, i) => [i, { [ME]: { seconds: 40, skipped: false, endedAt: at + i, clockTimed: true } }]));
  const run = { routineName: 'Full Body', steps, rounds: 2, people: [{ personId: ME, from: 0, to: null }], results, finished: false, ...patch };
  const rows = reviewRows(run, ME, { exerciseOf: () => null, defaultUnit: 'lb' });
  return finishLine(run, reviewLines(rows), how);
}

describe('finishLine', () => {
  it('says complete only for a routine that ran to its end with everything in it', () => {
    expect(line(twoRounds, 4, { finished: true })).toBe('Full Body complete');
    expect(line(twoRounds, 4, { finished: true }, { together: true })).toBe('Full Body, finished together');
    expect(line(twoRounds, 1, { finished: true })).toBe('1 of 2 exercises of Full Body');
    for (let done = 1; done <= 4; done += 1) expect(line(twoRounds, done)).not.toMatch(/complete|finished/);
  });

  it('counts whole rounds when it was stopped after one', () => {
    expect(line(twoRounds, 2)).toBe('1 of 2 rounds of Full Body');
    expect(line(twoRounds, 3)).toBe('1 of 2 rounds of Full Body');
  });

  it('counts exercises before the first round is over, and with several circuits', () => {
    expect(line(twoRounds, 1)).toBe('1 of 2 exercises of Full Body');
    expect(line(buildPlaySteps(circuitRoutine(), [ME], () => []), 3)).not.toMatch(/rounds/);
  });

  it('is only the name with nothing done', () => {
    expect(line(twoRounds, 0)).toBe('Full Body');
  });
});
