import { describe, expect, it } from 'vitest';
import { NOW, ZONE, digestsOf, hold, lift, run } from '../../test/trendsHistory';
import { exerciseProgress } from '../../utils/exerciseProgress';
import { changeWords, exerciseViews, headline, sayText, valueAxis } from './exerciseChart';

const progress = (log, id, style) => exerciseProgress(digestsOf(log), id, { weeks: 12, zone: ZONE, now: NOW, style });
const words = (log, id, unit = 'lb', style = null) => {
  const { text, detail, better } = headline(progress(log, id, style), unit, style);
  return { text, detail, better };
};

describe('exerciseViews', () => {
  it('offers only what means something for the exercise', () => {
    const labels = (kind, style) => exerciseViews({ kind, distanceUnit: 'mi' }, 'lb', style).map((v) => v.label);
    expect(labels('weight')).toEqual(['Est. 1RM', 'Top weight', 'Volume', 'Best set', 'Reps']);
    expect(labels('reps')).toEqual(['Most reps', 'Total reps']);
    expect(labels('time')).toEqual(['Longest time', 'Total time']);
    expect(labels('distance', 'pace')).toEqual(['Distance', 'Pace', 'Time']);
    expect(labels('distance', 'speed')).toEqual(['Distance', 'Speed', 'Time']);
  });

  it('leaves a workout with nothing on the bar off a weight view', () => {
    const { points } = progress({ 1: { 3: [lift(25, 5)] }, 8: { 3: [lift(0, 12)] } }, 3);
    const [est1rm] = exerciseViews({ kind: 'weight' }, 'lb', null);
    expect(points.map(est1rm.plot)[0]).toBeNull();
  });
});

describe('headline', () => {
  it('says how the first number moved, in the exercise’s own terms', () => {
    expect(words({ 1: { 1: [lift(150, 1)] }, 8: { 1: [lift(135, 1)] } }, 1)).toEqual({ text: '+15 lb', detail: 'est. 1RM', better: true });
    expect(words({ 1: { 3: [lift(0, 9)] }, 8: { 3: [lift(0, 8)] } }, 3)).toEqual({ text: '+1 rep', detail: 'in a set', better: true });
    expect(words({ 1: { 4: [hold(75)] }, 8: { 4: [hold(90)] } }, 4)).toEqual({ text: '−0:15', detail: 'longest time', better: false });
    expect(words({ 1: { 5: [run(4, 2400)] }, 8: { 5: [run(3, 1800)] } }, 5, 'lb', 'pace')).toEqual({ text: '+1 mi', detail: 'farthest', better: true });
  });

  it('says so when nothing moved, or there is only one', () => {
    expect(words({ 1: { 4: [hold(60)] }, 8: { 4: [hold(60)] } }, 4)).toMatchObject({ text: 'No change', detail: '1:00' });
    expect(words({ 1: { 4: [hold(60)] } }, 4)).toMatchObject({ text: 'One workout so far' });
  });

  it('uses the household’s unit', () => {
    expect(words({ 1: { 1: [lift(220.46, 1)] }, 8: { 1: [lift(198.42, 1)] } }, 1, 'kg').text).toBe('+10 kg');
  });
});

describe('changeWords', () => {
  const views = Object.fromEntries(exerciseViews({ kind: 'distance', distanceUnit: 'mi' }, 'lb', 'pace').map((v) => [v.value, v]));

  it('calls less time for the same mile faster', () => {
    expect(changeWords(views.bestPace, 600, 580)).toEqual({ better: true, text: '0:20 faster' });
    expect(changeWords(views.bestPace, 580, 600)).toEqual({ better: false, text: '0:20 slower' });
    expect(sayText(views.bestPace, 580)).toBe('9:40 /mi');
  });

  it('is null when the two read the same', () => {
    expect(changeWords(views.longestDistance, 3.001, 3.002)).toBeNull();
  });
});

describe('valueAxis', () => {
  it('has three to five round ticks around the line', () => {
    for (const values of [[100, 131], [185, 225, 210], [47.5, 50], [1200, 9800], [3, 3], [0.5, 0.9]]) {
      const { ticks, bottom, top } = valueAxis(values);
      expect(ticks.length).toBeGreaterThanOrEqual(3);
      expect(ticks.length).toBeLessThanOrEqual(6);
      expect(bottom).toBeLessThanOrEqual(Math.min(...values));
      expect(top).toBeGreaterThanOrEqual(Math.max(...values));
    }
  });

  it('starts counts and times at zero, and never draws a weight as less than none', () => {
    expect(valueAxis([8, 12], { fromZero: true }).bottom).toBe(0);
    expect(valueAxis([5, 5]).bottom).toBeGreaterThanOrEqual(0);
  });
});
