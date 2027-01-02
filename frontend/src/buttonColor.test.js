import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it } from 'vitest';

// Nate, 2027-01-01: one orange for the buttons of a sheet, the darker one Save and Done have, which white words are
// easier to read on. The paler --color-accent fills only the one large button (Button's `lg`), from index.css.
it('fills no button or chip with the pale orange by hand', () => {
  const files = readdirSync('src/components', { recursive: true }).filter((f) => f.endsWith('.jsx') && !f.includes('.test.'));
  expect(files.length).toBeGreaterThan(100);
  expect(files.filter((f) => /background: [^,\n]*'var\(--color-accent\)'/.test(readFileSync(join('src/components', f), 'utf8')))).toEqual([]);
});
