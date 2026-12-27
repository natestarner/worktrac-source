import { describe, expect, it } from 'vitest';
import { chartSpans, inUnit, weightText, within, withWrites } from './bodyWeight';

const at = (date, weight = 180, unit = 'lb') => ({ date, weight, unit });

describe('weights still waiting to sync', () => {
  const list = [at('2026-12-20', 183), at('2026-12-06', 184)];

  it('are added, changed and removed, in the order they were made', () => {
    expect(withWrites(list, [at('2026-12-27', 182), at('2026-12-13', 183.5), at('2026-12-20', 182.5)]).map((e) => [e.date, e.weight])).toEqual([
      ['2026-12-27', 182],
      ['2026-12-20', 182.5],
      ['2026-12-13', 183.5],
      ['2026-12-06', 184],
    ]);
    expect(withWrites(list, [{ date: '2026-12-20', weight: null }, { date: '2026-12-20', weight: 181, unit: 'lb' }])[0].weight).toBe(181);
    expect(withWrites(list, [at('2026-12-20', 181), { date: '2026-12-20', weight: null }])).toEqual([list[1]]);
  });

  it('leave the list itself alone when there are none', () => {
    expect(withWrites(list, [])).toBe(list);
  });
});

it('reads as entered in its own unit, and to a tenth in the other', () => {
  expect(inUnit(at('2026-12-20', '182.45'), 'lb')).toBe(182.45);
  expect(inUnit(at('2026-12-20', 82.7, 'kg'), 'lb')).toBe(182.3);
  expect(inUnit(at('2026-12-20', 182.4), 'kg')).toBe(82.7);
  expect([180, 182.4, 182.45].map(weightText)).toEqual(['180.0', '182.4', '182.45']);
});

it('offers a longer chart only once there is more to see', () => {
  const today = '2026-12-27';
  const spans = (oldest) => chartSpans([at(today), at(oldest)], today).map((s) => s.value);
  expect(spans('2026-10-01')).toEqual(['3']);
  expect(spans('2026-09-26')).toEqual(['3', '12']);
  expect(spans('2025-12-26')).toEqual(['3', '12', 'all']);
  expect(within([at(today), at('2026-09-26')], '3', today)).toHaveLength(1);
  expect(within([at(today), at('2020-01-01')], 'all', today)).toHaveLength(2);
});
