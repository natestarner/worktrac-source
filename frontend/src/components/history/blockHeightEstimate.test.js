import { describe, expect, it } from 'vitest';
import { DEFAULT_ROW_WIDTH, ROUTINE_LINE_PX, estimatedSessionBlockHeight, pillsPerRow } from './blockHeightEstimate';

const sets = (n) => Array.from({ length: n }, (_, i) => ({ id: i }));
const NOTE = 'Felt strong, pause reps next week';

// Real heights of History blocks measured in WebKit at iPhone 15 width (a 255px pill row), each
// block forced to draw (2026-12-21, after Duet loop 4 put each workout in one card). The estimate
// must stay within 2px of every one: in Safari the difference is how far the page moves when the
// block is first drawn. `tags` marks an exercise showing a line of tags, `routine` the routine line.
// Only blocks whose pills wrapped as a typical pill would (3 to a row) are listed: the seed's
// "137.5lb×8" pills are wider, which a count of sets can't express.
const MEASURED = [
  { routine: true, entries: [{ sets: sets(1), tags: true }], height: 183.5 },
  { routine: true, entries: [{ sets: sets(1), tags: true }, { sets: sets(1) }, { sets: sets(1) }], height: 349.5 },
  { routine: true, entries: [{ sets: sets(1), tags: true }, { sets: sets(1) }, { sets: sets(1), tags: true }], height: 378 },
  { routine: true, entries: [{ sets: sets(1) }, { sets: sets(1) }, { sets: sets(1) }, { sets: sets(1) }, { sets: sets(1) }], height: 487 },
  {
    routine: false,
    entries: [
      { sets: sets(3), note: NOTE, tags: true },
      { sets: sets(3), tags: true },
      { sets: sets(3), tags: true },
      { sets: sets(1), tags: true },
      { sets: sets(3), tags: true },
      { sets: sets(2), tags: true },
    ],
    height: 747.75,
  },
  {
    routine: false,
    entries: [
      { sets: sets(3), tags: true },
      { sets: sets(3), tags: true },
      { sets: sets(3), tags: true },
      { sets: sets(1), tags: true },
      { sets: sets(5), tags: true },
      { sets: sets(4), tags: true },
    ],
    height: 787,
  },
];

describe('estimatedSessionBlockHeight', () => {
  it.each(MEASURED)('is within 2px of a measured block ($height px)', ({ routine, entries, height }) => {
    const estimate = estimatedSessionBlockHeight(entries, DEFAULT_ROW_WIDTH, (entry) => !!entry.tags, routine);
    expect(Math.abs(estimate - height)).toBeLessThanOrEqual(2);
  });

  it("counts the routine's line above the date", () => {
    const entries = [{ exerciseId: 1, sets: sets(3) }];
    const added = estimatedSessionBlockHeight(entries, DEFAULT_ROW_WIDTH, () => false, true) - estimatedSessionBlockHeight(entries, DEFAULT_ROW_WIDTH);
    expect(Math.abs(added - ROUTINE_LINE_PX)).toBeLessThanOrEqual(1);
  });

  it('counts a line of tags', () => {
    const entries = [{ exerciseId: 1, sets: sets(3) }];
    expect(estimatedSessionBlockHeight(entries, DEFAULT_ROW_WIDTH, () => true)).toBeGreaterThan(
      estimatedSessionBlockHeight(entries, DEFAULT_ROW_WIDTH) + 20,
    );
  });

  it('fits more pills to a row on a wider screen, so the same workout is shorter', () => {
    expect(pillsPerRow(DEFAULT_ROW_WIDTH)).toBe(3);
    expect(pillsPerRow(600)).toBe(7);
    const entries = [{ sets: sets(6) }];
    expect(estimatedSessionBlockHeight(entries, 600)).toBeLessThan(estimatedSessionBlockHeight(entries, DEFAULT_ROW_WIDTH));
  });
});
