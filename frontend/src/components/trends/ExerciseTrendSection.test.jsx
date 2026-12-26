import { render, screen, fireEvent, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import ExerciseTrendSection from './ExerciseTrendSection';
import { usePrs } from '../../hooks/usePrs';
import { useExerciseTrend } from '../../hooks/useExerciseTrend';
import { useExerciseRecords } from '../../hooks/useExerciseRecords';

// This file is about the metric switcher's own orchestration -- which options it offers and what
// it plots -- not about the chart's rendering, which recharts can't do meaningfully in jsdom (see
// TrendsTab.test.jsx's identical reasoning for stubbing chart subcomponents). ExerciseRecordsTable
// already has its own bodyweightOnly coverage.
vi.mock('../../hooks/usePrs', () => ({ usePrs: vi.fn() }));
vi.mock('../../hooks/useExerciseTrend', () => ({ useExerciseTrend: vi.fn() }));
vi.mock('../../hooks/useExerciseRecords', () => ({ useExerciseRecords: vi.fn() }));
vi.mock('../../hooks/useExercises', () => ({ useExercises: () => ({ exercises: [{ id: 2, name: 'Bench Press', imageKey: 'barbell-bench-press' }] }) }));
vi.mock('./ExerciseTrendChart', () => ({
  default: ({ metric }) => <div>chart-metric:{metric}</div>,
}));
vi.mock('./ExerciseRecordsTable', () => ({ default: ({ period }) => <div>records-table {period}</div> }));

const mockNavigate = vi.fn();
vi.mock('react-router-dom', async (importOriginal) => {
  const actual = await importOriginal();
  return { ...actual, useNavigate: () => mockNavigate };
});

const loggedExercises = [
  { exerciseId: 1, exerciseName: 'Pull-ups' },
  { exerciseId: 2, exerciseName: 'Bench Press' },
];

function setup({ bodyweightOnly, durationTracked, exerciseId = 1, onSelectExercise = vi.fn(), metric = 'est1rm', onMetricChange = vi.fn(), points = [] } = {}) {
  usePrs.mockReturnValue({ prs: loggedExercises });
  useExerciseTrend.mockReturnValue({ points, loading: false });
  useExerciseRecords.mockReturnValue({ records: { bodyweightOnly, durationTracked }, loading: false });

  render(
    <MemoryRouter>
      <ExerciseTrendSection
        personId={7}
        exerciseId={exerciseId}
        onSelectExercise={onSelectExercise}
        weeks={12}
        metric={metric}
        onMetricChange={onMetricChange}
        defaultUnit="lb"
      />
    </MemoryRouter>,
  );
}

describe('ExerciseTrendSection exercise', () => {
  // Its last set deleted, the remembered exercise left the list, and the box named the first one over an
  // empty chart (regression, 2026-12-26).
  it.each([[99], [null]])('moves to the first exercise when the remembered one (%s) is not in the list', (exerciseId) => {
    const onSelectExercise = vi.fn();
    setup({ exerciseId, onSelectExercise });
    expect(onSelectExercise).toHaveBeenCalledWith(1);
  });

  it('leaves one that is in the list alone', () => {
    const onSelectExercise = vi.fn();
    setup({ exerciseId: 2, onSelectExercise });
    expect(onSelectExercise).not.toHaveBeenCalled();
  });
});

describe('ExerciseTrendSection picker', () => {
  it('names the exercise it shows, and changes it', () => {
    const onSelectExercise = vi.fn();
    setup({ exerciseId: 1, onSelectExercise });
    const field = screen.getByRole('button', { name: 'Choose an exercise' });
    expect(field).toHaveAccessibleDescription('Pull-ups');
    fireEvent.click(field);
    const sheet = within(screen.getByRole('dialog', { name: 'Choose an exercise' }));
    expect(sheet.getByRole('button', { name: 'Pull-ups' })).toHaveAttribute('aria-current', 'true');
    // The catalog's picture; one it doesn't have (Pull-ups here) gets the dumbbell.
    expect(sheet.getByRole('button', { name: 'Bench Press' }).querySelector('[data-thumb="image"]')).not.toBeNull();
    expect(sheet.getByRole('button', { name: 'Pull-ups' }).querySelector('[data-thumb="placeholder"]')).not.toBeNull();
    fireEvent.click(sheet.getByRole('button', { name: 'Bench Press' }));
    expect(onSelectExercise).toHaveBeenCalledWith(2);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });
});

describe('ExerciseTrendSection metric switcher', () => {
  it('offers all five metrics for a weighted exercise', () => {
    setup({ bodyweightOnly: false });
    ['Est. 1RM', 'Top weight', 'Volume', 'Best set', 'Reps'].forEach((label) => {
      expect(screen.getByRole('button', { name: label })).toBeInTheDocument();
    });
  });

  // The bug being fixed: weight and weight x reps are always 0 for a bodyweight lift, so these
  // two metrics were flat zero lines no matter the rep count. Hidden, not disabled -- a column
  // of zeros is worse than no column (see ExerciseRecordsTable's identical bodyweightOnly branch).
  // Volume stays: for a bodyweight exercise it is total reps (utils/sessionVolume.js).
  // Lower test pass, Dec 4: Child's Pose was charted as "est. 1RM" on a bare number axis.
  it('offers only Longest time and Total time for a Time exercise, showing Longest time first', () => {
    const onMetricChange = vi.fn();
    setup({ bodyweightOnly: true, durationTracked: true, metric: 'heaviest', onMetricChange });
    expect(screen.getByRole('button', { name: 'Longest time' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: 'Total time' })).toBeInTheDocument();
    ['Est. 1RM', 'Top weight', 'Volume', 'Best set', 'Reps'].forEach((label) => {
      expect(screen.queryByRole('button', { name: label })).not.toBeInTheDocument();
    });
    // Display only: the stored preference is left for the next weighted exercise.
    expect(onMetricChange).not.toHaveBeenCalled();
  });

  it('hides Top weight and Best set for a bodyweight-only exercise, but keeps Volume', () => {
    setup({ bodyweightOnly: true });
    expect(screen.getByRole('button', { name: 'Most reps' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Reps' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Volume' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Top weight' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Best set' })).not.toBeInTheDocument();
  });

  // trendsExerciseMetric is one preference shared across every exercise in the dropdown. Landing
  // on a bodyweight exercise while it's set to a hidden metric must fall back for DISPLAY only --
  // never overwrite the stored preference, or picking a weighted exercise again would lose it.
  it('falls back to est. 1RM for display when the stored preference is hidden here, without overwriting it', () => {
    const onMetricChange = vi.fn();
    setup({ bodyweightOnly: true, metric: 'heaviest', onMetricChange });

    expect(screen.getByRole('button', { name: 'Most reps' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByText('chart-metric:est1rm')).toBeInTheDocument();
    expect(onMetricChange).not.toHaveBeenCalled();
  });

  it('keeps the real preference selected once it applies again', () => {
    setup({ bodyweightOnly: false, metric: 'sessionVolume' });
    expect(screen.getByRole('button', { name: 'Volume' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByText('chart-metric:sessionVolume')).toBeInTheDocument();
  });

  it('still writes the real preference when picking a metric from the shortened list', () => {
    const onMetricChange = vi.fn();
    setup({ bodyweightOnly: true, metric: 'est1rm', onMetricChange });
    fireEvent.click(screen.getByRole('button', { name: 'Reps' }));
    expect(onMetricChange).toHaveBeenCalledWith('totalReps');
  });
});

describe('ExerciseTrendSection history link', () => {
  const points = [
    { sessionId: 11, date: '2026-07-01', weightLb: 185, reps: 5, isPr: true, est1rmLb: 208 },
    { sessionId: 12, date: '2026-07-08', weightLb: 190, reps: 5, isPr: false, est1rmLb: 214 },
  ];

  // The per-session list of best sets that used to render here is gone: the chart above already
  // plots those sessions and marks their PRs, so it was the same data twice, and History owns the
  // question properly. Asserted as an absence because "we removed it" is otherwise only true until
  // somebody re-adds it.
  it('renders no per-session set list under the chart', () => {
    mockNavigate.mockClear();
    setup({ bodyweightOnly: false, points });
    expect(screen.queryByText('185 lb × 5')).not.toBeInTheDocument();
    expect(screen.queryByText('190 lb × 5')).not.toBeInTheDocument();
  });

  it('links into History filtered to the selected exercise', () => {
    mockNavigate.mockClear();
    setup({ bodyweightOnly: false, points });

    fireEvent.click(screen.getByRole('button', { name: 'View history for Pull-ups' }));
    expect(mockNavigate).toHaveBeenCalledWith('/app/history', {
      state: { historyExerciseFilter: { exerciseId: 1, exerciseName: 'Pull-ups' } },
    });
  });

  // trends.spec.ts's header warns that bare exercise-name lookups on this screen are already
  // ambiguous across the picker, History, PRs and this card's header. The link carries the name in
  // its accessible name only, so it adds no fifth copy to the visible text.
  it('keeps the exercise name out of the link’s visible text', () => {
    mockNavigate.mockClear();
    setup({ bodyweightOnly: false, points });
    expect(screen.getByRole('button', { name: 'View history for Pull-ups' })).toHaveTextContent(
      /^Exercise history/,
    );
  });
});
