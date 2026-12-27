import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import ConsistencyHeatmap from './ConsistencyHeatmap';
import { DAYS_PER_WEEK, HEATMAP_WEEKS } from './consistencyGrid';

describe('ConsistencyHeatmap', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 6, 15)); // Wed 2026-07-15, local
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  // One Tab stop, not 182 (1.5 test pass): the roving-tabindex pattern. Wed 2026-07-15 is today.
  describe('keyboard', () => {
    const tabStops = () => [...screen.getByTestId('consistency-grid').querySelectorAll('button')]
      .filter((b) => b.tabIndex === 0);

    it('puts the one Tab stop on today', () => {
      render(<ConsistencyHeatmap workoutDays={[]} />);
      expect(tabStops()).toEqual([screen.getByTestId('heat-2026-07-15')]);
    });

    it('moves a day with Up/Down and a week with Left/Right, carrying the Tab stop', () => {
      render(<ConsistencyHeatmap workoutDays={[]} />);
      const grid = screen.getByTestId('consistency-grid');
      screen.getByTestId('heat-2026-07-15').focus();

      fireEvent.keyDown(grid, { key: 'ArrowUp' });
      expect(document.activeElement).toBe(screen.getByTestId('heat-2026-07-14'));
      fireEvent.keyDown(grid, { key: 'ArrowLeft' });
      expect(document.activeElement).toBe(screen.getByTestId('heat-2026-07-07'));
      expect(tabStops()).toEqual([screen.getByTestId('heat-2026-07-07')]);

      fireEvent.keyDown(grid, { key: 'End' });
      expect(document.activeElement).toBe(screen.getByTestId('heat-2026-07-15'));
    });

    it('never moves past today', () => {
      render(<ConsistencyHeatmap workoutDays={[]} />);
      const grid = screen.getByTestId('consistency-grid');
      screen.getByTestId('heat-2026-07-15').focus();
      fireEvent.keyDown(grid, { key: 'ArrowDown' });
      fireEvent.keyDown(grid, { key: 'ArrowRight' });
      expect(document.activeElement).toBe(screen.getByTestId('heat-2026-07-15'));
    });
  });

  it('renders a full 26x7 grid even with no activity', () => {
    render(<ConsistencyHeatmap workoutDays={[]} />);
    expect(screen.getByTestId('consistency-grid').childElementCount).toBe(HEATMAP_WEEKS * DAYS_PER_WEEK);
    expect(screen.getByText('0 active days')).toBeInTheDocument();
  });

  it('paints each active day at the intensity its set count earns', () => {
    render(
      <ConsistencyHeatmap
        workoutDays={[
          { date: '2026-07-13', sessionCount: 1, setCount: 3 },
          { date: '2026-07-14', sessionCount: 1, setCount: 15 },
          { date: '2026-07-15', sessionCount: 2, setCount: 25 },
        ]}
      />,
    );

    expect(screen.getByTestId('heat-2026-07-13')).toHaveAttribute('data-level', '1');
    expect(screen.getByTestId('heat-2026-07-14')).toHaveAttribute('data-level', '3');
    expect(screen.getByTestId('heat-2026-07-15')).toHaveAttribute('data-level', '4');
    expect(screen.getByTestId('heat-2026-07-10')).toHaveAttribute('data-level', '0');
    expect(screen.getByText('3 active days')).toBeInTheDocument();
  });

  it('marks days later this week as future rather than as rest days', () => {
    render(<ConsistencyHeatmap workoutDays={[]} />);
    expect(screen.getByTestId('heat-2026-07-16')).toHaveAttribute('data-level', 'future');
    expect(screen.getByTestId('heat-2026-07-16')).toHaveAccessibleName(/upcoming/);
    expect(screen.getByTestId('heat-2026-07-14')).toHaveAccessibleName(/rest day/);
  });

  it('names every square so the grid is readable without color', () => {
    render(<ConsistencyHeatmap workoutDays={[{ date: '2026-07-15', sessionCount: 1, setCount: 12 }]} />);
    expect(screen.getByTestId('heat-2026-07-15')).toHaveAccessibleName('Wed, Jul 15: 12 sets across 1 workout');
  });

  // Active time (2026-12-04): a day shades by sets or minutes, whichever is darker, so one long
  // run is not the palest square on the grid.
  it('shades a day by its active minutes when they read darker than its sets', () => {
    render(
      <ConsistencyHeatmap
        workoutDays={[
          { date: '2026-07-13', sessionCount: 1, setCount: 1, activeSeconds: 40 * 60 },
          { date: '2026-07-14', sessionCount: 1, setCount: 15, activeSeconds: 60 },
        ]}
      />,
    );
    expect(screen.getByTestId('heat-2026-07-13')).toHaveAttribute('data-level', '4');
    expect(screen.getByTestId('heat-2026-07-14')).toHaveAttribute('data-level', '3');
  });

  it('names the active minutes that shaded the square', () => {
    render(<ConsistencyHeatmap workoutDays={[{ date: '2026-07-15', sessionCount: 1, setCount: 1, activeSeconds: 2400 }]} />);
    expect(screen.getByTestId('heat-2026-07-15')).toHaveAccessibleName('Wed, Jul 15: 1 set and 40 min active across 1 workout');
  });

  it('reads a day from a server older than active time by its sets alone', () => {
    render(<ConsistencyHeatmap workoutDays={[{ date: '2026-07-15', sessionCount: 1, setCount: 3 }]} />);
    expect(screen.getByTestId('heat-2026-07-15')).toHaveAttribute('data-level', '1');
    expect(screen.getByTestId('heat-2026-07-15')).toHaveAccessibleName('Wed, Jul 15: 3 sets across 1 workout');
  });

  it('pluralises a two-a-day correctly', () => {
    render(<ConsistencyHeatmap workoutDays={[{ date: '2026-07-15', sessionCount: 2, setCount: 1 }]} />);
    expect(screen.getByTestId('heat-2026-07-15')).toHaveAccessibleName('Wed, Jul 15: 1 set across 2 workouts');
  });

  it('shows a readout on hover and clears it on leave', () => {
    render(<ConsistencyHeatmap workoutDays={[{ date: '2026-07-15', sessionCount: 1, setCount: 8 }]} />);
    const cell = screen.getByTestId('heat-2026-07-15');

    fireEvent.mouseEnter(cell);
    expect(screen.getByText('Wed, Jul 15: 8 sets across 1 workout')).toBeInTheDocument();

    fireEvent.mouseLeave(cell);
    expect(screen.queryByText('Wed, Jul 15: 8 sets across 1 workout')).not.toBeInTheDocument();
  });

  it('also opens the readout on tap, since a touch device never hovers', () => {
    render(<ConsistencyHeatmap workoutDays={[{ date: '2026-07-15', sessionCount: 1, setCount: 8 }]} />);
    fireEvent.click(screen.getByTestId('heat-2026-07-15'));
    expect(screen.getByText('Wed, Jul 15: 8 sets across 1 workout')).toBeInTheDocument();
  });

  it('keeps the day tapped, so its workout can be opened, while another is only passed over', () => {
    const onOpenDay = vi.fn();
    render(
      <ConsistencyHeatmap
        workoutDays={[
          { date: '2026-07-15', sessionCount: 1, setCount: 8 },
          { date: '2026-07-14', sessionCount: 2, setCount: 3 },
        ]}
        onOpenDay={onOpenDay}
      />,
    );
    fireEvent.click(screen.getByTestId('heat-2026-07-15'));
    fireEvent.mouseEnter(screen.getByTestId('heat-2026-07-14'));
    expect(screen.getByRole('button', { name: 'See workouts' })).toBeInTheDocument();
    fireEvent.mouseLeave(screen.getByTestId('heat-2026-07-14'));
    fireEvent.click(screen.getByRole('button', { name: 'See workout' }));
    expect(onOpenDay).toHaveBeenCalledWith('2026-07-15');
  });

  it('offers nothing to open on a rest day', () => {
    render(<ConsistencyHeatmap workoutDays={[]} />);
    fireEvent.click(screen.getByTestId('heat-2026-07-14'));
    expect(screen.getByText('Tue, Jul 14, rest day')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /See/ })).not.toBeInTheDocument();
  });

  // jsdom computes no layout, so the pixel-scrolling claim itself can only be proven in e2e
  // (trends.spec.ts) -- this pins the thing that IS visible from here: the day labels stay
  // pinned to the scroll container rather than the page.
  it('pins the weekday labels to the scroll container, not the page', () => {
    render(<ConsistencyHeatmap workoutDays={[]} />);
    const dayLabels = screen.getByTestId('consistency-day-labels');
    expect(dayLabels).toHaveStyle({ position: 'sticky', left: '0px' });
  });

  it('scrolls the grid container to its end on mount, so it opens on the most recent days', () => {
    // jsdom hardcodes scrollWidth at 0 for every element (it lays nothing out), which would make
    // this assertion pass whether or not the effect ever ran. Stub it so the effect's assignment
    // (scrollLeft = scrollWidth) has a real, non-zero value to prove it copied.
    const original = Object.getOwnPropertyDescriptor(Element.prototype, 'scrollWidth');
    Object.defineProperty(Element.prototype, 'scrollWidth', { configurable: true, value: 3000 });
    try {
      render(<ConsistencyHeatmap workoutDays={[]} />);
      expect(screen.getByTestId('consistency-scroll').scrollLeft).toBe(3000);
    } finally {
      Object.defineProperty(Element.prototype, 'scrollWidth', original);
    }
  });

  it('shows a workout of only warm-ups as a workout, not a rest day', () => {
    render(<ConsistencyHeatmap workoutDays={[{ date: '2026-07-14', setCount: 0, sessionCount: 1, activeSeconds: 0 }]} />);
    const day = screen.getByTestId('heat-2026-07-14');
    expect(day.getAttribute('aria-label')).toMatch(/: 1 workout$/);
  });
});
