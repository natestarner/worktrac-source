import { act, render, screen } from '@testing-library/react';
import { useRef } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { useSideScroll } from './useSideScroll';

let measure;
beforeEach(() => {
  vi.stubGlobal('ResizeObserver', class { constructor(cb) { measure = cb; } observe() {} disconnect() {} });
});
afterEach(() => vi.unstubAllGlobals());

const size = { clientWidth: 0, scrollWidth: 0 };
function Row() {
  const ref = useRef(null);
  const scroll = useSideScroll(ref, 3);
  const take = (el) => {
    ref.current = el;
    if (!el) return;
    for (const key of ['clientWidth', 'scrollWidth']) Object.defineProperty(el, key, { configurable: true, get: () => size[key] });
  };
  return <div ref={take} data-testid="row">{scroll.right ? 'more' : 'all in view'}</div>;
}

// The Log page is hidden under the exercise search. Read as "it all fits", the arrows went and came back a frame
// late, and Cancel left the page 21px off.
it('keeps what it knew while the row is hidden', () => {
  Object.assign(size, { clientWidth: 300, scrollWidth: 900 });
  render(<Row />);
  expect(screen.getByTestId('row')).toHaveTextContent('more');
  Object.assign(size, { clientWidth: 0, scrollWidth: 0 });
  act(() => measure());
  expect(screen.getByTestId('row')).toHaveTextContent('more');
  Object.assign(size, { clientWidth: 900, scrollWidth: 900 });
  act(() => measure());
  expect(screen.getByTestId('row')).toHaveTextContent('all in view');
});
