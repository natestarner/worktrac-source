import { describe, expect, it } from 'vitest';
import { PR_MOTIONS, STOOD_DAYS, countText, layersOf, motionsFor, pickMotion, repTimes } from './prMotions';

// What Nate chose (2026-12-29): "each PR type should have a different animation, and ideally multiple ones that could
// play at random", with the biggest kept for rare moments. Undoing any of it should fail here.

const card = (arrival = {}, rest = {}) => ({
  upright: true, room: 200, W: 326, H: 420, totals: [500, 900, 1300], climb: { points: [1, 2, 3] },
  arrival: { kind: 'weight', was: 185, to: 205, days: 10, ...arrival }, ...rest,
});
const names = (list) => list.map((m) => m.name);

describe('how each kind of PR arrives', () => {
  it('has two or three versions of its own for every kind, shared with no other', () => {
    const { speed, ...kinds } = PR_MOTIONS;
    expect(speed).toEqual(kinds.pace); // a bike's pace, read as a speed
    const all = Object.values(kinds).flatMap(names);
    expect(new Set(all).size).toBe(all.length);
    for (const versions of Object.values(kinds)) {
      expect(versions.length).toBeGreaterThanOrEqual(2);
      expect(versions.length).toBeLessThanOrEqual(3);
    }
  });

  it('goes by the record for a weight or a volume, and by the kind of number for the rest', () => {
    expect(motionsFor('est1rm', 'weight')).toBe(PR_MOTIONS.est1rm);
    expect(motionsFor('heaviest', 'weight')).toBe(PR_MOTIONS.heaviest);
    expect(motionsFor('sessionVolume', 'total')).toBe(PR_MOTIONS.sessionVolume);
    expect(motionsFor('est1rm', 'reps')).toBe(PR_MOTIONS.reps);
    expect(motionsFor('longestDistance', 'distance')).toBe(PR_MOTIONS.distance);
    expect(motionsFor('bestPace', 'pace')).toBe(PR_MOTIONS.pace);
  });

  it('never plays the same one twice in a row', () => {
    let last = null;
    const seen = new Set();
    for (let i = 0; i < 60; i++) {
      const { name } = pickMotion('heaviest', card());
      expect(name).not.toBe(last);
      seen.add((last = name));
    }
    expect(seen.size).toBeGreaterThan(1);
  });

  it('keeps the big one for a best that stood for months', () => {
    const usual = Object.values(PR_MOTIONS).flatMap(names);
    const { name } = pickMotion('est1rm', card({ days: STOOD_DAYS }));
    expect(usual).not.toContain(name);
    for (let i = 0; i < 20; i++) expect(usual).toContain(pickMotion('est1rm', card({ days: STOOD_DAYS - 1 })).name);
    expect(usual).toContain(pickMotion('est1rm', card({ days: null })).name);
  });

  it('only counts up when there is no old best to compare with, or the phone is on its side', () => {
    expect(pickMotion('est1rm', card({ was: null })).name).toBe('Counts up');
    expect(pickMotion('est1rm', card({ days: 90 }, { upright: false })).name).toBe('Counts up');
  });

  it('counts the reps done before quickly and the new ones slowly', () => {
    const times = repTimes(10, 12);
    expect(times).toHaveLength(12);
    expect(times).toEqual([...times].sort((a, b) => a - b));
    expect(times[11] - times[10]).toBeGreaterThan(times[5] - times[4]);
    // Fifty new reps still end in time.
    expect(repTimes(0, 50).at(-1)).toBeLessThanOrEqual(1000);
  });

  it('writes the number the way the card does while it counts, and stacks five sets at most', () => {
    expect(countText('seconds')(128)).toBe('2:08');
    expect(countText('total')(1818)).toBe('1,818');
    expect(countText('weight', 1)(202.46)).toBe('202.5');
    expect(countText('reps')(11.6)).toBe('12');
    expect(layersOf([1, 2, 3, 4, 5, 6, 7], 5)).toEqual([3, 4, 5, 6, 7]);
    expect(layersOf([1, 2], 5)).toEqual([1, 2]);
  });
});
