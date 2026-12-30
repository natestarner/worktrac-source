import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { countIn, playMotion, settle } from './motion';

// jsdom has no Web Animations, which is one of the conditions: nothing should run there. The rest lend it one.
let cancelled;
const reduce = (on) => vi.stubGlobal('matchMedia', (query) => ({ matches: on && query.includes('reduce') }));
const paragraph = (text) => {
  const p = document.createElement('p');
  p.textContent = text;
  document.body.append(p);
  return p;
};

beforeEach(() => {
  cancelled = 0;
  Element.prototype.animate = vi.fn(() => ({ cancel: () => { cancelled += 1; } }));
  vi.useFakeTimers({ toFake: ['requestAnimationFrame', 'cancelAnimationFrame', 'performance'] });
  reduce(false);
});

afterEach(() => {
  settle();
  delete Element.prototype.animate;
  vi.useRealTimers();
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});

describe('a moment of motion', () => {
  it('is never set up with Reduce Motion on, or where the browser can’t draw it', () => {
    const compose = vi.fn();
    reduce(true);
    playMotion(compose)();
    reduce(false);
    delete Element.prototype.animate;
    playMotion(compose)();
    expect(compose).not.toHaveBeenCalled();
  });

  it('puts the page back as it was when it ends, when it is stopped, and when everything is told to settle', () => {
    const el = paragraph('12 workouts');
    const play = () => playMotion((p) => {
      p.move(el, [{ opacity: 0 }, { opacity: 1 }]);
      p.add(el, document.createElement('i'));
      countIn(p, el, { d: 200 });
    });
    const drawn = '<p>12 workouts</p>';

    play();
    vi.advanceTimersByTime(100);
    expect(document.body.innerHTML).not.toBe(drawn);
    vi.advanceTimersByTime(600);
    expect(document.body.innerHTML).toBe(drawn);

    play()();
    expect(document.body.innerHTML).toBe(drawn);

    play();
    settle();
    expect(document.body.innerHTML).toBe(drawn);
    expect(cancelled).toBe(3);
  });

  it('never throws: a mistake, at the start or halfway, leaves the finished page', () => {
    const el = paragraph('12');
    playMotion((p) => {
      p.add(el, document.createElement('i'));
      throw new Error('nothing to measure');
    });
    expect(el.innerHTML).toBe('12');

    playMotion((p) => {
      p.add(el, document.createElement('i'));
      p.when(50, () => { throw new Error('gone'); });
    });
    vi.advanceTimersByTime(200);
    expect(el.innerHTML).toBe('12');
  });
});

describe('a number that counts up to itself', () => {
  const midway = (text, options) => {
    const el = paragraph(text);
    playMotion((p) => countIn(p, el, { d: 200, ease: (x) => x, ...options }));
    vi.advanceTimersByTime(100);
    const shown = el.textContent;
    vi.advanceTimersByTime(400);
    expect(el.textContent).toBe(text);
    return shown;
  };

  it('keeps the words after it, its commas and its decimals', () => {
    expect(midway('12 workouts')).toMatch(/^\d+ workouts$/);
    expect(midway('1,818.6')).toMatch(/^\d{3}\.\d$/);
  });

  it('leaves alone what isn’t a plain number, and what is too small to be worth it', () => {
    expect(midway('1:12')).toBe('1:12');
    expect(midway('No sets')).toBe('No sets');
    expect(midway('1 exercise', { least: 5 })).toBe('1 exercise');
  });

  it('lets the page win when it changes the number meanwhile', () => {
    const el = paragraph('12 sets');
    playMotion((p) => countIn(p, el, { d: 200 }));
    vi.advanceTimersByTime(100);
    el.firstChild.data = '13 sets';
    vi.advanceTimersByTime(400);
    expect(el.textContent).toBe('13 sets');
  });
});
