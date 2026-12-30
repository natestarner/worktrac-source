import { afterEach, describe, expect, it } from 'vitest';
import { Play } from '../../lib/motion';
import { huddleIn } from './huddleMotion';

// Nate, 2026-12-30: "The welcome feels to jerky", then "I don't like the turning". So each circle goes straight to its
// place, on one curve that never stops on the way.

const SVG = 'http://www.w3.org/2000/svg';
const at = (left, top, width) => () => ({ left, top, width, height: width });

function mark() {
  const host = document.createElement('span');
  host.getBoundingClientRect = at(0, 0, 64);
  Object.defineProperty(host, 'offsetWidth', { value: 64 });
  const svg = document.createElementNS(SVG, 'svg');
  svg.getBoundingClientRect = at(16, 16, 32);
  Object.defineProperty(svg, 'viewBox', { value: { baseVal: { width: 32 } } });
  [[18, 18, 7], [34, 17, 5], [17, 35, 4], [35, 36, 3]].forEach(([x, y, r]) => {
    const circle = document.createElementNS(SVG, 'circle');
    circle.setAttribute('r', r);
    circle.getBoundingClientRect = at(x, y, 2 * r);
    svg.append(circle);
  });
  host.append(svg);
  return svg;
}

const real = Element.prototype.animate;
afterEach(() => { Element.prototype.animate = real; });

describe('the Huddle mark coming together', () => {
  it('brings each circle straight in, without turning or stopping', () => {
    const paths = [];
    Element.prototype.animate = (frames) => {
      paths.push(frames.map((f) => f.transform.match(/translate\((-?[\d.]+)px,(-?[\d.]+)px\)/).slice(1).map(Number)));
      return { cancel() {} };
    };
    const play = new Play();
    huddleIn(play, mark());
    expect(paths).toHaveLength(4);
    for (const path of paths) {
      const [x0, y0] = path[0];
      const far = Math.hypot(x0, y0);
      expect(far).toBeGreaterThan(5);
      // Always on the line it set out on...
      for (const [x, y] of path) expect(Math.abs(x * y0 - y * x0) / far).toBeLessThan(0.02);
      // ...always closer, and home at the end.
      const left = path.map(([x, y]) => Math.hypot(x, y));
      for (let i = 2; i < left.length - 6; i++) expect(left[i]).toBeLessThan(left[i - 1]);
      expect(left.at(-1)).toBe(0);
    }
    play.stop();
  });
});
