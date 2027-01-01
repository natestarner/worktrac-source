import { render } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import ExerciseLine from './ExerciseLine';

const view = { tick: String, say: (n) => ({ value: String(n), unit: 'lb' }) };
function dates(...days) {
  const points = days.map((date, i) => ({ date, value: 100 + i }));
  const { container, unmount } = render(<ExerciseLine points={points} view={view} picked={0} onPick={vi.fn()} />);
  const text = [...container.querySelectorAll('.exercise-line-dates > span')].map((s) => s.textContent);
  unmount();
  return text;
}

// 2.7's end user test, NEW-F12: two weeks over New Year read "Dec 2026, Jan 2027, Jan 2027". A chart of more than a
// year still says the year, so that two Decembers can't be confused (2.5).
it('names days, and the year only on a chart long enough to need it', () => {
  expect(dates('2026-12-24', '2026-12-31', '2027-01-01')).toEqual(['Dec 24', 'Dec 31', 'Jan 1']);
  expect(dates('2024-12-24', '2025-12-31', '2026-12-31')).toEqual(['Dec 2024', 'Dec 2025', 'Dec 2026']);
});
