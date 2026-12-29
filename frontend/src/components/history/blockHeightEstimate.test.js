import { describe, expect, it } from 'vitest';
import { DEFAULT_ROW_WIDTH, GROUP_LABEL_PX, NEXT_LABEL_PX, PROGRAM_LINE_PX, estimatedSessionBlockHeight, pillsPerRow } from './blockHeightEstimate';

const sets = (n) => Array.from({ length: n }, (_, i) => ({ id: i }));
const NOTE = 'Felt strong, pause reps next week';

// Real heights of History blocks at iPhone 15 width (a 255px pill row), each block forced to draw. The
// estimate must stay within 2px of every one: in Safari the difference is how far the page moves when
// the block is first drawn. `tags` marks an exercise showing a line of tags, `labels` the number of
// labelled groups. Re-measured in Chromium 2026-12-23 for the date-headed card, except the two
// unlabelled blocks: those are the 2026-12-21 WebKit heights plus the 17.5px the new head adds.
// Each exercise's picture (2026-12-26) adds 13.5px, measured in Chromium on 25 blocks, to every height.
// Only blocks whose pills wrapped as a typical pill would (3 to a row) are listed: the seed's
// "137.5lb×8" pills are wider, which a count of sets can't express.
const MEASURED = [
  // A routine, then "Also in this workout". Its first exercise's wide pills wrapped, as four usual ones do.
  { labels: 2, entries: [{ sets: sets(4), tags: true }, { sets: sets(1), tags: true }, { sets: sets(2) }, { sets: sets(1) }], height: 612.5 },
  { labels: 1, entries: [{ sets: sets(1), tags: true }], height: 229 },
  { labels: 1, entries: [{ sets: sets(1), tags: true }, { sets: sets(1) }, { sets: sets(1) }], height: 422 },
  { labels: 1, entries: [{ sets: sets(1), tags: true }, { sets: sets(1) }, { sets: sets(1), tags: true }], height: 450.5 },
  { labels: 1, entries: [{ sets: sets(1) }, { sets: sets(1) }, { sets: sets(1) }, { sets: sets(1) }, { sets: sets(1) }], height: 586.5 },
  {
    labels: 0,
    entries: [
      { sets: sets(3), note: NOTE, tags: true },
      { sets: sets(3), tags: true },
      { sets: sets(3), tags: true },
      { sets: sets(1), tags: true },
      { sets: sets(3), tags: true },
      { sets: sets(2), tags: true },
    ],
    height: 846.25,
  },
  {
    labels: 0,
    entries: [
      { sets: sets(3), tags: true },
      { sets: sets(3), tags: true },
      { sets: sets(3), tags: true },
      { sets: sets(1), tags: true },
      { sets: sets(5), tags: true },
      { sets: sets(4), tags: true },
    ],
    height: 885.5,
  },
];

describe('estimatedSessionBlockHeight', () => {
  it.each(MEASURED)('is within 2px of a measured block ($height px)', ({ labels, entries, height }) => {
    const estimate = estimatedSessionBlockHeight(entries, DEFAULT_ROW_WIDTH, (entry) => !!entry.tags, labels);
    expect(Math.abs(estimate - height)).toBeLessThanOrEqual(2);
  });

  it('counts each labelled group', () => {
    const entries = [{ exerciseId: 1, sets: sets(3) }];
    const at = (labels) => estimatedSessionBlockHeight(entries, DEFAULT_ROW_WIDTH, () => false, labels);
    expect(Math.abs(at(1) - at(0) - GROUP_LABEL_PX)).toBeLessThanOrEqual(1);
    expect(Math.abs(at(2) - at(1) - NEXT_LABEL_PX)).toBeLessThanOrEqual(1);
  });

  it('counts the line naming the program a routine was done in', () => {
    const entries = [{ exerciseId: 1, sets: sets(3) }];
    const at = (programs) => estimatedSessionBlockHeight(entries, DEFAULT_ROW_WIDTH, () => false, 2, programs);
    expect(at(1) - at(0)).toBe(PROGRAM_LINE_PX);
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
