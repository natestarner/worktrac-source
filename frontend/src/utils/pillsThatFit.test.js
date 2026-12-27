import { describe, expect, it } from 'vitest';
import { pillsThatFit } from './pillsThatFit';

const box = { available: 200, gap: 4, rows: 3, moreWidth: 60 };

describe('pillsThatFit', () => {
  it('keeps every pill when they take three rows or fewer', () => {
    expect(pillsThatFit(Array(6).fill(90), box)).toBe(6);
  });

  it('leaves room for the button in the last row', () => {
    // Two to a row: six would fill the three rows, and the button takes the sixth one's place.
    expect(pillsThatFit(Array(10).fill(90), box)).toBe(5);
    // Room beside two narrower pills, so nothing gives way.
    expect(pillsThatFit(Array(10).fill(66), box)).toBe(6);
  });

  it('puts the button beside one wide pill, or gives up a row for it', () => {
    expect(pillsThatFit(Array(5).fill(130), box)).toBe(3);
    expect(pillsThatFit(Array(5).fill(190), box)).toBe(2);
  });

  it('breaks a row where the browser does, a fraction of a pixel over', () => {
    expect(pillsThatFit(Array(4).fill(98.2), box)).toBe(3);
  });

  it('always shows at least one, and shows all when nothing was measured', () => {
    expect(pillsThatFit(Array(5).fill(500), { ...box, rows: 1 })).toBe(1);
    expect(pillsThatFit(Array(12).fill(0), { ...box, available: 0 })).toBe(12);
  });
});
