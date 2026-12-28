import { describe, expect, it } from 'vitest';
import { clampFraming, framingFor, framingStyle, looksSoft, movedBy, roomToMove, zoomedBy } from './coverPhoto';

const ALL = { x: 0.2, y: 0.8, zoom: 1.5 };
const percent = (style) => Object.fromEntries(Object.entries(style).map(([k, v]) => [k, Math.round(parseFloat(v))]));

describe('framingFor', () => {
  // Nate, December 28: framed once, "in a way that would make it easy to change to multiple different framings".
  it("is a place's own framing where one is saved, and the one framing everywhere else", () => {
    const cover = { framings: { ALL, SQUARE: { x: 0.5, y: 0.1, zoom: 2 }, SOMETHING_NEW: { x: 0, y: 0, zoom: 3 } } };
    expect(framingFor(cover, 'SQUARE')).toEqual({ x: 0.5, y: 0.1, zoom: 2 });
    expect(framingFor(cover, 'CARD')).toEqual(ALL);
    expect(framingFor(cover)).toEqual(ALL);
  });

  it('is the middle of a photo with none', () => {
    expect(framingFor({ framings: {} })).toEqual({ x: 0.5, y: 0.5, zoom: 1 });
    expect(framingFor(null)).toEqual({ x: 0.5, y: 0.5, zoom: 1 });
  });
});

describe('framingStyle', () => {
  it('fills the shape exactly with a photo of the same shape', () => {
    expect(percent(framingStyle({ x: 0.5, y: 0.5, zoom: 1 }, 16 / 9))).toEqual({ width: 100, height: 100, left: 0, top: 0 });
  });

  it('puts the chosen point in the middle, as far as the photo reaches', () => {
    // A tall photo from a phone: full width, and 2.37 times as high as the shape.
    const tall = 3 / 4;
    expect(percent(framingStyle({ x: 0.5, y: 0.5, zoom: 1 }, tall))).toEqual({ width: 100, height: 237, left: 0, top: -69 });
    expect(percent(framingStyle({ x: 0.5, y: 0, zoom: 1 }, tall)).top).toBe(0);
    expect(percent(framingStyle({ x: 0.5, y: 1, zoom: 1 }, tall)).top).toBe(-137);
  });

  it.each([0.5, 0.75, 1, 16 / 9, 3])('never leaves an edge empty (photo %s, any framing, any shape)', (photo) => {
    for (const shape of [16 / 9, 1, 0.8]) {
      for (const framing of [{ x: 0, y: 0, zoom: 1 }, { x: 1, y: 1, zoom: 2 }, { x: 0.3, y: 0.9, zoom: 9 }, { x: 0.5, y: 0.5, zoom: 0 }]) {
        const s = Object.fromEntries(Object.entries(framingStyle(framing, photo, shape)).map(([k, v]) => [k, parseFloat(v)]));
        expect(s.left).toBeLessThanOrEqual(0.01);
        expect(s.top).toBeLessThanOrEqual(0.01);
        expect(s.left + s.width).toBeGreaterThanOrEqual(99.99);
        expect(s.top + s.height).toBeGreaterThanOrEqual(99.99);
        // Never stretched.
        expect((s.width / s.height) * shape).toBeCloseTo(photo, 3);
      }
    }
  });
});

describe('moving it', () => {
  it('follows the finger, and stops at the edge of the photo', () => {
    const start = { x: 0.5, y: 0.5, zoom: 2 };
    // A quarter of the shape is an eighth of a photo drawn twice its size.
    expect(movedBy(start, 0.25, 0, 16 / 9)).toEqual({ x: 0.375, y: 0.5, zoom: 2 });
    expect(movedBy(start, 5, -5, 16 / 9)).toEqual({ x: 0.25, y: 0.75, zoom: 2 });
  });

  it('zooms about the fingers: what is under them stays there', () => {
    const start = { x: 0.5, y: 0.5, zoom: 2 };
    const corner = { x: 0.9, y: 0.2 };
    const under = (f) => [f.x + (corner.x - 0.5) / f.zoom, f.y + (corner.y - 0.5) / f.zoom];
    const next = zoomedBy(start, 1.25, corner, 16 / 9);
    expect(next.zoom).toBe(2.5);
    under(next).forEach((share, i) => expect(share).toBeCloseTo(under(start)[i], 10));
    expect(zoomedBy(start, 9, corner, 16 / 9).zoom).toBe(3);
    expect(zoomedBy(next, 0.1, corner, 16 / 9)).toEqual({ x: 0.5, y: 0.5, zoom: 1 });
  });

  it('has nowhere to go until some of the photo is outside the shape', () => {
    expect(roomToMove({ x: 0.5, y: 0.5, zoom: 1 }, 16 / 9)).toEqual({ across: false, down: false });
    expect(roomToMove({ x: 0.5, y: 0.5, zoom: 1.2 }, 16 / 9)).toEqual({ across: true, down: true });
    expect(roomToMove({ x: 0.5, y: 0.5, zoom: 1 }, 4 / 3)).toEqual({ across: false, down: true });
  });

  it('comes back inside when zoomed out', () => {
    expect(clampFraming({ x: 0.1, y: 0.9, zoom: 1 }, 16 / 9)).toEqual({ x: 0.5, y: 0.5, zoom: 1 });
  });
});

it('says when it is zoomed in too far to look sharp', () => {
  expect(looksSoft(1, 2000, 1125)).toBe(false);
  expect(looksSoft(3, 2000, 1125)).toBe(true);
});
