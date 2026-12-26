import { describe, expect, it } from 'vitest';
import { RECORD_BADGES_HELP } from './historyHelp';
import { recordLegendEntries } from '../shared/PrBadge';

describe('RECORD_BADGES_HELP', () => {
  // Longest time included: a hold's record is a clock. The sheet is the only place a shape gets its name,
  // so it has to have every one.
  it('explains every shape a badge can take, by its own name', () => {
    const names = RECORD_BADGES_HELP.lines.map((line) => line.name);
    for (const { label } of recordLegendEntries()) {
      expect(names).toContain(label);
    }
  });

  it('is named by the words on screen, and links on to the handbook section', () => {
    expect(RECORD_BADGES_HELP.label).toBe('What the record badges mean');
    // Section ids are API (user-facing-help.md); "history" is one of them.
    expect(RECORD_BADGES_HELP.more.to).toBe('/app/help#history');
  });
});
