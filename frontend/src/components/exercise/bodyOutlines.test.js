import { describe, it, expect } from 'vitest';
import { getMuscles } from 'js-rich-body-highlighter';
import { MIRROR_X, OUTLINES, OUTLINE_DEFINITIONS, PX2MM, outlineSides, smoothClosedPath } from './bodyOutlines';
import { MUSCLES } from '../../utils/muscles';

const BODIES = ['male', 'female'].flatMap((gender) => ['front', 'back'].map((view) => ({ gender, view })));
const onBody = (gender, view) => OUTLINES.filter((o) => o.gender === gender && o.view === view);

// Even-odd ray cast against the traced polygon (the curve runs through every point, so this is the
// outline to within the curve's bow between points).
function inside([x, y], poly) {
  let hit = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i];
    const [xj, yj] = poly[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) hit = !hit;
  }
  return hit;
}

describe('our muscle outlines', () => {
  it('each shade a drawn muscle of the vocabulary', () => {
    const drawn = new Set(MUSCLES.filter((m) => m.drawn).map((m) => m.code));
    for (const o of OUTLINES) expect(drawn.has(o.group), `${o.id} shades ${o.group}`).toBe(true);
  });

  it('have ids no library outline uses, each once', () => {
    const library = new Set(BODIES.flatMap(({ gender, view }) => getMuscles(gender, view).map((m) => m.id)));
    const ids = OUTLINES.map((o) => o.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ids) expect(library.has(id), id).toBe(false);
  });

  // A muscle drawn on one body and not the other reads as a bug the moment someone switches body.
  it('are drawn on both bodies, in the same views', () => {
    const key = (o) => `${o.group}|${o.view}`;
    const male = OUTLINES.filter((o) => o.gender === 'male').map(key).sort();
    const female = OUTLINES.filter((o) => o.gender === 'female').map(key).sort();
    expect(female).toEqual(male);
  });

  it('only take area from groups the library draws on that body', () => {
    for (const o of OUTLINES) {
      const groups = new Set(getMuscles(o.gender, o.view).map((m) => m.group));
      for (const g of o.takesFrom ?? []) expect(groups.has(g), `${o.id} takes from ${g}`).toBe(true);
    }
  });

  // A point past the midline would make the two mirrored sides cross.
  it('are traced on the left half of the body image', () => {
    for (const o of OUTLINES) {
      expect(o.points.length, o.id).toBeGreaterThanOrEqual(3);
      const cx = MIRROR_X[o.gender][o.view];
      for (const [x, y] of o.points) {
        expect(x >= 0 && x < cx && y >= 0 && y <= 2048, `${o.id} [${x}, ${y}]`).toBe(true);
      }
    }
  });

  // The cut is an even-odd clip: two of our outlines overlapping over one library outline would
  // cancel each other out where they meet, and shading both would double the overlap.
  it('do not overlap one another', () => {
    for (const { gender, view } of BODIES) {
      const shapes = onBody(gender, view).flatMap((o) => outlineSides(o).map((poly) => ({ id: o.id, poly })));
      for (const a of shapes) {
        for (const b of shapes) {
          if (a === b) continue;
          const stray = a.poly.find((p) => inside(p, b.poly));
          expect(stray, `${a.id} at ${stray} is inside ${b.id} (${gender} ${view})`).toBeUndefined();
        }
      }
    }
  });
});

describe('smoothClosedPath', () => {
  it('is one closed curve through every traced point, in the library viewBox units', () => {
    const points = [[100, 100], [200, 100], [200, 200], [100, 200]];
    const d = smoothClosedPath(points);
    const [, mx, my] = /^M([-\d.]+) ([-\d.]+)/.exec(d);
    expect(Number(mx) / PX2MM).toBeCloseTo(100, 0);
    expect(Number(my) / PX2MM).toBeCloseTo(100, 0);
    expect(d.endsWith(' Z')).toBe(true);
    expect(d.match(/C/g)).toHaveLength(points.length);
    // Every segment ends on the next traced point.
    const ends = [...d.matchAll(/C[^C]*?([-\d.]+) ([-\d.]+)(?= C| Z)/g)].map((m) => [Number(m[1]) / PX2MM, Number(m[2]) / PX2MM]);
    const expected = [...points.slice(1), points[0]];
    ends.forEach(([x, y], i) => {
      expect(x).toBeCloseTo(expected[i][0], 0);
      expect(y).toBeCloseTo(expected[i][1], 0);
    });
  });
});

describe('outlineSides', () => {
  it('mirrors the traced side across the body midline', () => {
    const o = OUTLINES[0];
    const [traced, mirrored] = outlineSides(o);
    const cx = MIRROR_X[o.gender][o.view];
    expect(traced).toBe(o.points);
    expect(mirrored).toEqual([...o.points].reverse().map(([x, y]) => [2 * cx - x, y]));
  });

  it('gives each registry entry both sides in one path', () => {
    for (const def of OUTLINE_DEFINITIONS) expect(def.d.match(/M/g), def.id).toHaveLength(2);
  });
});
