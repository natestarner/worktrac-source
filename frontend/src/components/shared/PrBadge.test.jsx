import { describe, expect, it } from 'vitest';
import { prEntryBadgeTitle, recordGlyph, recordLegendEntries } from './PrBadge';

// The badge that leads an exercise's name (History, This workout) has no number beside it, so
// its hover title has to say what it marks on its own.
describe('prEntryBadgeTitle', () => {
  it('says a session record is the most in one workout', () => {
    expect(prEntryBadgeTitle('sessionVolume')).toBe('Personal record: most volume in one workout');
  });

  it('falls back to the set badge title for a set record or an unknown type', () => {
    expect(prEntryBadgeTitle('heaviest')).toBe('Personal record: top weight');
    expect(prEntryBadgeTitle('no-such-measure')).toMatch(/^Personal record/);
  });
});

describe('recordGlyph', () => {
  it('draws a hold with the clock, and a loaded or bodyweight set with the trophy', () => {
    expect(recordGlyph('est1rm', { durationSeconds: 60, weight: 0, reps: 0 })).toBe('longestTime');
    expect(recordGlyph('est1rm', { durationSeconds: 60, weight: 25, reps: 0 })).toBe('longestTime');
    expect(recordGlyph('est1rm', { weight: 155, reps: 5 })).toBe('est1rm');
    expect(recordGlyph('est1rm', { weight: 0, reps: 12 })).toBe('est1rm');
  });

  // Only the est.-1RM record changes shape: a weighted hold's top weight stays the chevrons.
  it('leaves every other record its own glyph, and falls back to the trophy for an unknown one', () => {
    expect(recordGlyph('heaviest', { durationSeconds: 60, weight: 25 })).toBe('heaviest');
    expect(recordGlyph('sessionVolume')).toBe('sessionVolume');
    expect(recordGlyph('est1rm')).toBe('est1rm');
    expect(recordGlyph('no-such-measure')).toBe('est1rm');
  });
});

describe('recordLegendEntries', () => {
  it('lists each shape once, Longest time beside Est. 1RM', () => {
    expect(recordLegendEntries()).toEqual([
      { glyph: 'heaviest', label: 'Top weight' },
      { glyph: 'est1rm', label: 'Est. 1RM' },
      { glyph: 'longestTime', label: 'Longest time' },
      { glyph: 'longestDistance', label: 'Longest distance' },
      { glyph: 'bestPace', label: 'Best pace' },
      { glyph: 'sessionVolume', label: 'Volume' },
    ]);
  });
});
