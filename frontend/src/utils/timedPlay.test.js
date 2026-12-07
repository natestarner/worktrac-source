import { describe, expect, it } from 'vitest';
import {
  BACK_RESTART_MS,
  GET_READY_SECONDS,
  IDLE_END_MS,
  PLAYING,
  REVIEW,
  SKIP_FLOOR_MS,
  addPerson,
  addTime,
  back,
  catchUp,
  createRun,
  cueBetween,
  done,
  end,
  endIfIdle,
  isUsableRun,
  pause,
  removePerson,
  resultsFor,
  resume,
  segmentsOf,
  skip,
  stepAlertsFrom,
  viewOf,
} from './timedPlay';

const T0 = 1_700_000_000_000;
const s = (n) => n * 1000;

// Plank 0:30 Countdown, rest 0:15; Push-up Until done, rest 0:20; Run 1:00 Countdown.
const STEPS = [
  { stepId: 1, exerciseId: 10, stepMode: 'countdown', durationSeconds: 30, restAfterSeconds: 15 },
  { stepId: 2, exerciseId: 20, stepMode: 'until_done', durationSeconds: null, restAfterSeconds: 20 },
  { stepId: 3, exerciseId: 30, stepMode: 'countdown', durationSeconds: 60, restAfterSeconds: 45 },
];

function run(people = [{ personId: 1, runKey: 'r1' }]) {
  return createRun({ key: 'g', routineId: 7, routineName: 'HIIT', steps: STEPS, people, now: T0 });
}

// Past the get-ready, at the start of the first step.
const AT_STEP_1 = T0 + s(GET_READY_SECONDS);

describe('segmentsOf', () => {
  it('is a get-ready, then each step and its rest, with no rest after the last step', () => {
    expect(segmentsOf(STEPS).map((x) => [x.kind, x.step, x.seconds])).toEqual([
      ['ready', 0, GET_READY_SECONDS],
      ['step', 0, 30],
      ['rest', 0, 15],
      ['step', 1, null],
      ['rest', 1, 20],
      ['step', 2, 60],
    ]);
  });

  it('runs a Countdown with no time as Until done (the builder warned at Start)', () => {
    const segments = segmentsOf([{ stepMode: 'countdown', durationSeconds: null }]);
    expect(segments[1]).toMatchObject({ kind: 'step', seconds: null });
  });
});

describe('the wall clock', () => {
  it('moves through every Countdown and rest that ran out while the phone was locked, each at the moment it ran out', () => {
    // Locked through the get-ready, the plank and its rest: the Until done push-up is waiting.
    const later = catchUp(run(), AT_STEP_1 + s(30 + 15 + 40));
    const view = viewOf(later, AT_STEP_1 + s(30 + 15 + 40));
    expect(view.kind).toBe('step');
    expect(view.stepIndex).toBe(1);
    expect(view.waits).toBe(true);
    // The push-up started when the rest ran out, not when the phone was looked at.
    expect(view.elapsedMs).toBe(s(40));
    expect(later.results[0][1]).toMatchObject({ seconds: 30, skipped: false, clockTimed: true, endedAt: AT_STEP_1 + s(30) });
  });

  it('returns the same run when nothing ran out, so a ticker can call it every frame', () => {
    const r = run();
    expect(catchUp(r, T0 + 500)).toBe(r);
  });

  it('ends the run at the moment the last Countdown ran out', () => {
    let r = done(catchUp(run(), AT_STEP_1 + s(50)), AT_STEP_1 + s(50));
    r = catchUp(r, AT_STEP_1 + s(50 + 20 + 60 + 300));
    expect(r.status).toBe(REVIEW);
    expect(r.endedAt).toBe(AT_STEP_1 + s(50 + 20 + 60));
  });

  it('stands still while paused, and picks up where it was on resume', () => {
    let r = pause(run(), AT_STEP_1 + s(10));
    expect(viewOf(r, AT_STEP_1 + s(500)).remainingMs).toBe(s(20));
    r = resume(r, AT_STEP_1 + s(500));
    expect(viewOf(r, AT_STEP_1 + s(505)).remainingMs).toBe(s(15));
  });
});

describe('controls', () => {
  it('Skip after the floor keeps the time actually done ("stopped at 4:10, not logged as 6:00")', () => {
    const r = skip(run(), AT_STEP_1 + s(12));
    expect(r.results[0][1]).toMatchObject({ seconds: 12, skipped: false });
    expect(viewOf(r, AT_STEP_1 + s(12)).kind).toBe('rest');
  });

  it('Skip before the floor is a skip', () => {
    const r = skip(run(), AT_STEP_1 + SKIP_FLOOR_MS - 1);
    expect(r.results[0][1]).toMatchObject({ seconds: null, skipped: true });
  });

  it('Done on an Until done step keeps its time, which is the person\'s own (counts toward Longest time)', () => {
    let r = catchUp(run(), AT_STEP_1 + s(45));
    r = done(r, AT_STEP_1 + s(45 + 37));
    expect(r.results[1][1]).toMatchObject({ seconds: 37, skipped: false, clockTimed: false });
  });

  it('Back restarts a step once it is under way, and goes to the step before at its very start', () => {
    let r = back(run(), AT_STEP_1 + s(10));
    expect(viewOf(r, AT_STEP_1 + s(10))).toMatchObject({ stepIndex: 0, elapsedMs: 0 });

    // In the rest after the plank, just started: back to the plank, its result forgotten.
    r = catchUp(run(), AT_STEP_1 + s(31));
    expect(r.results[0]).toBeDefined();
    r = back(r, AT_STEP_1 + s(31));
    expect(viewOf(r, AT_STEP_1 + s(31))).toMatchObject({ kind: 'step', stepIndex: 0, elapsedMs: 0 });
    expect(r.results[0]).toBeUndefined();
    expect(BACK_RESTART_MS).toBeGreaterThan(1000);
  });

  it('+30s moves a Countdown\'s end, and does nothing on an Until done step', () => {
    let r = addTime(run(), AT_STEP_1 + s(5));
    expect(viewOf(r, AT_STEP_1 + s(5)).remainingMs).toBe(s(55));
    r = catchUp(run(), AT_STEP_1 + s(46));
    expect(addTime(r, AT_STEP_1 + s(46))).toBe(r);
  });

  it('End keeps the step under way and leaves every step not reached without a result', () => {
    const r = end(run(), AT_STEP_1 + s(20));
    expect(r.status).toBe(REVIEW);
    expect(r.results[0][1]).toMatchObject({ seconds: 20 });
    expect(resultsFor(r, 1).map((row) => row.result?.seconds ?? null)).toEqual([20, null, null]);
  });
});

describe('a family run: one clock, each person\'s own presence', () => {
  const people = [
    { personId: 1, runKey: 'a' },
    { personId: 2, runKey: 'b' },
  ];

  it('gives everyone present the same time', () => {
    const r = skip(run(people), AT_STEP_1 + s(25));
    expect(r.results[0][1].seconds).toBe(25);
    expect(r.results[0][2].seconds).toBe(25);
  });

  it('someone removed mid-run is reviewed only for the steps they were there for', () => {
    let r = catchUp(run(people), AT_STEP_1 + s(46)); // on the push-up
    r = removePerson(r, 2, AT_STEP_1 + s(46));
    r = done(r, AT_STEP_1 + s(60));
    expect(resultsFor(r, 2).map((row) => row.index)).toEqual([0]);
    expect(resultsFor(r, 1).map((row) => row.index)).toEqual([0, 1, 2]);
    expect(r.results[1][2]).toBeUndefined();
  });

  it('someone joining late is there from the step on screen', () => {
    let r = catchUp(run(), AT_STEP_1 + s(46));
    r = addPerson(r, { personId: 2, runKey: 'b' }, AT_STEP_1 + s(46));
    expect(resultsFor(r, 2).map((row) => row.index)).toEqual([1, 2]);
  });

  it('never removes the last person', () => {
    const r = run();
    expect(removePerson(r, 1, T0)).toBe(r);
  });
});

describe('forgot to end it', () => {
  it('ends a run left paused for an hour, at the moment it was paused', () => {
    const paused = pause(run(), AT_STEP_1 + s(10));
    expect(endIfIdle(paused, AT_STEP_1 + s(10) + IDLE_END_MS - 1).status).toBe(PLAYING);
    const ended = endIfIdle(paused, AT_STEP_1 + s(10) + IDLE_END_MS);
    expect(ended).toMatchObject({ status: REVIEW, endedAt: AT_STEP_1 + s(10) });
  });

  it('ends a run left waiting on an Until done step, leaving that step unticked', () => {
    const waiting = catchUp(run(), AT_STEP_1 + s(45));
    const ended = endIfIdle(waiting, AT_STEP_1 + s(45) + IDLE_END_MS + 5);
    expect(ended.status).toBe(REVIEW);
    expect(ended.endedAt).toBe(AT_STEP_1 + s(45));
    expect(ended.results[1]).toBeUndefined();
  });

  it('never ends a run that is counting down', () => {
    const r = run();
    expect(endIfIdle(r, T0 + 5000).status).toBe(PLAYING);
  });
});

describe('viewOf', () => {
  it('shows the routine\'s time left and the steps with no time still to come', () => {
    const view = viewOf(run(), T0);
    expect(view.routineLeftMs).toBe(s(GET_READY_SECONDS + 30 + 15 + 20 + 60));
    expect(view.untimedLeft).toBe(1);
    expect(view.nextStep.stepId).toBe(1);
  });

  it('names the next step during a rest', () => {
    const view = viewOf(catchUp(run(), AT_STEP_1 + s(31)), AT_STEP_1 + s(31));
    expect(view).toMatchObject({ kind: 'rest', nextStepIndex: 1 });
    expect(view.nextStep.stepId).toBe(2);
  });
});

describe('cues', () => {
  const r = run();
  const at = (ms) => viewOf(catchUp(r, ms), ms);

  it('beeps at 3, 2 and 1, and goes at each change', () => {
    expect(cueBetween(at(T0 + s(6.9)), at(T0 + s(7.1)), 200)).toBe('tick');
    expect(cueBetween(at(T0 + s(9.9)), at(T0 + s(10.1)), 200)).toBe('go');
    expect(cueBetween(at(T0 + s(4)), at(T0 + s(4.2)), 200)).toBeNull();
  });

  it('cues halfway through a long Countdown only', () => {
    const run60 = catchUp(done(catchUp(r, AT_STEP_1 + s(45)), AT_STEP_1 + s(50)), AT_STEP_1 + s(70));
    const v = (ms) => viewOf(catchUp(run60, ms), ms);
    expect(cueBetween(v(AT_STEP_1 + s(99.9)), v(AT_STEP_1 + s(100.1)), 200)).toBe('half');
    // The 0:30 plank has none.
    expect(cueBetween(at(AT_STEP_1 + s(14.9)), at(AT_STEP_1 + s(15.1)), 200)).toBeNull();
  });

  it('plays nothing when the ticks are far apart (the phone was locked)', () => {
    expect(cueBetween(at(T0 + s(6.9)), at(T0 + s(7.1)), 5000)).toBeNull();
  });
});

describe('stepAlertsFrom', () => {
  it('schedules each change up to the first step that waits for a tap', () => {
    const alerts = stepAlertsFrom(run(), T0, (id) => ({ 10: 'Plank', 20: 'Push-up', 30: 'Run' })[id]);
    expect(alerts.map((a) => [a.at - T0, a.title])).toEqual([
      [s(10), 'Plank'],
      [s(40), 'Rest 0:15'],
      [s(55), 'Push-up'],
    ]);
    expect(alerts[1].body).toBe('Up next: Push-up');
  });

  it('schedules nothing while paused', () => {
    expect(stepAlertsFrom(pause(run(), T0 + 1000), T0 + 2000)).toEqual([]);
  });

  it('ends with the routine complete, after the last Countdown', () => {
    let r = done(catchUp(run(), AT_STEP_1 + s(46)), AT_STEP_1 + s(50));
    const alerts = stepAlertsFrom(r, AT_STEP_1 + s(50));
    expect(alerts.at(-1)).toMatchObject({ at: AT_STEP_1 + s(50 + 20 + 60), title: 'HIIT complete' });
  });
});

describe('isUsableRun', () => {
  it('accepts a run and refuses an unknown shape', () => {
    expect(isUsableRun(run())).toBe(true);
    expect(isUsableRun({ ...run(), v: 99 })).toBe(false);
    expect(isUsableRun(null)).toBe(false);
    expect(isUsableRun({ ...run(), people: [] })).toBe(false);
  });
});
