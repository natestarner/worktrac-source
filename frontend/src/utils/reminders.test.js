import { describe, expect, it } from 'vitest';
import { planOf } from './programPlan';
import { remindersFor } from './reminders';

// Sunday, December 27, 2026, 12:00 local. Monday is bit 1, Wednesday 4, Friday 16.
const NOW = new Date(2026, 11, 27, 12, 0);
const program = (mine = {}) => ({
  id: 3,
  name: 'Strong at Home',
  timesAround: 1,
  workouts: [{ id: 11, week: 1, name: 'Legs' }, { id: 12, week: 1, name: 'Push' }],
  mine: { trainingDays: 1 | 4 | 16, startedAt: NOW.toISOString(), entries: [], ...mine },
});
const person = (over = {}, theirs = program()) => ({ personId: 7, name: null, time: '07:00', program: theirs, plan: planOf(theirs), ...over });
const done = (workoutId, at) => ({ key: String(workoutId), kind: 'DONE', lap: 1, workoutId, happenedAt: at.toISOString() });

describe('remindersFor', () => {
  it('names the next workout on each training day for two weeks, at their time', () => {
    const set = remindersFor([person()], NOW);
    expect(set.map((r) => new Date(r.at).getDate())).toEqual([28, 30, 1, 4, 6, 8]);
    expect(new Date(set[0].at).getHours()).toBe(7);
    expect(set[0]).toMatchObject({ personId: 7, title: 'Today: Legs', body: 'Week 1, workout 1 of Strong at Home.' });
  });

  it('leaves today out once its time has gone, or once a workout is done', () => {
    const daily = { trainingDays: 127 };
    const dates = (p, over) => remindersFor([person(over, program(p))], NOW).map((r) => new Date(r.at).getDate())[0];
    expect(dates(daily)).toBe(28);
    expect(dates(daily, { time: '18:30' })).toBe(27);
    expect(dates({ ...daily, entries: [done(11, NOW)] }, { time: '18:30' })).toBe(28);
  });

  it('says one thing once to people doing the same workout at the same time', () => {
    const both = remindersFor([person({ name: 'Nora' }), person({ personId: 8, name: 'Sam' })], NOW);
    expect(both).toHaveLength(6);
    expect(both[0].body).toBe('Nora and Sam: Week 1, workout 1 of Strong at Home.');
    const apart = remindersFor([person({ name: 'Nora' }), person({ personId: 8, name: 'Sam', time: '08:00' })], NOW);
    expect(apart.slice(0, 2).map((r) => r.body.split(':')[0])).toEqual(['Nora', 'Sam']);
    expect(apart).toHaveLength(12);
  });

  it('is nothing without days, once finished, and never more than the phone has room for', () => {
    expect(remindersFor([person({}, program({ trainingDays: null }))], NOW)).toEqual([]);
    expect(remindersFor([person({}, program({ entries: [done(11, NOW), done(12, NOW)] }))], NOW)).toEqual([]);
    expect(remindersFor([person({}, program({ trainingDays: 127 }))], NOW)).toHaveLength(12);
  });
});
