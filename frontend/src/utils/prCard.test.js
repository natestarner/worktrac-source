import { describe, expect, it } from 'vitest';
import { gainOver, leadRecord, shownMeasure, shownVolume, withGains } from './prCard';

const lift = (weight, reps, unit = 'lb') => ({ weight, reps, unit });
const hold = (durationSeconds, weight = 0) => ({ weight, reps: 0, durationSeconds, unit: 'lb' });
const run = (distance, durationSeconds, distanceUnit = 'mi') => ({ ...hold(durationSeconds), distance, distanceUnit });

// Newest first, as the History cache is.
const history = (...workouts) =>
  workouts.map(([startedAt, ...sets], i) => ({ id: i + 1, startedAt, entries: [{ exerciseId: 7, sets }] })).reverse();

const gain = (type, next, prior, ctx) => gainOver(shownMeasure(type, next, ctx), shownMeasure(type, prior, ctx));

describe('how much a record beat the last best by', () => {
  const lb = { unit: 'lb' };

  it('reads each kind of record in its own words', () => {
    expect(gain('est1rm', lift(180, 8), lift(175, 8), lb)).toEqual({ words: '6.3 lb', short: '+6.3 lb' });
    expect(gain('heaviest', lift(180, 1), lift(175, 8), lb)).toEqual({ words: '5 lb', short: '+5 lb' });
    expect(gain('est1rm', lift(0, 12), lift(0, 11), lb)).toEqual({ words: '1 rep', short: '+1 rep' });
    expect(gain('est1rm', hold(135), hold(128), lb)).toEqual({ words: '7 seconds', short: '+0:07' });
    expect(gain('est1rm', hold(200), hold(110), lb)).toEqual({ words: '1:30', short: '+1:30' });
    expect(gainOver(shownVolume(4320, 'load', 'lb'), shownVolume(3110, 'load', 'lb'))).toEqual({ words: '1,210 lb', short: '+1,210 lb' });
    expect(gainOver(shownVolume(40, 'reps', 'lb'), shownVolume(38, 'reps', 'lb')).words).toBe('2 reps');
  });

  it('reads a faster pace as faster, and a bike by its speed', () => {
    const pace = { unit: 'lb', distanceUnit: 'mi', distanceStyle: 'pace' };
    expect(gain('bestPace', run(3, 1500), run(3, 1536), pace)).toEqual({ words: '12 seconds per mile', short: '0:12 faster' });
    expect(gain('longestDistance', run(4.3, 2000), run(3.1, 1500), pace)).toEqual({ words: '1.2 mi', short: '+1.2 mi' });
    const bike = { unit: 'lb', distanceUnit: 'mi', distanceStyle: 'speed' };
    expect(gain('bestPace', run(16, 3600), run(15.5, 3600), bike)).toEqual({ words: '0.5 mph', short: '+0.5 mph' });
  });

  it('reads less help from an assisted machine as better, and more reps when the help is the same', () => {
    const helped = (weight, reps) => ({ ...lift(weight, reps), assisted: true });
    expect(gain('est1rm', helped(40, 5), helped(60, 12), lb)).toEqual({ words: '20 lb less help', short: '20 lb less help' });
    expect(gain('est1rm', helped(0, 3), helped(20, 8), lb).words).toBe('20 lb less help');
    expect(gain('est1rm', helped(40, 8), helped(40, 5), lb).words).toBe('3 reps');
    expect(gain('est1rm', helped(0, 4), helped(0, 3), lb).words).toBe('1 rep');
    expect(gain('est1rm', helped(60, 8), helped(40, 8), lb)).toBeNull();
  });

  it('compares miles with kilometers, and pounds with kilograms, in what is on screen', () => {
    const ctx = { unit: 'kg', distanceUnit: 'km', distanceStyle: 'pace' };
    expect(gain('longestDistance', run(10, 3000, 'km'), run(5, 2700, 'mi'), ctx).words).toBe('1.95 km');
    expect(gain('heaviest', lift(105, 5, 'kg'), lift(220.46, 5, 'lb'), ctx).words).toBe('5 kg');
  });

  // The card leaves the line out rather than say something untrue.
  it('says nothing when the old best is unknown, another kind of number, or equal once rounded', () => {
    expect(gain('est1rm', lift(180, 8), null, lb)).toBeNull();
    expect(gain('est1rm', lift(10, 5), lift(0, 12), lb)).toBeNull(); // the first loaded pull-up
    expect(gain('est1rm', lift(100, 8), lift(95, 10), lb)).toBeNull(); // 126.7 both: a tie the heavier load took
    expect(gain('heaviest', lift(10, 5), lift(0, 12), lb)).toBeNull();
  });
});

describe('the lead record', () => {
  it('is the estimate when there is one, else the first in celebration order', () => {
    expect(leadRecord([{ type: 'heaviest' }, { type: 'est1rm' }, { type: 'sessionVolume' }]).type).toBe('est1rm');
    expect(leadRecord([{ type: 'longestDistance' }, { type: 'bestPace' }]).type).toBe('longestDistance');
  });
});

describe('your climb', () => {
  const rows = (type = 'est1rm') => [{ type, valueText: '', caption: '' }];
  const climbOf = ({ set, sets = [set], type, past = false, startedAt = '2026-06-01T10:00:00Z', history: h, sessionId = null, volumeAfter, ...rest }) =>
    withGains(rows(type), {
      set, unit: 'lb', volumeKind: 'load', volumeAfter, priors: {}, history: h, exerciseId: 7, current: { sets, startedAt, past, sessionId }, ...rest,
    }).climb;

  const THREE = history(
    ['2026-01-01T10:00:00Z', lift(95, 5), lift(135, 5)],
    ['2026-02-01T10:00:00Z', lift(130, 5)],
    ['2026-03-01T10:00:00Z', lift(155, 5)],
  );

  it('is one point per workout that raised the best, ending on the set just logged', () => {
    const climb = climbOf({ set: lift(185, 5), history: THREE });
    expect(climb.points.map((p) => p.label)).toEqual(['157.5 lb', '180.8 lb', '215.8 lb']);
    expect(climb.points.map((p) => p.bare)).toEqual(['157.5', '180.8', '215.8']);
    expect(climb.gain.short).toBe('+58.3 lb');
    // 135 after 95 in the first workout, then 155, then today. 95 beat nothing.
    expect(climb.prs).toBe(3);
  });

  it('needs two earlier bests: one is not a climb', () => {
    expect(climbOf({ set: lift(185, 5), history: THREE.slice(1) })).toBeNull();
    expect(climbOf({ set: lift(185, 5), history: [] })).toBeNull();
    expect(climbOf({ set: lift(185, 5), history: undefined })).toBeNull();
  });

  it('counts the workout on screen once, whether or not History already holds it', () => {
    const live = { id: 99, startedAt: '2026-06-01T10:00:00Z', entries: [{ exerciseId: 7, sets: [lift(170, 5)] }] };
    const climb = climbOf({ set: lift(185, 5), sets: [lift(170, 5), lift(185, 5)], history: [live, ...THREE], sessionId: 99 });
    expect(climb.points).toHaveLength(3);
    // With no id yet (offline) it is told by its start.
    expect(climbOf({ set: lift(185, 5), history: [live, ...THREE] }).points).toHaveLength(3);
  });

  it('stops at a past workout, and says so', () => {
    const climb = climbOf({ set: lift(185, 5), past: true, startedAt: '2026-03-10T10:00:00Z', history: [
      { id: 50, startedAt: '2026-05-01T10:00:00Z', entries: [{ exerciseId: 7, sets: [lift(180, 5)] }] }, ...THREE] });
    expect(climb).toMatchObject({ past: true });
    expect(climb.points.at(-1)).toMatchObject({ startedAt: '2026-03-10T10:00:00Z', label: '215.8 lb' });
  });

  it('leaves out sets of another kind, and those that rank for nothing', () => {
    const mixed = history(
      ['2026-01-01T10:00:00Z', lift(0, 12)],
      ['2026-02-01T10:00:00Z', lift(10, 5)],
      ['2026-03-01T10:00:00Z', lift(500, 0)],
      ['2026-04-01T10:00:00Z', lift(20, 5)],
    );
    expect(climbOf({ set: lift(30, 5), history: mixed }).points.map((p) => p.label)).toEqual(['11.7 lb', '23.3 lb', '35 lb']);
  });

  it('climbs in a workout’s total, a hold’s time and a run’s pace alike', () => {
    expect(climbOf({ type: 'sessionVolume', set: lift(100, 20), history: history(
      ['2026-01-01T10:00:00Z', lift(100, 5)], ['2026-02-01T10:00:00Z', lift(100, 5), lift(100, 5)]) }).points.map((p) => p.label),
    ).toEqual(['500 lb', '1,000 lb', '2,000 lb']);
    expect(climbOf({ set: hold(90), history: history(
      ['2026-01-01T10:00:00Z', hold(30)], ['2026-02-01T10:00:00Z', hold(60)]) }).gain.short).toBe('+1:00');
    const paced = climbOf({ type: 'bestPace', distanceStyle: 'pace', set: run(3, 1440), history: history(
      ['2026-01-01T10:00:00Z', run(3, 1800)], ['2026-02-01T10:00:00Z', run(3, 1620)]) });
    expect(paced.points.map((p) => p.bare)).toEqual(['10:00', '9:00', '8:00']);
    expect(paced.gain.short).toBe('2:00 faster');
  });

  it('is left out, with the card kept, when History can’t be read', () => {
    const out = withGains(rows(), { set: lift(185, 5), unit: 'lb', history: 'nonsense', exerciseId: 7, current: { sets: [] }, priors: {} });
    expect(out).toEqual({ prs: rows(), climb: null, arrival: null });
  });
});

// What the card's arrival is drawn from (components/shared/prMotions.js).
describe('how the card is told to arrive', () => {
  const arrivalOf = ({ type = 'est1rm', set, sets = [set], prior, h = [], ...rest }) =>
    withGains([{ type, valueText: '', caption: '' }], {
      set, unit: 'lb', volumeKind: 'load', priors: { best: prior, heaviestLb: prior?.weight }, history: h, exerciseId: 7,
      current: { sets, startedAt: '2026-06-01T10:00:00Z', past: false, sessionId: null }, ...rest,
    }).arrival;

  it('gives the old best and the new one, and how long the old one stood', () => {
    const h = history(['2026-03-03T10:00:00Z', lift(155, 5)], ['2026-05-02T10:00:00Z', lift(150, 5)]);
    expect(arrivalOf({ type: 'heaviest', set: lift(185, 5), prior: lift(155, 5), h })).toMatchObject({ kind: 'weight', was: 155, to: 185, days: 90, lowerIsBetter: false });
  });

  it('knows a best from earlier in this workout has stood no time, and one it can’t date has no age', () => {
    const h = history(['2026-01-01T10:00:00Z', lift(155, 5)]);
    expect(arrivalOf({ set: lift(190, 5), sets: [lift(185, 5), lift(190, 5)], prior: lift(185, 5), h }).days).toBe(0);
    expect(arrivalOf({ set: lift(190, 5), prior: lift(185, 5) }).days).toBeNull();
  });

  it('has no old best when the two are different kinds of number', () => {
    expect(arrivalOf({ set: lift(10, 5), prior: lift(0, 12) }).was).toBeNull();
    expect(arrivalOf({ set: lift(180, 8), prior: null }).was).toBeNull();
  });

  it('carries a volume’s running total, set by set', () => {
    const sets = [lift(100, 5), lift(100, 5), lift(100, 6)];
    expect(arrivalOf({ type: 'sessionVolume', set: sets[2], sets, volumeAfter: 1600, priors: { volume: 1500 } }).totals).toEqual([500, 1000, 1600]);
  });
});
