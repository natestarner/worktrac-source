import { cloneElement } from 'react';
import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import ExerciseTrendChart from './ExerciseTrendChart';

// jsdom lays nothing out, so recharts draws nothing meaningful here; stub it to plain boxes. What
// is under test is the line beside the chart, not the chart.
const chart = vi.hoisted(() => ({ data: [] }));
vi.mock('recharts', () => {
  const Box = ({ children }) => <div>{children}</div>;
  const Empty = () => null;
  return {
    ResponsiveContainer: Box,
    LineChart: ({ data, children }) => {
      chart.data = data;
      return <div>{children}</div>;
    },
    Line: Empty,
    XAxis: Empty,
    YAxis: Empty,
    // Its bubble, as if the last point were pressed.
    Tooltip: ({ content }) => cloneElement(content, { active: true, payload: [{ payload: chart.data.at(-1) }] }),
  };
});

function point(date, value) {
  return { date, est1rm: value, weightLb: value, reps: 1, isPr: false };
}

// One workout drew a mostly empty 200px box labelled only "Today", which read as broken on a
// person's first day. The dot stays; one line says what turns it into a trend.
describe('ExerciseTrendChart with one workout', () => {
  it('says the line starts with the next workout', () => {
    render(<ExerciseTrendChart points={[point('2026-11-23', 192.5)]} metric="est1rm" defaultUnit="lb" />);
    expect(screen.getByText('One workout so far. Log it again and the line starts here.')).toBeInTheDocument();
  });

  it('says nothing once there is a line', () => {
    render(
      <ExerciseTrendChart
        points={[point('2026-11-20', 180), point('2026-11-23', 192.5)]}
        metric="est1rm"
        defaultUnit="lb"
      />,
    );
    expect(screen.queryByText(/One workout so far/)).toBeNull();
  });
});

// "Est. 1RM 9 lb, best 0 lb × 9" on a push-up named a weight nobody lifted (Duet, 2026-12-25).
describe('ExerciseTrendChart bubble', () => {
  const at = (weightLb, reps, est1rm) => [
    { ...point('2026-11-20', 1) },
    { date: '2026-11-23', est1rmLb: est1rm, weightLb, reps, isPr: false },
  ];

  // Ten reps were plotted at 4.5 beside the weighted days.
  it('never turns a bodyweight day into kilos on an exercise that also has weighted ones', () => {
    const points = [...at(24.8, 5, 28.9).slice(1), ...at(0, 10, 10).slice(1)];
    render(<ExerciseTrendChart points={points} metric="est1rm" defaultUnit="kg" />);
    expect(chart.data.map((p) => p.metricValue)).toEqual([13.1, 10]);
    expect(chart.data[0].weightDisplay).toBe(11.25);
  });

  it('speaks in reps for a bodyweight set', () => {
    const { container } = render(<ExerciseTrendChart points={at(0, 9, 9)} metric="est1rm" defaultUnit="lb" />);
    expect(container).toHaveTextContent('most reps 9');
    expect(container).toHaveTextContent('best 9 reps');
    expect(container).not.toHaveTextContent('lb');
  });

  it('speaks in weight for a weighted one', () => {
    const { container } = render(<ExerciseTrendChart points={at(100, 5, 116.7)} metric="est1rm" defaultUnit="lb" />);
    expect(container).toHaveTextContent('est. 1RM 116.7 lb');
    expect(container).toHaveTextContent('best 100 lb × 5');
  });
});
