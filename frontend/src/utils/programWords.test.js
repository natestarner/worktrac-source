import { describe, expect, it } from 'vitest';
import { ENTRY, planOf } from './programPlan';
import { alsoInText, dayAhead, dayDone, daysMeaning, doneText, finishText, isWeekDone, monthDay, slotStateText, trainingDaysText, weekText } from './programWords';

const NOW = new Date(2026, 11, 27, 9); // a Sunday
const day = (month, date, hour = 12) => new Date(2026, month - 1, date, hour);
const MON_WED_FRI = 1 + 4 + 16;

const program = (entries, over = {}) => ({
  timesAround: 2,
  workouts: [
    { id: 11, week: 1, name: 'Legs' },
    { id: 12, week: 1, name: 'Push' },
  ],
  mine: { trainingDays: null, entries },
  ...over,
});
const done = (id, at, lap = 1) => ({ key: `${lap}:${id}`, kind: ENTRY.DONE, lap, workoutId: id, happenedAt: at.toISOString() });

// Nate, 2027-01-01: a listed routine and the program's copy of it looked the same.
it('says which program has a copy of a listed routine, and when Start is that program’s', () => {
  const at = (entries) => ({ ...program(entries), id: 3, name: 'Strong Winter', workouts: [{ id: 11, week: 1, routineId: 5, name: 'Legs' }, { id: 12, week: 1, routineId: 6, name: 'Push' }] });
  const routines = [{ id: 1 }, { id: 5, programId: 3, listedRoutineId: 1 }, { id: 6, programId: 3, listedRoutineId: 2 }];
  const says = (p, id, starts = true) => alsoInText(p, routines, { id }, () => starts);
  expect(says(at([]), 1)).toBe('Next in Strong Winter. Starts this week’s version.');
  expect(says(at([]), 1, false)).toBe('Also in Strong Winter');
  expect(says(at([]), 2)).toBe('Also in Strong Winter');
  expect(says(at([]), 9)).toBeNull();
  expect(says(null, 1)).toBeNull();
});

describe('days', () => {
  it('doesn’t count to nothing when everything was skipped', () => {
    expect(doneText({ done: 0, total: 0, finished: true })).toBe('All skipped');
    expect(doneText({ done: 0, total: 3, finished: false })).toBe('0 of 3 done');
  });

  it('names a day by how near it is', () => {
    expect([day(12, 27), day(12, 28), day(12, 30)].map((d) => dayAhead(d, NOW))).toEqual(['Today', 'Tomorrow', 'Wednesday']);
    expect(dayAhead(new Date(2027, 0, 5, 12), NOW)).toBe('January 5');
    expect(dayDone(day(12, 23).toISOString(), NOW)).toBe('Wednesday');
  });

  it('gives a date its year only when it is far enough away to need it', () => {
    expect(monthDay(new Date(2027, 1, 22), NOW)).toBe('February 22');
    expect(monthDay(new Date(2027, 11, 20), NOW)).toBe('December 20, 2027');
  });

  it('lists training days', () => {
    expect([null, MON_WED_FRI, 127].map(trainingDaysText)).toEqual([null, 'Mon, Wed, Fri', 'Every day']);
  });

  it('says what picking days means, against the program’s own week', () => {
    const first = day(12, 28);
    expect(daysMeaning(MON_WED_FRI, 30, 5, first)).toEqual({
      lead: '30 workouts, done around March 5',
      rest: 'About 10 weeks. At five days a week, 6.',
    });
    expect(daysMeaning(MON_WED_FRI, 6, 3, first).rest).toBe('About 2 weeks.');
    expect(daysMeaning(0, 30, 5, first)).toBeNull();
  });

  it('gives a finish only with training days', () => {
    const p = program([]);
    expect(finishText(p, planOf(p), NOW)).toBeNull();
    const dated = { ...p, mine: { ...p.mine, trainingDays: MON_WED_FRI } };
    expect(finishText(dated, planOf(dated), NOW)).toBe('January 4'); // Mon, Wed, Fri, Mon
  });
});

describe('a week', () => {
  it('says a workout was done early only when one before it wasn’t done by then', () => {
    const week = planOf(program([done(12, day(12, 22)), done(11, day(12, 24))])).weeks[0];
    expect(week.slots.map((s) => slotStateText(s, week, NOW))).toEqual(['Thursday', 'Tuesday, done early']);
    expect(isWeekDone(week)).toBe(true);
  });

  it('says how much is done, or which week it repeats', () => {
    const { weeks } = planOf(program([done(11, day(12, 22))]));
    expect(weeks.map(weekText)).toEqual(['1 of 2 done', 'Week 1 again']);
    const skipped = planOf(program([11, 12].map((id) => ({ ...done(id, day(12, 22)), kind: ENTRY.SKIPPED })))).weeks[0];
    expect([weekText(skipped), isWeekDone(skipped)]).toEqual(['Skipped', false]);
  });
});
