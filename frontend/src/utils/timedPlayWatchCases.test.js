import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, it } from 'vitest';
import { addTime, back, catchUp, createRun, done, end, endIfIdle, pause, resume, skip } from './timedPlay';
import { doneLines, exercisesIn, reviewLines, reviewRows } from './timedReview';
import { watchPlay, watchSteps, watchTimed } from './watchTimed';

// The Apple Watch has its own copy of the player's clock (ios/App/HuddleWatch/TimedRun.swift). Both are
// checked against shared/timed-player/cases.json: a list of taps, and where the run must be after each.
// After a change to timedPlay.js, rewrite the file with UPDATE_TIMED_CASES=1 and change the Swift to match
// (scripts/test-watch-rules.sh says whether it does).
const FILE = resolve(process.cwd(), '../shared/timed-player/cases.json');
const T = 1_798_113_600_000;
const routine = {
  id: 9, name: 'Circuit', routineType: 'timed', rounds: 2, roundRestUntilReady: true, exercises: [
    { id: 20, exerciseId: 1, exerciseName: 'Jacks', stepMode: 'countdown', durationSeconds: 20, section: 'warmup' },
    { id: 21, exerciseId: 1, exerciseName: 'Push-up', stepMode: 'until_done', targetReps: 15, restAfterSeconds: 20 },
    { id: 22, exerciseId: 2, exerciseName: 'Plank', stepMode: 'countdown', durationSeconds: 30, restAfterSeconds: 15 },
    { id: 23, exerciseId: 3, exerciseName: 'Run', stepMode: 'countdown', durationSeconds: 40, chosen: { exerciseId: 2, exerciseName: 'Plank' } },
  ],
};
const exerciseOf = (id) => ({ id, name: `E${id}`, loadType: 'bodyweight' });
const options = { personId: 7, unit: 'lb', exerciseOf };
const taps = {
  done, skip, back, addTime, end,
  look: (run, now) => endIfIdle(catchUp(run, now), now),
  pause: (run, now) => { const at = catchUp(run, now); return at.pausedAt == null ? pause(at, now) : resume(at, now); },
};

function play(sequence) {
  let run = createRun({ key: 'k', routineId: 9, steps: watchSteps(routine, 7, exerciseOf), people: [{ personId: 7, runKey: 'k' }], now: T, rounds: 2, roundRest: { untilReady: true } });
  return sequence.map(([tap, at], i) => {
    run = taps[tap](run, T + at);
    const { state } = watchTimed(run, options);
    return { seg: state.seg, segStartedAt: state.segStartedAt - T, paused: state.pausedAt != null, extra: state.extra, pausedMs: state.pausedMs, over: state.over, endedAt: state.endedAt == null ? null : state.endedAt - T, ...(i === sequence.length - 1 ? { results: state.results, exercises: exercisesIn(doneLines(reviewLines(reviewRows(run, 7)))) } : {}) };
  });
}

// Made once from a fixed seed: every tap in every kind of segment, soon after the last one and long after.
function made() {
  let seed = 7;
  const next = (n) => { seed = (seed * 48271) % 2147483647; return seed % n; };
  const names = ['done', 'done', 'skip', 'back', 'back', 'addTime', 'pause', 'pause', 'look', 'look'];
  return Array.from({ length: 24 }, (_, i) => {
    let at = 0;
    const sequence = Array.from({ length: 14 }, () => [names[next(names.length)], (at += [1500, 2999, 4999, 5000, 12_400, 31_000, 90_500][next(7)])]);
    if (i % 4 === 0) sequence.push(['end', at + 6000]);
    if (i % 4 === 1) sequence.push(['look', at + 4_000_000]);
    return sequence;
  });
}

it('has the Watch run a timed routine exactly as this player does', () => {
  if (process.env.UPDATE_TIMED_CASES) {
    const cases = made().map((sequence) => ({ taps: sequence, after: play(sequence) }));
    writeFileSync(FILE, `{"startedAt":${T},"play":${JSON.stringify(watchPlay(routine, options))},"cases":[\n${cases.map((c) => JSON.stringify(c)).join(',\n')}\n]}\n`);
  }
  const { play: laidOut, cases } = JSON.parse(readFileSync(FILE, 'utf8'));
  expect(laidOut).toEqual(JSON.parse(JSON.stringify(watchPlay(routine, options))));
  for (const { taps: sequence, after } of cases) expect(play(sequence)).toEqual(after);
});
