import { describe, expect, it } from 'vitest';
import { NOW, ZONE, dayAgo, every, lift, hold, sessionsOf } from '../test/trendsHistory';
import { digestSessions, isoDay } from './statsFromHistory';
import { buildFamily, familyJournal, familyWeek, sinceTheyStarted, timeTogether } from './familyPage';

// Today is Saturday Dec 26 2026; the week began on Monday, five days ago (test/trendsHistory.js).
const DAD = { id: 1, name: 'Dad' };
const SAM = { id: 2, name: 'Sam' };
const LILY = { id: 3, name: 'Lily' };
const at = { zone: ZONE, now: NOW };

// A routine run as History sends it; `group` is the key shared by everyone it was started for.
const run = (group, seconds = 2400, name = 'Family Legs') => ({ routineId: 7, routineName: name, seconds, parts: null, ...(group && { groupKey: group }) });
const bench = (weight = 100, reps = 10) => ({ 1: [lift(weight, reps)] });
const feed = (person, log, runs = {}) => ({ person, digests: [digestSessions(sessionsOf(log, runs))] });
const family = (...feeds) => buildFamily(feeds, at);
// The same workout for each person, `ago` days ago, started together.
const together = (people, ago, { seconds, entries = bench } = {}) =>
  people.map((person, i) => feed(person, { [ago]: entries(person) }, { [ago]: [run(`g${ago}`, seconds?.[i] ?? 2400)] }));
// Several people's logs put together, a person at a time.
const merged = (people, days, entries = bench) =>
  people.map((person) =>
    feed(person, Object.fromEntries(days.map((ago) => [ago, entries(person, ago)])), Object.fromEntries(days.map((ago) => [ago, [run(`g${ago}`)]]))),
  );

describe('buildFamily', () => {
  it('calls it together only when the routine was started for both of them', () => {
    const { groups } = family(...together([DAD, SAM], 3));
    expect(groups).toHaveLength(1);
    expect(groups[0]).toMatchObject({ name: 'Family Legs', day: expect.any(Number) });
    expect(groups[0].members.map((m) => m.person.name)).toEqual(['Dad', 'Sam']);
  });

  it('never guesses from two people logging at the same time', () => {
    expect(family(feed(DAD, { 3: bench() }), feed(SAM, { 3: bench() })).groups).toEqual([]);
    expect(family(feed(DAD, { 3: bench() }, { 3: [run(null)] }), feed(SAM, { 3: bench() }, { 3: [run(null)] })).groups).toEqual([]);
  });

  it('leaves out a group whose other people this sign-in cannot see', () => {
    expect(family(feed(DAD, { 3: bench() }, { 3: [run('with-someone-else')] }), feed(SAM, { 3: bench() })).groups).toEqual([]);
  });

  it('stops calling it together once one of them is moved to another day, and keeps those still on it', () => {
    const [dad, sam, lily] = [DAD, SAM, LILY];
    const on = (person, ago) => feed(person, { [ago]: bench() }, { [ago]: [run('g')] });
    expect(family(on(dad, 3), on(sam, 5)).groups).toEqual([]);
    const { groups } = family(on(dad, 3), on(sam, 5), on(lily, 3));
    expect(groups.map((g) => g.members.map((m) => m.person.name))).toEqual([['Dad', 'Lily']]);
  });

  it('takes the longest anyone was in it as its length, never the sum', () => {
    expect(family(...together([DAD, SAM, LILY], 3, { seconds: [1800, 2400, 2000] })).groups[0].seconds).toBe(2400);
  });
});

// A routine started for two people with no signal: nothing has synced, so each person's workout is this
// device's copy, with no `runs`, and its waiting sets say which run they belong to (useSessionEntries).
describe('a workout together that has not synced yet', () => {
  const waiting = (weight, minutes) => ({
    ...lift(weight, 10),
    optimistic: true,
    loggedAt: new Date(NOW + minutes * 60000).toISOString(),
    routineRun: { key: `run-${weight}`, routineId: 7, routineName: 'Family Legs', startedAt: new Date(NOW).toISOString(), groupKey: 'tonight' },
  });
  const unsynced = (person, sets, id = null) => {
    const [session] = sessionsOf({ 0: { 1: sets } });
    const live = { id, startedAt: session.startedAt, entries: session.entries };
    return { person, digests: [digestSessions([live])], live: { id, runs: null } };
  };

  it('is together at once, from what each waiting set says of itself', () => {
    const { groups } = family(unsynced(DAD, [waiting(100, 5), waiting(100, 20)]), unsynced(SAM, [waiting(40, 12)]));
    expect(groups).toHaveLength(1);
    expect(groups[0]).toMatchObject({ name: 'Family Legs', seconds: 1200 });
    expect(groups[0].members.map((m) => m.person.name)).toEqual(['Dad', 'Sam']);
  });

  it('keeps the routines History already has for it when a later set is waiting', () => {
    const dad = unsynced(DAD, [lift(100, 10), { ...lift(100, 10), optimistic: true }], 55);
    dad.live.runs = [run('tonight')];
    expect(family(dad, unsynced(SAM, [waiting(40, 12)])).groups).toHaveLength(1);
  });

  it('is not together when only one of them is in it here', () => {
    expect(family(unsynced(DAD, [waiting(100, 5)]), feed(SAM, { 0: bench() })).groups).toEqual([]);
  });
});

describe('familyWeek', () => {
  const week = (feeds, options) => familyWeek(buildFamily(feeds, at), { ...at, ...options });

  it('counts each person’s workouts, and a time together once', () => {
    const [dad, sam] = together([DAD, SAM], 3);
    const result = week([feed(DAD, { 3: bench(), 1: bench() }, { 3: [run('g3')] }), sam, feed(LILY, { 12: bench() })]);
    expect(dad).toBeDefined();
    expect(result).toMatchObject({ workouts: 3, together: 1, today: 5, hasEarlier: true });
    expect(isoDay(result.start)).toBe(dayAgo(5));
    expect(result.rows.map((r) => r.person.name)).toEqual(['Dad', 'Sam', 'Lily']);
    expect(result.rows[0].days.map((d) => d.trained)).toEqual([false, false, true, false, true, false, false]);
    expect(result.rows[0].days[2].with).toEqual(['Sam']);
    expect(result.rows[2].days.every((d) => !d.trained)).toBe(true);
    expect(result.bands).toEqual([{ day: 2, rows: [0, 1] }]);
  });

  it('keeps people in the household’s order whoever trained most', () => {
    const result = week([feed(DAD, {}), feed(SAM, { 1: bench(), 2: bench(), 3: bench() })]);
    expect(result.rows.map((r) => r.person.name)).toEqual(['Dad', 'Sam']);
  });

  it('goes back a week at a time, and says when there is nothing earlier', () => {
    const feeds = [feed(DAD, { 8: bench() }), feed(SAM, { 1: bench() })];
    expect(week(feeds, { back: 1 })).toMatchObject({ workouts: 1, today: null, hasEarlier: false });
    expect(isoDay(week(feeds, { back: 1 }).start)).toBe(dayAgo(12));
    expect(week(feeds)).toMatchObject({ workouts: 1, hasEarlier: true });
  });

  it('is an empty board in a week nobody trained', () => {
    expect(week([feed(DAD, { 8: bench() }), feed(SAM, {})])).toMatchObject({ workouts: 0, together: 0, bands: [] });
  });
});

describe('timeTogether', () => {
  const time = (feeds, options) => timeTogether(buildFamily(feeds, at), { ...at, ...options });

  it('is nothing for a family that has not trained together', () => {
    expect(time([feed(DAD, { 3: bench() }), feed(SAM, { 3: bench() })])).toBeNull();
  });

  it('adds the last twelve months up, a bar a month, ending with this one', () => {
    const result = time(merged([DAD, SAM], [3, 40, 400]));
    expect(result).toMatchObject({ seconds: 4800, count: 2, weekly: false });
    expect(result.bars).toHaveLength(12);
    expect(result.bars[11]).toMatchObject({ key: '2026-12', seconds: 2400, current: true, month: 11 });
    expect(result.bars[0].key).toBe('2026-01');
    expect(result.bars.filter((b) => b.seconds > 0).map((b) => b.key)).toEqual(['2026-11', '2026-12']);
  });

  it('names the days it mostly happens on, Monday first, once there are enough to say', () => {
    // Wednesdays (3 days ago, and every week before) and Saturdays (7 days ago, and every week before).
    const days = [3, 10, 17, 24, 7, 14, 21];
    expect(time(merged([DAD, SAM], days)).usualDays).toEqual(['Wednesdays', 'Saturdays']);
    expect(time(merged([DAD, SAM], [3, 10, 17])).usualDays).toEqual([]);
    expect(time(merged([DAD, SAM], [1, 2, 3, 4, 5, 6, 7, 8])).usualDays).toEqual([]);
  });

  it('is week by week over what a Free device holds', () => {
    const windowStart = new Date(NOW - 90 * 864e5).toISOString();
    const result = time(merged([DAD, SAM], [3, 40]), { windowStart });
    expect(result).toMatchObject({ weekly: true, count: 2 });
    expect(result.bars.length).toBeGreaterThanOrEqual(13);
    expect(result.bars.at(-1)).toMatchObject({ current: true, seconds: 2400 });
    expect(result.bars.filter((b) => b.month != null).length).toBeGreaterThanOrEqual(2);
  });
});

describe('sinceTheyStarted', () => {
  const since = (...feeds) => sinceTheyStarted(buildFamily(feeds, at), { zone: ZONE });

  it('goes from where each person began to their best, not their latest', () => {
    const [line] = since(feed(DAD, { 60: bench(100), 30: bench(140), 2: bench(120) }));
    expect(line).toMatchObject({ exerciseId: 1, name: 'Bench Press', from: 100, to: 140, unit: 'lb' });
    expect(isoDay(line.since)).toBe(dayAgo(60));
  });

  it('picks the exercise they have come back to most', () => {
    const log = { 50: { 1: [lift(100, 5)], 2: [lift(50, 10)] }, 40: { 2: [lift(60, 10)] }, 30: { 2: [lift(70, 10)] }, 20: { 1: [lift(200, 5)] } };
    expect(since(feed(DAD, log))[0]).toMatchObject({ name: 'Calf Raise', from: 50, to: 70 });
  });

  it('counts reps for somebody who trains at bodyweight', () => {
    const pullUps = (reps) => ({ 3: [lift(0, reps)] });
    expect(since(feed(SAM, { 30: pullUps(3), 20: pullUps(5), 2: pullUps(8) }))[0]).toMatchObject({ name: 'Pull-up', from: 3, to: 8, unit: 'reps' });
  });

  it('has no line for anyone with nothing that went up yet, and never a hold', () => {
    expect(since(feed(DAD, { 30: bench(100), 2: bench(100) }), feed(SAM, { 2: bench(50) }), feed(LILY, { 30: { 4: [hold(30)] }, 2: { 4: [hold(90)] } }))).toEqual([]);
  });

  it('gives each person their own line, in the household’s order', () => {
    const lines = since(feed(DAD, { 30: bench(100), 2: bench(120) }), feed(SAM, { 30: bench(20), 2: bench(40) }));
    expect(lines.map((l) => [l.person.name, l.from, l.to])).toEqual([['Dad', 100, 120], ['Sam', 20, 40]]);
  });
});

describe('familyJournal', () => {
  const journal = (feeds, options) => familyJournal(buildFamily(feeds, at), { ...at, full: true, ...options });
  const types = (day) => day.rows.map((r) => r.type);

  it('shows a workout done together once, with everyone in it', () => {
    const { days } = journal(together([DAD, SAM], 3));
    expect(days).toHaveLength(1);
    expect(isoDay(days[0].day)).toBe(dayAgo(3));
    expect(types(days[0])).toEqual(['together']);
    expect(days[0].rows[0]).toMatchObject({ name: 'Family Legs', seconds: 2400, exerciseIds: [1], personId: 1 });
    expect(days[0].rows[0].people.map((p) => p.name)).toEqual(['Dad', 'Sam']);
  });

  it('gives a workout done alone its own row, newest day first', () => {
    const { days } = journal([feed(DAD, { 3: bench(), 1: bench() }), feed(SAM, { 3: bench() })]);
    expect(days.map((d) => isoDay(d.day))).toEqual([dayAgo(1), dayAgo(3)]);
    expect(days[1].rows.map((r) => [r.type, r.person.name])).toEqual([['workout', 'Dad'], ['workout', 'Sam']]);
    expect(days[0].rows[0]).toMatchObject({ type: 'workout', name: 'Workout', exercises: 1 });
  });

  it('puts a new PR under the workout it was set in, against that person’s own best only', () => {
    const { days } = journal([feed(DAD, { 10: bench(100), 3: bench(120) }), feed(SAM, { 10: bench(200), 3: bench(150) })]);
    const day = days.find((d) => isoDay(d.day) === dayAgo(3));
    expect(day.rows.map((r) => [r.type, r.person.name])).toEqual([['workout', 'Dad'], ['records', 'Dad'], ['workout', 'Sam']]);
    expect(day.rows[1].records).toEqual([expect.objectContaining({ exerciseId: 1, exerciseName: 'Bench Press', set: expect.objectContaining({ weight: 120 }) })]);
  });

  it('keeps what happened in a workout done together under its one row', () => {
    const feeds = [
      feed(DAD, { 10: bench(100), 3: bench(120) }, { 3: [run('g3')] }),
      feed(SAM, { 10: bench(50), 3: bench(50) }, { 3: [run('g3')] }),
    ];
    const day = journal(feeds).days[0];
    expect(types(day)).toEqual(['together', 'records']);
    expect(day.rows[1].person.name).toBe('Dad');
  });

  it('calls out a first time only once someone has a History to be new against', () => {
    const calves = { 1: [lift(100, 10)], 2: [lift(50, 10)] };
    const { days } = journal([feed(DAD, { 30: bench(), 20: bench(), 10: bench(), 3: calves }), feed(SAM, { 3: calves })]);
    const firsts = days[0].rows.filter((r) => r.type === 'firsts');
    expect(firsts).toHaveLength(1);
    expect(firsts[0]).toMatchObject({ person: DAD, exercises: [expect.objectContaining({ exerciseId: 2, name: 'Calf Raise' })] });
  });

  it('marks the family’s tenth workout together, counted from the first', () => {
    const days = [50, 45, 40, 35, 30, 25, 20, 15, 10, 3];
    const tenth = journal(merged([DAD, SAM], days, () => bench())).days[0];
    expect(types(tenth)).toEqual(['together', 'milestone']);
    expect(tenth.rows[1]).toMatchObject({ count: 10 });
    expect(isoDay(tenth.rows[1].since)).toBe(dayAgo(50));
  });

  it('remembers the same date a year ago, on today only', () => {
    const { days } = journal(merged([DAD, SAM], [365, 0], () => bench()));
    expect(types(days[0])).toEqual(['together', 'ago']);
    expect(days[0].rows[1]).toMatchObject({ name: 'Family Legs' });
    expect(days[0].rows[1].people.map((p) => p.name)).toEqual(['Dad', 'Sam']);
    // Two of them on their own that day is worth a line; one person's workout is theirs to find in History.
    expect(journal([feed(DAD, { 365: bench() }), feed(SAM, { 365: bench() })]).days[0].rows).toEqual([
      expect.objectContaining({ type: 'ago', name: null, people: [DAD, SAM] }),
    ]);
    expect(types(journal([feed(DAD, { 365: bench() }), feed(SAM, { 1: bench() })]).days[0])).toEqual(['workout']);
  });

  it('leaves out what a Free device cannot know: first times, counts from the start, a year ago', () => {
    const days = [50, 45, 40, 35, 30, 25, 20, 15, 10, 0];
    const calves = (person, ago) => (ago === 0 ? { 1: [lift(100, 10)], 2: [lift(50, 10)] } : bench());
    const result = journal(merged([DAD, SAM], days, calves), { full: false });
    expect(result.days.flatMap(types).filter((t) => t !== 'together')).toEqual([]);
  });

  it('shows the newest days, and says when there are earlier ones', () => {
    const log = every(1, 20, 1, () => bench());
    const result = journal([feed(DAD, log), feed(SAM, {})]);
    expect(result.days).toHaveLength(14);
    expect(result.more).toBe(true);
    expect(journal([feed(DAD, log), feed(SAM, {})], { days: 28 })).toMatchObject({ more: false });
  });
});
