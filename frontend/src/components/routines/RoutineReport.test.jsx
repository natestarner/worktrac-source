import { onlineManager } from '@tanstack/react-query';
import { screen, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderWithQuery } from '../../test/queryWrapper';
import RoutineReport from './RoutineReport';
import { useAppState } from '../../context/AppStateContext';
import { getRoutineReport } from '../../api/routines';
import { ApiError } from '../../api/client';

vi.mock('../../context/AppStateContext', () => ({ useAppState: vi.fn() }));
vi.mock('../../api/routines', () => ({ getRoutineReport: vi.fn() }));

const report = {
  routineId: 4,
  name: 'Push Day',
  timesDone: 2,
  lastDoneAt: '2026-12-03T18:00:00Z',
  people: ['Nate'],
  averageSeconds: 52 * 60,
  runs: [
    { startedAt: '2026-12-01T18:00:00Z', seconds: 50 * 60, sets: 6 },
    { startedAt: '2026-12-03T18:00:00Z', seconds: 54 * 60, sets: 1 },
  ],
  steps: [
    {
      stepId: 9,
      exerciseId: 1,
      exerciseName: 'Zorp Press',
      timed: false,
      points: [
        { startedAt: '2026-12-01T18:00:00Z', weight: 135, reps: 5, durationSeconds: null, unit: 'lb', sets: 3 },
        { startedAt: '2026-12-03T18:00:00Z', weight: 145, reps: 5, durationSeconds: null, unit: 'lb', sets: 1 },
      ],
    },
    { stepId: 10, exerciseId: 2, exerciseName: 'Zorp Plank', timed: true, points: [] },
  ],
};

function renderReport() {
  return renderWithQuery(
    <MemoryRouter initialEntries={['/app/routines/4/report']}>
      <Routes>
        <Route path="/app/routines/:routineId/report" element={<RoutineReport />} />
      </Routes>
    </MemoryRouter>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  onlineManager.setOnline(true);
  useAppState.mockReturnValue({ activePersonId: 7 });
});
afterEach(() => onlineManager.setOnline(true));

describe('RoutineReport', () => {
  it('shows times done, last done, who, the average and each step over time', async () => {
    getRoutineReport.mockResolvedValue(report);
    renderReport();

    expect(await screen.findByRole('heading', { name: 'Push Day' })).toBeInTheDocument();
    expect(getRoutineReport).toHaveBeenCalledWith(7, 4);
    const summary = within(screen.getByRole('region', { name: 'Summary' }));
    expect(summary.getByText('2')).toBeInTheDocument();
    expect(summary.getByText('Nate')).toBeInTheDocument();
    expect(summary.getByText('52 min')).toBeInTheDocument();
    const press = within(screen.getByRole('region', { name: 'Zorp Press' }));
    expect(press.getByText('135 lb × 5 · 3 sets')).toBeInTheDocument();
    expect(press.getByText('145 lb × 5')).toBeInTheDocument();
    expect(within(screen.getByRole('region', { name: 'Zorp Plank' })).getByText('Not logged yet')).toBeInTheDocument();
    expect(screen.getByText('54 min · 1 set')).toBeInTheDocument();
  });

  it('says a routine never done is not done yet', async () => {
    getRoutineReport.mockResolvedValue({ ...report, timesDone: 0, lastDoneAt: null, people: [], averageSeconds: null, runs: [], steps: [] });
    renderReport();

    expect(await screen.findByText('Not done yet.')).toBeInTheDocument();
  });

  // Never opened on this device and no way to fetch it: say so, never a spinner (resilience.md).
  it('says the report needs a connection when it cannot be fetched and was never held', () => {
    onlineManager.setOnline(false);
    renderReport();

    expect(screen.getByText('The report needs a connection the first time.')).toBeInTheDocument();
    expect(getRoutineReport).not.toHaveBeenCalled();
  });

  it('says a deleted routine is gone', async () => {
    getRoutineReport.mockRejectedValue(new ApiError(404, 'Routine not found'));
    renderReport();

    expect(await screen.findByText('This routine is gone.')).toBeInTheDocument();
    expect(screen.queryByText('The report needs a connection the first time.')).not.toBeInTheDocument();
  });
});
