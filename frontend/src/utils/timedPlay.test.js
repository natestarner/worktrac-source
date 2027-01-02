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
  checkAll,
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
  roundsDone,
  segmentsOf,
  skip,
  stepAlertsFrom,
  toggleCheck,
  viewOf,
  wasSkipped,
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
  it('Skip on a Countdown is a skip however long it ran, and goes past its rest to the next step', () => {
    // Nate, Dec 13 (Duet, Dec 11: six seconds of bench came in as its 135 x 10 target).
    const r = skip(run(), AT_STEP_1 + s(12));
    expect(r.results[0][1]).toMatchObject({ seconds: null, skipped: true });
    expect(viewOf(r, AT_STEP_1 + s(12))).toMatchObject({ kind: 'step', stepIndex: 1, elapsedMs: 0 });
  });

  it('Skip on an Until done step after the floor counts it as done, like Done', () => {
    let r = catchUp(run(), AT_STEP_1 + s(45));
    r = skip(r, AT_STEP_1 + s(45 + 37));
    expect(r.results[1][1]).toMatchObject({ seconds: 37, skipped: false });
    expect(viewOf(r, AT_STEP_1 + s(45 + 37)).kind).toBe('rest');
  });

  it('End after the floor keeps the time actually done ("stopped at 4:10, not logged as 6:00")', () => {
    const r = end(run(), AT_STEP_1 + s(12));
    expect(r.results[0][1]).toMatchObject({ seconds: 12, skipped: false });
  });

  // The player pauses while End asks (Duet, Dec 13): the step is judged by when End was tapped.
  it('End confirmed after a pause judges the step at the pause, and counts the wait as paused', () => {
    const paused = pause(run(), AT_STEP_1 + s(2));
    const r = end(paused, AT_STEP_1 + s(9));
    expect(r.results[0][1]).toMatchObject({ seconds: null, skipped: true });
    expect(r.pausedMs).toBe(s(7));
    expect(r.pausedAt).toBeNull();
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

  describe('a step Back reopened after it was done (Duet, Dec 17)', () => {
    // Push-up done in 37s at +82, then Back from the rest right away: Push-up again.
    const DONE_AT = AT_STEP_1 + s(82);
    function reopened() {
      let r = catchUp(run(), AT_STEP_1 + s(45));
      r = done(r, DONE_AT);
      r = back(r, DONE_AT + s(1));
      expect(viewOf(r, DONE_AT + s(1))).toMatchObject({ kind: 'step', stepIndex: 1, elapsedMs: 0 });
      expect(r.results[1]).toBeUndefined();
      return r;
    }

    it('keeps what it had when the redo is ended before it is under way, rather than "skipped"', () => {
      const r = end(reopened(), DONE_AT + s(3));
      expect(r.results[1][1]).toMatchObject({ seconds: 37, skipped: false });
    });

    it('keeps it through a Skip before the redo is under way, and moves on', () => {
      const r = skip(reopened(), DONE_AT + s(2));
      expect(r.results[1][1]).toMatchObject({ seconds: 37, skipped: false });
      expect(r.undone?.[1]).toBeUndefined();
    });

    it('takes the redo when it is done again', () => {
      const r = done(reopened(), DONE_AT + s(1 + 50));
      expect(r.results[1][1]).toMatchObject({ seconds: 50, skipped: false });
    });

    it('takes the redo when it was under way at End', () => {
      const r = end(reopened(), DONE_AT + s(1 + 12));
      expect(r.results[1][1]).toMatchObject({ seconds: 12, skipped: false });
    });

    it('keeps it when the run ends itself waiting on the redo', () => {
      const r = endIfIdle(reopened(), DONE_AT + s(1) + IDLE_END_MS + 1);
      expect(r.status).toBe(REVIEW);
      expect(r.results[1][1]).toMatchObject({ seconds: 37, skipped: false });
    });

    it('a step never done before is still skipped when left in its first seconds', () => {
      let r = catchUp(run(), AT_STEP_1 + s(45));
      r = end(r, AT_STEP_1 + s(47));
      expect(r.results[1][1]).toMatchObject({ seconds: null, skipped: true });
    });

    it('keeps a set saved from the Log page with the step through the redo', () => {
      let r = catchUp(run(), AT_STEP_1 + s(45));
      r = done(r, DONE_AT);
      r = { ...r, results: { ...r.results, 1: { 1: { ...r.results[1][1], set: { tempId: 't1' } } } } };
      r = back(r, DONE_AT + s(1));
      r = done(r, DONE_AT + s(40));
      expect(r.results[1][1]).toMatchObject({ seconds: 39, set: { tempId: 't1' } });
    });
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
    const r = end(run(people), AT_STEP_1 + s(25));
    expect(r.results[0][1].seconds).toBe(25);
    expect(r.results[0][2].seconds).toBe(25);
  });

  // Deliberate, so ending needs no extra tap (Nate, 2026-12-26). The review can take it off.
  it('End counts an Until done step under way for everyone, ticked or not', () => {
    const on = AT_STEP_1 + s(45);
    const r = end(catchUp(run(people), on), on + s(14));
    expect(r.results[1][1]).toMatchObject({ seconds: 14, skipped: false });
    expect(r.results[1][2]).toMatchObject({ seconds: 14, skipped: false });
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

  // Duet, Dec 17: dropped out and brought back in, they kept their earlier steps and did the next one.
  it('someone dropped out and brought back keeps the steps they did before', () => {
    let r = catchUp(run(people), AT_STEP_1 + s(46)); // on the push-up
    r = removePerson(r, 2, AT_STEP_1 + s(46));
    r = addPerson(r, { personId: 2, runKey: 'b' }, AT_STEP_1 + s(47));
    expect(resultsFor(r, 2).map((row) => row.index)).toEqual([0, 1, 2]);
    r = done(r, AT_STEP_1 + s(60));
    expect(r.results[1][2].skipped).toBe(false);
  });

  it('a step missed while dropped out is left out, the ones either side kept', () => {
    let r = catchUp(run(people), AT_STEP_1 + s(46));
    r = removePerson(r, 2, AT_STEP_1 + s(46));
    r = done(r, AT_STEP_1 + s(60));
    r = catchUp(r, AT_STEP_1 + s(200));
    const seg = r.seg;
    r = addPerson(r, { personId: 2, runKey: 'b' }, AT_STEP_1 + s(200));
    const rows = resultsFor(r, 2).map((row) => row.index);
    expect(rows).toContain(0);
    expect(rows).not.toContain(1);
    expect(r.people.find((p) => p.personId === 2).gaps).toEqual([[r.people.find((p) => p.personId === 2).gaps[0][0], seg]]);
  });

  it('someone who checked the step and then dropped out did it, and is not counted among those still in it', () => {
    const now = AT_STEP_1 + s(46); // on the push-up
    const checked = removePerson(toggleCheck(catchUp(run(people), now), 2, now + s(1)), 2, now + s(2));
    expect(viewOf(checked, now + s(2))).toMatchObject({ people: [1], checks: [] });
    const after = done(checked, now + s(20));
    expect(after.results[1][2]).toMatchObject({ skipped: false });
    // Not the step after it.
    expect(resultsFor(end(after, now + s(60)), 2).map((row) => row.index)).toEqual([0, 1]);
    const back = addPerson(checked, { personId: 2, runKey: 'b' }, now + s(4));
    expect(viewOf(back, now + s(4))).toMatchObject({ people: [1, 2], checks: [2] });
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

// Rounds, sections and check-ins (the player hand-off).
describe('rounds and check-ins', () => {
  const ROUNDS = [
    { stepId: 1, exerciseId: 10, stepMode: 'countdown', durationSeconds: 20, restAfterSeconds: 0, section: 'warmup', round: null },
    { stepId: 2, exerciseId: 20, stepMode: 'countdown', durationSeconds: 30, restAfterSeconds: 10, section: 'main', round: 1 },
    { stepId: 3, exerciseId: 30, stepMode: 'until_done', durationSeconds: null, restAfterSeconds: 10, section: 'main', round: 1 },
    { stepId: 2, exerciseId: 20, stepMode: 'countdown', durationSeconds: 30, restAfterSeconds: 10, section: 'main', round: 2 },
    { stepId: 3, exerciseId: 30, stepMode: 'until_done', durationSeconds: null, restAfterSeconds: 10, section: 'main', round: 2 },
    { stepId: 4, exerciseId: 40, stepMode: 'countdown', durationSeconds: 40, restAfterSeconds: 0, section: 'cooldown', round: null },
  ];

  it('rests between rounds instead of after the round\'s last step, and never between sections', () => {
    const segs = segmentsOf(ROUNDS, { seconds: 60 });
    expect(segs.map((sg) => (sg.kind === 'rest' ? `rest${sg.roundRest ? '-round' : ''}:${sg.seconds}` : sg.kind))).toEqual([
      'ready',
      'step', // warm-up, no rest into the workout
      'step',
      'rest:10',
      'step', // round 1's last step: the round rest, not its own
      'rest-round:60',
      'step',
      'rest:10',
      'step', // round 2's last step, then straight into the cool-down
      'step',
    ]);
    expect(segmentsOf(ROUNDS, { seconds: null, untilReady: true }).find((sg) => sg.roundRest).seconds).toBeNull();
  });

  it('Skip on a Countdown lands on the next step, past its rest; an Until done step moves on like Done', () => {
    const r = createRun({ key: 'g', routineId: 1, routineName: 'C', steps: ROUNDS, people: [{ personId: 1, runKey: 'r1' }], now: T0, rounds: 2, roundRest: { seconds: 60 } });
    let at = { ...r, seg: 2, segStartedAt: T0 }; // round 1's countdown
    at = skip(at, T0 + s(20));
    expect(at.seg).toBe(4); // the until-done step, not the rest:10 between
    expect(at.results[1][1]).toMatchObject({ skipped: true, seconds: null });
    at = skip(at, T0 + s(40));
    expect(at.seg).toBe(5); // the round rest: the step was done
    expect(at.results[2][1]).toMatchObject({ skipped: false, seconds: 20 });
  });

  it('counts every untimed step that is still to play', () => {
    const r = createRun({ key: 'g', routineId: 1, routineName: 'C', steps: ROUNDS, people: [{ personId: 1, runKey: 'r1' }], now: T0, rounds: 2, roundRest: { seconds: 60 } });
    expect(viewOf(r, T0).untimedLeft).toBe(2);
  });

  it('names the parts and counts the step within its part', () => {
    const r = createRun({ key: 'g', routineId: 1, routineName: 'C', steps: ROUNDS, people: [{ personId: 1, runKey: 'r1' }], now: T0, rounds: 2, roundRest: { seconds: 60 } });
    const at = { ...r, seg: 6, segStartedAt: T0 }; // round 2's first step
    const view = viewOf(at, T0 + s(15));
    expect(view.parts.map((p) => p.key)).toEqual(['warmup', 'round-1', 'round-2', 'cooldown']);
    expect(view.partIndex).toBe(2);
    expect(view.round).toBe(2);
    expect(view.stepInPart).toBe(1);
    expect(view.stepsInPart).toBe(2);
    expect(view.parts[1].fill).toBe(1);
    expect(view.parts[3].fill).toBe(0);
  });

  it('keeps check-ins on a step that waits, and clears them when the run moves on', () => {
    const people = [{ personId: 1, runKey: 'r1' }, { personId: 2, runKey: 'r2' }];
    const r = { ...createRun({ key: 'g', routineId: 1, routineName: 'C', steps: ROUNDS, people, now: T0, rounds: 2 }), seg: 4, segStartedAt: T0 };
    let next = toggleCheck(r, 2, T0 + s(5));
    expect(viewOf(next, T0 + s(6)).checks).toEqual([2]);
    next = toggleCheck(next, 2, T0 + s(7));
    expect(viewOf(next, T0 + s(8)).checks).toEqual([]);
    next = checkAll(next, T0 + s(9));
    expect(viewOf(next, T0 + s(9)).checks).toEqual([1, 2]);
    // Checking in saves nothing and moves nothing: Done does.
    expect(next.seg).toBe(4);
    expect(done(next, T0 + s(10)).checks).toEqual([]);
  });

  it('forgets the tick of somebody who dropped out', () => {
    const people = [1, 2, 3].map((id) => ({ personId: id, runKey: `r${id}` }));
    const r = { ...createRun({ key: 'g', routineId: 1, routineName: 'C', steps: ROUNDS, people, now: T0, rounds: 2 }), seg: 4, segStartedAt: T0 };
    const ticked = checkAll(r, T0 + s(5));
    expect(viewOf({ ...ticked, people: people.slice(0, 2) }, T0 + s(6)).checks).toEqual([1, 2]);
  });

  it('marks a run that reached its end as finished, and one that was ended as not', () => {
    const r = { ...run(), seg: segmentsOf(STEPS).length - 1, segStartedAt: T0 };
    expect(skip(r, T0 + s(10)).finished).toBe(true);
    expect(end(run(), T0 + s(10)).finished).toBeFalsy();
  });
});

describe('dropping out and coming back', () => {
  it('keeps the tiles in the order they were', () => {
    const three = run([1, 2, 3].map((personId) => ({ personId, runKey: `r${personId}` })));
    const back1 = addPerson(removePerson(three, 1, AT_STEP_1), { personId: 1, runKey: 'r1' }, AT_STEP_1 + s(5));
    expect(back1.people.map((p) => p.personId)).toEqual([1, 2, 3]);
    expect(back1.people[0].to).toBeNull();
  });
});

describe('roundsDone', () => {
  const steps = [
    { baseIndex: 0 },
    { baseIndex: 1, round: 1 },
    { baseIndex: 1, round: 2 },
    { baseIndex: 1, round: 3 },
  ];
  const did = { seconds: 40, skipped: false };
  const skipped = { seconds: null, skipped: true };

  it('counts the rounds really done: a skipped one never does', () => {
    const run = { steps, results: { 0: { 7: did }, 1: { 7: did }, 2: { 7: skipped } } };
    expect(roundsDone(run, 0)).toEqual({ done: 1, of: 1 });
    expect(roundsDone(run, 1)).toEqual({ done: 1, of: 3 });
    expect(wasSkipped(run, 2)).toBe(true);
    expect(wasSkipped(run, 1)).toBe(false);
    expect(wasSkipped(run, 3)).toBe(false); // not reached yet
  });

  it('counts a family\u2019s round once anyone did it', () => {
    const run = { steps, results: { 1: { 7: skipped, 8: did } } };
    expect(roundsDone(run, 1)).toEqual({ done: 1, of: 3 });
    expect(wasSkipped(run, 1)).toBe(false);
  });

  it('takes a round off while Back has it open, and gives it back when it is left as a skip', () => {
    const now = 1_000_000;
    const loop = [1, 2].map((round) => ({ baseIndex: 0, section: 'main', round, stepMode: 'until_done', targets: {} }));
    let run = createRun({ key: 'k', routineId: 1, steps: loop, rounds: 2, people: [{ personId: 7, runKey: 'k7' }], now });
    run = done(skip(run, now + 1_000), now + 40_000);
    expect(roundsDone(run, 0)).toEqual({ done: 1, of: 2 });
    run = back(run, now + 41_000);
    expect(roundsDone(run, 0)).toEqual({ done: 0, of: 2 });
    run = skip(run, now + 42_000);
    expect(roundsDone(run, 0)).toEqual({ done: 1, of: 2 });
  });
});
