import { onlineManager, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderWithQuery } from '../../test/queryWrapper';
import RoutineReport from './RoutineReport';
import { useAppState } from '../../context/AppStateContext';
import { useAuth } from '../../context/AuthContext';
import { useHistoryWindow } from '../../hooks/useHistoryWindow';
import { getRoutineReport } from '../../api/routines';
import { ApiError } from '../../api/client';

vi.mock('../../context/AppStateContext', () => ({ useAppState: vi.fn() }));
vi.mock('../../api/routines', () => ({ getRoutineReport: vi.fn() }));
vi.mock('../../context/AuthContext', () => ({ useAuth: vi.fn() }));
vi.mock('../../hooks/useHistoryWindow', () => ({ useHistoryWindow: vi.fn() }));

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
  useAuth.mockReturnValue({ account: { plan: 'PLUS' } });
  useHistoryWindow.mockReturnValue({ historyWindow: { windowStart: null, hiddenSessions: 0, earliestHiddenAt: null } });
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

  // Free: the server shows only the window's runs (billing.md), and the report says what they
  // cover in the same words as PRs and Trends.
  it('says what the runs cover when the Free window leaves workouts off screen', async () => {
    const windowStart = new Date(Date.now() - 90 * 24 * 60 * 60 * 1000).toISOString();
    useAuth.mockReturnValue({ account: { plan: 'FREE' } });
    useHistoryWindow.mockReturnValue({ historyWindow: { windowStart, hiddenSessions: 4, earliestHiddenAt: '2026-01-10T10:00:00Z' } });
    getRoutineReport.mockResolvedValue(report);
    renderReport();

    expect(await screen.findByText(/^Runs here cover the last 90 days\./)).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Zorp Press' })).toBeInTheDocument();
  });

  it('says nothing about a window on Plus', async () => {
    getRoutineReport.mockResolvedValue(report);
    renderReport();

    expect(await screen.findByRole('heading', { name: 'Push Day' })).toBeInTheDocument();
    expect(screen.queryByText(/^Runs here cover/)).not.toBeInTheDocument();
  });

  // Every run before the window: still done (the count is the whole history), so the summary
  // shows, with no steps reading "Not logged yet" about a routine done twice.
  it('shows the summary alone when every run is before the window', async () => {
    getRoutineReport.mockResolvedValue({
      ...report,
      averageSeconds: null,
      runs: [],
      steps: report.steps.map((step) => ({ ...step, points: [] })),
    });
    renderReport();

    const summary = within(await screen.findByRole('region', { name: 'Summary' }));
    expect(summary.getByText('2')).toBeInTheDocument();
    expect(screen.queryByText('Not done yet.')).not.toBeInTheDocument();
    expect(screen.queryByText('Each step over time')).not.toBeInTheDocument();
    expect(screen.queryByText('Not logged yet')).not.toBeInTheDocument();
    expect(screen.queryByText('Recent runs')).not.toBeInTheDocument();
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

  // A trainer's report said "Not done yet." about a routine the client had done (Duet, 2026-12-25).
  it('says who else has it and when each last did it', async () => {
    getRoutineReport.mockResolvedValue({
      ...report,
      timesDone: 0,
      lastDoneAt: null,
      others: [
        { personId: 8, name: 'Casey', timesDone: 1, lastDoneAt: '2026-12-03T18:00:00Z', exercisesDone: 1, exercises: 3 },
        { personId: 9, name: 'Dana', timesDone: 0, lastDoneAt: null, exercisesDone: null, exercises: 3 },
      ],
    });
    renderReport();
    const others = within(await screen.findByRole('region', { name: 'Who has it' }));
    expect(others.getByText('Casey').closest('li')).toHaveTextContent('Dec 3 · 1 of 3 exercises');
    expect(others.getByText('Dana').closest('li')).toHaveTextContent('Not done yet');
    expect(screen.queryByText('Nobody has done this yet.')).not.toBeInTheDocument();
  });

  it('says nobody has done it only when nobody has', async () => {
    getRoutineReport.mockResolvedValue({
      ...report,
      timesDone: 0,
      lastDoneAt: null,
      others: [{ personId: 9, name: 'Dana', timesDone: 0, lastDoneAt: null, exercisesDone: null, exercises: 3 }],
    });
    renderReport();
    expect(await screen.findByText('Nobody has done this yet.')).toBeInTheDocument();
  });

  // Duet, 2026-12-25: a client's workout from a minute ago was missing until the numbers went stale.
  it('reads the report again each time it opens, however fresh the copy it has', async () => {
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
    const open = () =>
      render(
        <QueryClientProvider client={queryClient}>
          <MemoryRouter initialEntries={['/app/routines/4/report']}>
            <Routes>
              <Route path="/app/routines/:routineId/report" element={<RoutineReport />} />
            </Routes>
          </MemoryRouter>
        </QueryClientProvider>,
      );
    getRoutineReport.mockResolvedValue({ ...report, timesDone: 0, lastDoneAt: null });
    const first = open();
    expect(await screen.findByText('Not done yet.')).toBeInTheDocument();
    first.unmount();

    getRoutineReport.mockResolvedValue(report);
    open();
    await waitFor(() => expect(screen.queryByText('Not done yet.')).not.toBeInTheDocument());
    expect(getRoutineReport).toHaveBeenCalledTimes(2);
  });
});
