import { describe, expect, it } from 'vitest';
import { prEntryBadgeTitle } from './PrBadge';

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
