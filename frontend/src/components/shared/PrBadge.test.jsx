import { describe, expect, it } from 'vitest';
import { IconClock, IconTrophy } from './icons';
import { prBadgeGlyph, prEntryBadgeTitle, recordLegendEntries } from './PrBadge';

// The badge that leads an exercise's name (History, Session exercises) has no number beside it, so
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

describe('prBadgeGlyph', () => {
  it('uses a clock for a hold and the trophy for a loaded or bodyweight set', () => {
    expect(prBadgeGlyph('est1rm', { durationSeconds: 60, weight: 0, reps: 0 })).toBe(IconClock);
    expect(prBadgeGlyph('est1rm', { durationSeconds: 60, weight: 25, reps: 0 })).toBe(IconClock);
    expect(prBadgeGlyph('est1rm', { weight: 155, reps: 5 })).toBe(IconTrophy);
    expect(prBadgeGlyph('est1rm', { weight: 0, reps: 12 })).toBe(IconTrophy);
  });

  it('lists Longest time in the key beside Est. 1RM, with the clock', () => {
    const labels = recordLegendEntries().map((entry) => entry.label);
    expect(labels).toEqual(['Top weight', 'Est. 1RM', 'Longest time', 'Volume']);
    const longest = recordLegendEntries().find((entry) => entry.key === 'longestTime');
    expect(prBadgeGlyph(longest.type, longest.set)).toBe(IconClock);
  });
});
