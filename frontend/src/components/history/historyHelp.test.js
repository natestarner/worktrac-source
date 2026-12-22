import { describe, expect, it } from 'vitest';
import { RECORD_BADGES_HELP } from './historyHelp';
import { recordLegendEntries } from '../shared/PrBadge';

describe('RECORD_BADGES_HELP', () => {
  // The key on History names each SHAPE beside it (Longest time included: a hold's record is a
  // clock); the sheet behind its "?" must explain each by the same name, or the two describe
  // different things.
  it('explains every shape the key shows, by the name the key gives it', () => {
    const text = RECORD_BADGES_HELP.lines.map((line) => line.text ?? line).join(' ');
    for (const { label } of recordLegendEntries()) {
      expect(text).toContain(`${label}:`);
    }
  });

  it('keeps the former link text as its accessible name and links on to the handbook section', () => {
    expect(RECORD_BADGES_HELP.label).toBe('How records work');
    // Section ids are API (user-facing-help.md); "history" is one of them.
    expect(RECORD_BADGES_HELP.more.to).toBe('/app/help#history');
  });
});
