import { onlineManager } from '@tanstack/react-query';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderWithQuery } from '../../test/queryWrapper';
import { CATALOG, NOW, dayAgo, hold, lift, routineRun, statsReady } from '../../test/trendsHistory';
import Whereabouts from '../../test/Whereabouts';
import TrendsRoutinePage from './TrendsRoutinePage';
import { getRoutineReport } from '../../api/routines';
import { ApiError } from '../../api/client';
import { useAppState } from '../../context/AppStateContext';
import { useAuth } from '../../context/AuthContext';
import { useHistoryWindow } from '../../hooks/useHistoryWindow';
import { useRoutines } from '../../hooks/useRoutines';
import { routinesAnswer } from '../../test/mockRoutines';
import { useStatsFromHistory } from '../../hooks/useStatsFromHistory';

vi.mock('../../context/AppStateContext', () => ({ useAppState: vi.fn() }));
vi.mock('../../context/AuthContext', () => ({ useAuth: vi.fn() }));
vi.mock('../../hooks/useHistoryWindow', () => ({ useHistoryWindow: vi.fn() }));
vi.mock('../../hooks/useRoutines', () => ({ useRoutines: vi.fn() }));
vi.mock('../../hooks/useExercises', () => ({ useExercises: () => ({ exercises: CATALOG }) }));
vi.mock('../../hooks/useStatsFromHistory', async (original) => ({ ...(await original()), useStatsFromHistory: vi.fn() }));
vi.mock('../../api/routines', () => ({ getRoutineReport: vi.fn() }));

const step = (id, exerciseId, exerciseName) => ({ id, exerciseId, exerciseName });
const PUSH = { id: 3, name: 'Push Day', timesDone: 3, exercises: [step(31, 1, 'Bench Press'), step(32, 3, 'Pull-up')] };
const LEGS = { id: 5, name: 'Legs', timesDone: 1, exercises: [step(51, 2, 'Calf Raise')] };
const push = (over) => routineRun(3, 'Push Day', over);

// Friday, last Friday and the one before; Tuesday was legs.
const LOG = {
  1: { 1: [lift(145, 5), lift(145, 5)], 3: [lift(0, 9)] },
  4: { 2: [lift(100, 10)] },
  8: { 1: [lift(140, 5)], 3: [lift(0, 9)] },
  15: { 1: [lift(135, 5)] },
};
const RUNS = { 1: [push()], 4: [routineRun(5, 'Legs')], 8: [push({ seconds: 3000 })], 15: [push({ seconds: null })] };

let state;
function renderPage({ log = LOG, runs = RUNS, routines = [PUSH, LEGS], id = 3, weeks = 12, window: historyWindow = null, path = `/app/trends/routine/${id}`, stats, list, people = [{ id: 7, name: 'Nate' }] } = {}) {
  state = { activePersonId: 7, trendsRangeWeeks: weeks, setTrendsRange: vi.fn() };
  useAppState.mockReturnValue(state);
  useAuth.mockReturnValue({ account: { defaultUnit: 'lb', plan: historyWindow ? 'FREE' : 'PLUS' }, people });
  useHistoryWindow.mockReturnValue({ historyWindow });
  useRoutines.mockReturnValue(routinesAnswer({ routines, loading: false, unavailable: false, ...list }));
  useStatsFromHistory.mockReturnValue({ ...statsReady(log, historyWindow, runs), ...stats });
  return renderWithQuery(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/app/trends/routine/:routineId" element={<TrendsRoutinePage />} />
        <Route path="/app/routines/:routineId/report" element={<TrendsRoutinePage />} />
        <Route path="*" element={null} />
      </Routes>
      <Whereabouts />
    </MemoryRouter>,
  );
}
const whereabouts = () => JSON.parse(screen.getByTestId('whereabouts').textContent);
const times = () => within(screen.getByTestId('routine-times'));
const exercises = () => within(screen.getByTestId('routine-exercises'));
const eachTime = () => within(screen.getByTestId('routine-each-time'));
const FREE = { windowStart: new Date(NOW - 90 * 864e5).toISOString(), hiddenSessions: 12 };

beforeEach(() => {
  vi.clearAllMocks();
  vi.useFakeTimers({ toFake: ['Date'], now: NOW });
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
  onlineManager.setOnline(true);
  getRoutineReport.mockResolvedValue({ others: [] });
});
afterEach(() => {
  onlineManager.setOnline(true);
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe('a routine’s page on Trends', () => {
  it('says how often, how each exercise is going, and each time', () => {
    renderPage();
    expect(screen.getByRole('heading', { name: 'Push Day' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Push Day' }).parentElement).toHaveTextContent('Self-paced · 2 exercises · about 45 min');
    expect(times().getByTestId('routine-count')).toHaveTextContent('3 times');
    expect(times().getByText('Since Dec 11')).toBeInTheDocument();
    expect(times().getByRole('button', { name: /^Last time/ })).toHaveTextContent('Last time Fri, Dec 25 · 3 sets');
    expect(exercises().getByText(/1 of 2/).parentElement).toHaveTextContent('1 of 2 is up over the last 12 weeks');
    expect(eachTime().getAllByRole('listitem').map((row) => row.textContent)).toEqual([
      'Fri, Dec 25 2 exercises · 3 sets · 40 min',
      'Fri, Dec 18 2 exercises · 2 sets · 50 min',
      'Fri, Dec 11 1 exercise · 1 set',
    ]);
  });

  it('reads a week when it is tapped, and opens its days in History', () => {
    renderPage();
    fireEvent.click(times().getByRole('button', { name: 'Week of Dec 14: 1 time' }));
    fireEvent.click(times().getByRole('button', { name: 'Week of Dec 14 once' }));
    expect(whereabouts()).toEqual({ pathname: '/app/history', state: { historyDates: { from: '2026-12-14', to: '2026-12-20', backTo: 'Push Day', backPath: '/app/trends/routine/3' } } });
  });

  it('opens an exercise’s own page, one of its workouts, and the routine', () => {
    const open = (click) => {
      const { unmount } = renderPage();
      click();
      const where = whereabouts();
      unmount();
      return where;
    };
    expect(open(() => fireEvent.click(exercises().getByRole('button', { name: /^Bench Press/ })))).toEqual({ pathname: '/app/trends/exercise/1', state: { from: 'routine' } });
    expect(open(() => fireEvent.click(eachTime().getByRole('button', { name: /Dec 18/ })))).toMatchObject({ state: { historyDates: { from: dayAgo(8), to: dayAgo(8) } } });
    expect(open(() => fireEvent.click(screen.getByRole('button', { name: 'Open this routine' })))).toEqual({ pathname: '/app/routines/3', state: { from: 'progress' } });
  });

  // As on an exercise's page (Nate, 2026-12-30). Back is the way to another, to the tab it was opened from.
  it('its name is only a name, with others to be had or not', () => {
    renderPage({ path: '/app/routines/3/report' });
    expect(screen.getByRole('button', { name: '← Routines' })).toBeInTheDocument();
    const name = screen.getByRole('heading', { name: 'Push Day' });
    expect(name).not.toHaveClass('sr-only');
    expect(name.closest('.exercise-head').querySelector('button')).toBeNull();
  });

  it('done once, says so', () => {
    renderPage({ log: { 1: LOG[1] }, runs: { 1: [push()] } });
    expect(times().getByTestId('routine-count')).toHaveTextContent('1 time');
    expect(times().getByText('Do it again to see what changes')).toBeInTheDocument();
    expect(screen.queryByTestId('routine-each-time')).not.toBeInTheDocument();
  });

  it('sets apart an exercise since taken out of it', () => {
    renderPage({ routines: [{ ...PUSH, exercises: [PUSH.exercises[1]] }], log: { ...LOG, 1: { 3: [lift(0, 9)] } } });
    expect(exercises().getByRole('heading', { name: 'No longer in it' })).toBeInTheDocument();
    expect(exercises().getAllByRole('button').map((b) => b.textContent)).toEqual(expect.arrayContaining([expect.stringMatching(/^Bench Press/)]));
  });

  it('shows how long a hold the clock ended was, and never calls it up', () => {
    const clocked = (seconds) => [{ ...hold(seconds), clockTimed: true }];
    renderPage({
      log: { 1: { 4: clocked(60) }, 8: { 4: clocked(40) } },
      runs: { 1: [push()], 8: [push()] },
      routines: [{ ...PUSH, routineType: 'timed', exercises: [step(31, 4, 'Plank')] }],
    });
    expect(exercises().getByText('1:00 last time')).toBeInTheDocument();
    expect(exercises().queryByText(/up over/)).not.toBeInTheDocument();
  });

  it('keeps a deleted routine’s times, and says it is no longer there', () => {
    renderPage({ routines: [LEGS] });
    expect(screen.getByText('No longer in your routines')).toBeInTheDocument();
    expect(times().getByTestId('routine-count')).toHaveTextContent('3 times');
    expect(screen.queryByRole('button', { name: 'Open this routine' })).not.toBeInTheDocument();
    expect(getRoutineReport).not.toHaveBeenCalled();
  });

  it('says when it was last done where the period has none, and shows everything', () => {
    renderPage({ log: { 100: LOG[1] }, runs: { 100: [push()] } });
    expect(times().getByRole('heading', { name: 'Not done in the last 12 weeks' })).toBeInTheDocument();
    fireEvent.click(times().getByRole('button', { name: 'See everything' }));
    expect(state.setTrendsRange).toHaveBeenCalledWith(260);
  });
});

describe('with nothing to show', () => {
  const never = { log: {}, runs: {}, routines: [{ ...PUSH, timesDone: 0 }] };

  it('says a routine is not done yet, and nobody has only when nobody has', async () => {
    const { unmount } = renderPage(never);
    expect(screen.getByText('Not done yet')).toBeInTheDocument();
    unmount();
    getRoutineReport.mockResolvedValue({ others: [{ personId: 9, name: 'Dana', lastDoneAt: null, exercisesDone: null, exercises: 3 }] });
    renderPage(never);
    expect(await screen.findByText('Nobody has done this yet')).toBeInTheDocument();
  });

  // The routine list counts every time; History on this device may not have them yet, or on Free may hide them.
  it('never says "Not done yet" of a routine that has been', () => {
    const { unmount } = renderPage({ ...never, routines: [PUSH] });
    expect(screen.getByText('Its times haven’t downloaded yet')).toBeInTheDocument();
    unmount();
    renderPage({ ...never, routines: [PUSH], window: FREE });
    expect(screen.getByText('Not done in the last 90 days')).toBeInTheDocument();
    expect(screen.queryByText('Not done yet')).not.toBeInTheDocument();
  });

  it('says a routine that is not on the list is gone, but only once the list is here', () => {
    const { unmount } = renderPage({ ...never, routines: [] });
    expect(screen.getByText("This routine isn't in your list.")).toBeInTheDocument();
    unmount();
    renderPage({ ...never, routines: [], list: { unavailable: true } });
    expect(screen.getByText('Routines need a connection the first time.')).toBeInTheDocument();
  });

  it('says so when History is not here and cannot be fetched, never a skeleton', () => {
    const missing = { digests: [], history: undefined };
    const { unmount } = renderPage({ stats: { ...missing, status: 'unavailable' } });
    expect(screen.getByText('Trends need a connection')).toBeInTheDocument();
    unmount();
    renderPage({ stats: { ...missing, status: 'loading' } });
    expect(screen.getByTestId('trends-routine-skeleton')).toBeInTheDocument();
  });
});

describe('on Free', () => {
  it('names the window, and claims no first time', () => {
    renderPage({ log: { 1: LOG[1] }, runs: { 1: [push()] }, window: FREE });
    expect(times().getByRole('heading', { name: 'How often' })).toBeInTheDocument();
    expect(times().queryByText(/Do it again|Since/)).not.toBeInTheDocument();
  });
});

describe('Who has it', () => {
  const household = [{ id: 7, name: 'Nate' }, { id: 8, name: 'Casey' }];

  // A trainer's report said "Not done yet" about a routine the client had done (Duet, 2026-12-25).
  it('says who else has it and when each last did it', async () => {
    getRoutineReport.mockResolvedValue({
      others: [
        { personId: 8, name: 'Casey', lastDoneAt: '2026-12-03T18:00:00Z', exercisesDone: 1, exercises: 3 },
        { personId: 9, name: 'Dana', lastDoneAt: null, exercisesDone: null, exercises: 3 },
      ],
    });
    renderPage({ people: household });
    const others = within(await screen.findByRole('region', { name: 'Who has it' }));
    expect(others.getByText('Casey').closest('li')).toHaveTextContent('Dec 3 · 1 of 3 exercises');
    expect(others.getByText('Dana').closest('li')).toHaveTextContent('Not done yet');
  });

  it('is the only part that needs a connection, and says so only where there is somebody to miss', () => {
    act(() => onlineManager.setOnline(false));
    const { unmount } = renderPage({ people: household });
    expect(times().getByTestId('routine-count')).toHaveTextContent('3 times');
    expect(within(screen.getByRole('region', { name: 'Who has it' })).getByText('This needs a connection the first time.')).toBeInTheDocument();
    unmount();
    renderPage();
    expect(screen.queryByRole('region', { name: 'Who has it' })).not.toBeInTheDocument();
  });

  it('shows nothing for a routine the server no longer has', async () => {
    getRoutineReport.mockRejectedValue(new ApiError(404, 'Routine not found'));
    renderPage({ people: household });
    await waitFor(() => expect(getRoutineReport).toHaveBeenCalledTimes(1));
    expect(screen.queryByRole('region', { name: 'Who has it' })).not.toBeInTheDocument();
  });
});

// Nate, 2027-01-01: the routine and what a program made of it are one number, whichever of the two is opened.
it.each([[3, 'Push Day'], [30, 'Push Day, heavy']])('counts the times done in a program too, opened as routine %i', (id, name) => {
  const copy = { ...PUSH, id: 30, name: 'Push Day, heavy', programId: 9, listedRoutineId: 3 };
  renderPage({ id, routines: [PUSH, LEGS, copy], runs: { ...RUNS, 1: [routineRun(30, 'Push Day, heavy')] } });
  expect(screen.getByRole('heading', { name })).toBeInTheDocument();
  expect(times().getByText('3')).toBeInTheDocument();
});
