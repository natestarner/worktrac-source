import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import CappedSetPills from './CappedSetPills';

const lifts = (...reps) => reps.map((count, i) => ({ id: i + 1, weight: 135, reps: count, unit: 'lb' }));

// jsdom lays nothing out, so the row's width and each pill's are stated here: two pills to a row at 200.
let rowWidth = 200;
let onResize = [];
function layOut() {
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function rect() {
    return { width: this.classList.contains('set-pill-row') ? rowWidth : this.classList.contains('set-pill--more') ? 60 : 90 };
  });
  vi.stubGlobal('ResizeObserver', class {
    constructor(callback) { onResize.push(callback); }
    observe() {}
    disconnect() {}
  });
}
const shown = () => [...document.querySelectorAll('.set-pill:not(.set-pill--beyond):not(.set-pill--more)')].map((el) => el.textContent);

describe('CappedSetPills', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    rowWidth = 200;
    onResize = [];
  });

  it('shows three rows and says how many sets are left', () => {
    layOut();
    render(<CappedSetPills sets={lifts(10, 9, 8, 7, 6, 5, 4, 3, 2, 1)} />);
    expect(shown()).toEqual(['135lb×10', '135lb×9', '135lb×8', '135lb×7', '135lb×6']);

    const more = screen.getByRole('button', { name: '+5 more sets' });
    expect(more).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(more);
    expect(shown()).toHaveLength(10);

    // The same button closes it, so a keyboard keeps its place.
    fireEvent.click(screen.getByRole('button', { name: 'Less: sets' }));
    expect(shown()).toHaveLength(5);
  });

  it('has no button when three rows are enough, and none where nothing can be measured', () => {
    layOut();
    const { unmount } = render(<CappedSetPills sets={lifts(10, 9, 8, 7, 6, 5)} />);
    expect(shown()).toHaveLength(6);
    expect(screen.queryByRole('button')).toBeNull();
    unmount();
    vi.restoreAllMocks();

    render(<CappedSetPills sets={lifts(10, 9, 8, 7, 6, 5, 4, 3, 2, 1)} />);
    expect(shown()).toHaveLength(10);
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('counts again when the card gets wider', () => {
    layOut();
    render(<CappedSetPills sets={lifts(10, 9, 8, 7, 6, 5, 4, 3)} />);
    expect(screen.getByRole('button', { name: '+3 more sets' })).toBeInTheDocument();

    rowWidth = 400;
    act(() => onResize.forEach((callback) => callback()));
    expect(shown()).toHaveLength(8);
    expect(screen.queryByRole('button')).toBeNull();
  });

  // The best-volume page folds identical sets into one pill: what is left is counted in sets, not pills.
  it('counts sets, not pills, when identical ones are folded', () => {
    layOut();
    render(<CappedSetPills collapseRuns sets={lifts(12, 11, 10, 9, 8, 7, 7, 7, 6, 6)} />);
    expect(shown()).toHaveLength(5);
    expect(screen.getByRole('button', { name: '+5 more sets' })).toBeInTheDocument();
  });
});
