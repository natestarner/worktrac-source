import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { historyDigests } from './statsFromHistory';
import { workoutHeadline, workoutRecords } from './workoutHeadline';

// Every case builds a History, folds it with the SAME historyDigests the PRs board and Trends use,
// and asks for the headline of its newest workout (id 99, "today", Wednesday 14 Oct 2026). The
// fold is proven against the server elsewhere; these pin only which true thing gets said.
const NOW = Date.parse('2026-10-14T18:00:00Z');

// The words leave the year off only within this year, so today is pinned.
beforeEach(() => vi.useFakeTimers({ toFake: ['Date'], now: NOW }));
afterEach(() => vi.useRealTimers());
const OPTS = { workoutId: 99, ready: true, zone: 'UTC', now: NOW };

let nextId = 1;
function workout(day, lifts, id = nextId++) {
  return {
    id,
    startedAt: `${day}T12:00:00Z`,
    endedAt: null,
    manual: false,
    entries: lifts.map(([exerciseId, exerciseName, weight, reps]) => ({
      exerciseId,
      exerciseName,
      note: null,
      sets: [{ weight, reps, durationSeconds: null, unit: 'lb' }],
    })),
  };
}
const today = (lifts) => workout('2026-10-14', lifts, 99);
const BENCH = (weight, reps = 5) => [1, 'Bench Press', weight, reps];
const SQUAT = (weight, reps = 5) => [2, 'Back Squat', weight, reps];

// History's order: newest first.
// The sentence alone; the emphasis is pinned separately below.
const headline = (sessions, opts = {}) => workoutHeadline(historyDigests(sessions), { ...OPTS, ...opts })?.text ?? null;

describe('workoutHeadline', () => {
  it('says nothing when History is not on this device, rather than compare against nothing', () => {
    expect(headline([today([BENCH(100)])], { ready: false })).toBeNull();
  });

  it('says nothing when the fold does not hold the workout at all', () => {
    expect(headline([workout('2026-10-13', [BENCH(100)])])).toBeNull();
  });

  it('names the starting point for the first workout ever', () => {
    expect(headline([today([BENCH(100)])])).toBe(
      'Your first workout. Everything from here is measured against today.',
    );
  });

  // On Free, History stops at the window: workouts behind it mean this is NOT the first.
  it('never calls it the first when the Free window hides earlier workouts', () => {
    expect(headline([today([BENCH(100)])], { hiddenSessions: 4 })).toBe('Your first workout this week.');
  });

  it('leads with a new best on an exercise done before', () => {
    expect(headline([today([BENCH(120)]), workout('2026-10-07', [BENCH(100)])])).toBe(
      'A new best on Bench Press.',
    );
  });

  it('counts several new bests rather than naming one', () => {
    expect(
      headline([today([BENCH(120), SQUAT(200)]), workout('2026-10-07', [BENCH(100), SQUAT(180)])]),
    ).toBe('New bests on 2 exercises.');
  });

  // A first-ever set beats nothing, so it is a baseline, not a record (the PR celebration's rule).
  it('does not count an exercise done for the first time as a new best', () => {
    expect(headline([today([BENCH(100), SQUAT(200)]), workout('2026-10-07', [BENCH(100)])])).not.toMatch(/best/);
  });

  // 130 was the best, so 120 today is no record -- but it is up on the first workout's 100.
  it('falls back to the rise since the earliest workout, dated', () => {
    expect(
      headline([today([BENCH(120)]), workout('2026-09-21', [BENCH(130)]), workout('2026-09-01', [BENCH(100)])]),
    ).toBe('Bench Press is up 20% since Sep 1.');
  });

  // Reps one day and pounds another: "Pull-up is up 133%" was 10 reps held against 23.3 lb.
  it('holds a weighted day to weighted ones, and a bodyweight day to bodyweight ones', () => {
    const PULLUP = (weight, reps) => [3, 'Pull-up', weight, reps];
    const [bodyweight, heavy] = [workout('2026-09-01', [PULLUP(0, 10)]), workout('2026-09-21', [PULLUP(25, 8)])];
    expect(headline([today([PULLUP(20, 5)]), heavy, bodyweight])).toBe('Your first workout this week.');
    expect(headline([today([PULLUP(20, 8)]), heavy, workout('2026-09-10', [PULLUP(20, 5)]), bodyweight])).toBe('Pull-up is up 9% since Sep 10.');
    expect(headline([today([PULLUP(0, 12)]), heavy, workout('2026-09-10', [PULLUP(0, 15)]), bodyweight])).toBe('Pull-up is up 20% since Sep 1.');
    expect(headline([today([PULLUP(0, 12)]), heavy, bodyweight])).toBe('A new best on Pull-up.');
  });

  // The same 5 km in 30 minutes after one in 25 is slower, not "up 20%".
  it('never calls a run with a distance up for taking longer', () => {
    const run = (day, durationSeconds, id) => {
      const w = workout(day, [[4, 'Run', 0, 0]], id);
      Object.assign(w.entries[0].sets[0], { durationSeconds, distance: 5, distanceUnit: 'km' });
      return w;
    };
    expect(headline([run('2026-10-14', 1800, 99), run('2026-09-01', 1500)])).toBe('Your first workout this week.');
  });

  it('then the most workouts in a week yet, if an earlier week was trained', () => {
    expect(
      headline([today([BENCH(100)]), workout('2026-10-12', [BENCH(100)]), workout('2026-10-07', [BENCH(100)])]),
    ).toBe('2 workouts this week, your most yet.');
  });

  it('claims no most-ever week on Free with workouts out of sight', () => {
    const sessions = [today([BENCH(100)]), workout('2026-10-12', [BENCH(100)]), workout('2026-10-07', [BENCH(100)])];
    expect(headline(sessions, { hiddenSessions: 40, windowStart: '2026-07-16T00:00:00Z' })).toBe('2 weeks in a row with a workout.');
  });

  it('then a streak of weeks', () => {
    expect(
      headline([
        today([BENCH(100)]),
        workout('2026-10-07', [BENCH(100)]),
        workout('2026-10-05', [BENCH(100)]),
      ]),
    ).toBe('2 weeks in a row with a workout.');
  });

  // Offline, the workout has no id until its sets sync: it is folded in as the live copy, with
  // LIVE_WORKOUT_ID (null) -- the case that makes computing this at the End tap necessary.
  it('reads a workout that has not synced yet, from the live copy', () => {
    const live = { id: null, startedAt: '2026-10-14T12:00:00Z', entries: today([BENCH(120)]).entries };
    const digests = historyDigests([workout('2026-10-07', [BENCH(100)])], { live });
    expect(workoutHeadline(digests, { ...OPTS, workoutId: null })?.text).toBe('A new best on Bench Press.');
  });

  // formatDateLabel answers "Yesterday" for yesterday -- a heading's capital. Dated against the real
  // clock, because that is what formatDateLabel reads.
  it('writes "since yesterday" in lowercase, mid-sentence', () => {
    const local = (offsetDays, hour) => {
      const d = new Date();
      d.setDate(d.getDate() + offsetDays);
      d.setHours(hour, 0, 0, 0);
      return d.toISOString();
    };
    const at = (startedAt, weight, id) => ({ ...workout('2026-01-01', [BENCH(weight)], id), startedAt });
    const sessions = [at(local(0, 0), 120, 99), at(local(-1, 13), 130, 2), at(local(-1, 9), 100, 1)];
    const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    expect(workoutHeadline(historyDigests(sessions), { ...OPTS, zone, now: Date.now() })?.text).toBe(
      'Bench Press is up 20% since yesterday.',
    );
  });

  it('otherwise says plainly where this one falls, and never reports a drop', () => {
    expect(headline([today([BENCH(90)]), workout('2026-09-21', [BENCH(100)])])).toBe('Your first workout this week.');
  });

  // The card lights the words that carry the news in the mark's amber. Always a piece of the
  // sentence itself, or the card would have nothing to light.
  it('names the words the card lights up, from inside the sentence', () => {
    const cases = [
      [[today([BENCH(120)]), workout('2026-10-07', [BENCH(100)])], 'Bench Press'],
      [[today([BENCH(100)])], 'Everything from here'],
      [[today([BENCH(120)]), workout('2026-09-21', [BENCH(130)]), workout('2026-09-01', [BENCH(100)])], 'up 20%'],
      [[today([BENCH(90)]), workout('2026-09-21', [BENCH(100)])], null],
    ];
    for (const [sessions, emphasis] of cases) {
      const result = workoutHeadline(historyDigests(sessions), OPTS);
      expect(result.emphasis).toBe(emphasis);
      if (emphasis) expect(result.text).toContain(emphasis);
    }
  });
});

// The routine's end sheet's record lines, and the headline's first rule: whatever the set's badge says,
// which is what the "New PR!" celebration said mid-workout. 2a's test pass found the old rule
// (exerciseTrend's comparable best, across workouts only) left Bench off the screen after Bench
// had shown "New PR!" during the run.
describe('workoutRecords', () => {
  // Several sets of one exercise in one workout: [weight, reps] or { seconds }.
  function entry(exerciseId, exerciseName, sets) {
    return {
      exerciseId,
      exerciseName,
      note: null,
      sets: sets.map((s) =>
        Array.isArray(s)
          ? { weight: s[0], reps: s[1], durationSeconds: null, unit: 'lb' }
          : { weight: 0, reps: 1, durationSeconds: s.seconds, unit: 'lb' },
      ),
    };
  }
  const session = (id, day, entries) => ({ id, startedAt: `${day}T12:00:00Z`, endedAt: null, manual: false, entries });
  const records = (sessions, opts = {}) => workoutRecords(historyDigests(sessions), { ...OPTS, ...opts });

  // 110 x 3 is a lighter est. 1RM (121) than last week's 100 x 10 (133), but the heaviest weight
  // ever lifted: the celebration calls that "New PR!", so the screen must name it.
  it('names a top-weight record that is not an est. 1RM record', () => {
    const sessions = [
      session(99, '2026-10-14', [entry(1, 'Bench Press', [[110, 3]])]),
      session(1, '2026-10-07', [entry(1, 'Bench Press', [[100, 10]])]),
    ];
    expect(records(sessions)).toEqual(['Bench Press']);
    expect(workoutHeadline(historyDigests(sessions), OPTS)?.text).toBe('A new best on Bench Press.');
  });

  // The first time an exercise is done, its first set is the baseline ("First Bench"); a later set
  // that beats it is a record, and the celebration fired for it.
  it('names a first-time exercise whose later set beat its first', () => {
    const sessions = [
      session(99, '2026-10-14', [entry(1, 'Bench Press', [[100, 5], [110, 5]])]),
      session(1, '2026-10-07', [entry(2, 'Back Squat', [[200, 5]])]),
    ];
    expect(records(sessions)).toEqual(['Bench Press']);
  });

  it('never names a first-time exercise for its first set alone', () => {
    const sessions = [
      session(99, '2026-10-14', [entry(1, 'Bench Press', [[100, 5], [90, 5]])]),
      session(1, '2026-10-07', [entry(2, 'Back Squat', [[200, 5]])]),
    ];
    expect(records(sessions)).toEqual([]);
  });

  it('names a longer hold, and leaves out an exercise that beat nothing', () => {
    const sessions = [
      session(99, '2026-10-14', [entry(3, 'Plank', [{ seconds: 45 }]), entry(1, 'Bench Press', [[90, 5]])]),
      session(1, '2026-10-07', [entry(3, 'Plank', [{ seconds: 30 }]), entry(1, 'Bench Press', [[100, 5]])]),
    ];
    expect(records(sessions)).toEqual(['Plank']);
  });

  it('reads a workout that has not synced yet, from the live copy', () => {
    const live = { id: null, startedAt: '2026-10-14T12:00:00Z', entries: [entry(1, 'Bench Press', [[110, 3]])] };
    const digests = historyDigests([session(1, '2026-10-07', [entry(1, 'Bench Press', [[100, 10]])])], { live });
    expect(workoutRecords(digests, { ...OPTS, workoutId: null })).toEqual(['Bench Press']);
  });

  it('says nothing when History is not on this device', () => {
    expect(records([session(99, '2026-10-14', [entry(1, 'Bench Press', [[100, 5], [110, 5]])])], { ready: false })).toEqual([]);
  });
});
