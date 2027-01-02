import { onlineManager } from '@tanstack/react-query';
import { act, fireEvent, screen, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useNavigate } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
// OfflineDataNotice reads the durable outbox count straight off the mutation cache, so the tree needs a real
// QueryClient around it.
import { renderWithQuery } from '../../test/queryWrapper';
import { CATALOG, NOW, dayAgo, every, hold, lift, routineRun, run, statsReady } from '../../test/trendsHistory';
import Whereabouts from '../../test/Whereabouts';
import TrendsTab from './TrendsTab';
import { listPrograms } from '../../api/programs';
import { useAppState } from '../../context/AppStateContext';
import { useAuth } from '../../context/AuthContext';
import { useHistoryWindow } from '../../hooks/useHistoryWindow';
import { useRoutines } from '../../hooks/useRoutines';
import { routinesAnswer } from '../../test/mockRoutines';
import { useStatsFromHistory } from '../../hooks/useStatsFromHistory';

// Everything below the History this device holds is real: the numbers, the cards and the charts, which are plain DOM.
vi.mock('../../context/AppStateContext', () => ({ useAppState: vi.fn() }));
vi.mock('../../context/AuthContext', () => ({ useAuth: vi.fn() }));
vi.mock('../../hooks/useHistoryWindow', () => ({ useHistoryWindow: vi.fn() }));
vi.mock('../../api/programs', () => ({ listPrograms: vi.fn(async () => []) }));
vi.mock('../../hooks/useExercises', () => ({ useExercises: () => ({ exercises: CATALOG }) }));
vi.mock('../../hooks/useRoutines', () => ({ useRoutines: vi.fn() }));
vi.mock('../../hooks/useStatsFromHistory', async (original) => ({ ...(await original()), useStatsFromHistory: vi.fn() }));

const bench = (day) => ({ 1: [lift(200 - day, 5), lift(200 - day, 5)] });
// Mondays and Fridays, for as many weeks as asked, this one included.
const twiceFor = (weeks) => ({ ...every(7, weeks * 7 - 6, 1, bench), ...every(7, weeks * 7 - 2, 5, bench) });
const twiceAWeek = twiceFor(16);

let state;
function setState(over = {}) {
  state = {
    activePersonId: 7,
    trendsRangeWeeks: 12,
    setTrendsRange: vi.fn(),
    trendsWeeklyMetric: 'workouts',
    setTrendsWeeklyMetric: vi.fn(),
    ...over,
  };
  useAppState.mockReturnValue(state);
}

function renderTrends(log, { window: historyWindow = null, runs = {} } = {}) {
  useHistoryWindow.mockReturnValue({ historyWindow });
  useStatsFromHistory.mockReturnValue(Array.isArray(log) || log?.status ? log : statsReady(log, historyWindow, runs));
  return renderWithQuery(
    <MemoryRouter initialEntries={['/app/trends']}>
      <Routes>
        <Route path="/app/trends" element={<TrendsTab />} />
        <Route path="*" element={<Back />} />
      </Routes>
      <Whereabouts />
    </MemoryRouter>,
  );
}
// Any page Trends opens.
function Back() {
  const navigate = useNavigate();
  return <button type="button" onClick={() => navigate(-1)}>Back</button>;
}
const goBack = () => fireEvent.click(screen.getByRole('button', { name: 'Back' }));
const whereabouts = () => JSON.parse(screen.getByTestId('whereabouts').textContent);
const activity = () => within(screen.getByTestId('activity-card'));

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: NOW });
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
  onlineManager.setOnline(true);
  useAuth.mockReturnValue({ account: { defaultUnit: 'lb' } });
  useRoutines.mockReturnValue(routinesAnswer({ routines: [] }));
  setState();
});
afterEach(() => {
  onlineManager.setOnline(true);
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe('TrendsTab', () => {
  const waiting = { digests: [], status: 'loading', historyWindow: null, isFetching: true, isPaused: false, isError: false };

  it('shows a skeleton while History is on its way', () => {
    renderTrends(waiting);
    expect(screen.getByTestId('trends-skeleton')).toBeInTheDocument();
    expect(screen.queryByText('Trends need a connection')).not.toBeInTheDocument();
  });

  // Offline the query PAUSES: not loading, and no data either. A skeleton there is a spinner over a request that will
  // never succeed. Registered in .claude/rules/resilience.md.
  it.each([['paused offline', { isPaused: true }], ['failed', { isError: true }]])(
    'says so when nothing is held and the fetch has %s',
    (_, over) => {
      renderTrends({ ...waiting, status: 'unavailable', ...over });
      expect(screen.getByText('Trends need a connection')).toBeInTheDocument();
      expect(screen.getByText(/You can still log sets/)).toBeInTheDocument();
      expect(screen.queryByTestId('trends-skeleton')).not.toBeInTheDocument();
    },
  );

  it('shows everything it holds while paused offline, and how old it is', () => {
    act(() => onlineManager.setOnline(false));
    renderTrends({ ...statsReady(twiceAWeek), isPaused: true });
    expect(screen.getByText(/Offline.*data as of/)).toBeInTheDocument();
    expect(activity().getByTestId('activity-total')).toHaveTextContent('24 workouts');
  });

  it('invites somebody who has never logged anything to start, by name', () => {
    useAuth.mockReturnValue({ account: { defaultUnit: 'lb' }, people: [{ id: 7, name: 'Theo' }, { id: 8, name: 'Nate' }] });
    renderTrends({});
    expect(screen.getByRole('heading', { name: 'Theo’s first week' })).toBeInTheDocument();
    expect(screen.queryByRole('group', { name: 'Time range' })).not.toBeInTheDocument();
  });

  // Keying that copy off the range alone told someone with years of history they had none.
  it('tells a lapsed person the range is empty, and when the last workout was', () => {
    renderTrends({ 120: bench(1) });
    expect(screen.getByRole('heading', { name: 'No workouts in the last 12 weeks' })).toBeInTheDocument();
    expect(screen.getByText('The last one was Aug 28.')).toBeInTheDocument();
    expect(screen.queryByText(/no workouts logged yet/i)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'See everything' }));
    expect(state.setTrendsRange).toHaveBeenCalledWith(260);
  });

  it('changes the period from the control at the top', () => {
    renderTrends(twiceAWeek);
    fireEvent.click(screen.getByRole('button', { name: '4 weeks' }));
    expect(state.setTrendsRange).toHaveBeenCalledWith(4);
  });
});

describe('the chart that leads', () => {
  it('reads the period, how it compares, and the week under way', () => {
    renderTrends(twiceFor(25));
    expect(activity().getByRole('heading', { name: 'Last 12 weeks' })).toBeInTheDocument();
    expect(activity().getByTestId('activity-total')).toHaveTextContent('24 workouts');
    expect(activity().getByText(/^Same as the 12 weeks/)).toBeInTheDocument();
    expect(activity().getByTestId('activity-before')).toBeInTheDocument();
    expect(activity().getByRole('button', { name: /^This week 2 workouts/ })).toBeInTheDocument();
  });

  it('draws no dashed line where there is nothing fair to compare with', () => {
    renderTrends(twiceAWeek);
    expect(activity().queryByTestId('activity-before')).not.toBeInTheDocument();
  });

  it('reads a bar when it is tapped, and opens its days in History', () => {
    renderTrends(twiceAWeek);
    const bar = activity().getByRole('button', { name: `Week of Dec 14: 2 workouts` });
    fireEvent.click(bar);
    expect(bar).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(activity().getByRole('button', { name: 'Week of Dec 14 2 workouts' }));
    expect(whereabouts()).toEqual({
      pathname: '/app/history',
      state: { historyDates: { from: '2026-12-14', to: '2026-12-20', backTo: 'Trends', backPath: '/app/trends' } },
    });
  });

  it('is one Tab stop, and the arrow keys move along the bars in view', () => {
    setState({ trendsRangeWeeks: 4 });
    renderTrends(twiceAWeek);
    const bars = activity().getByRole('group', { name: /Weeks/ });
    const stops = () => [...bars.querySelectorAll('button')].filter((b) => b.tabIndex === 0).map((b) => b.getAttribute('aria-label'));
    expect(stops()).toEqual(['Week of Dec 21: 2 workouts']);
    fireEvent.keyDown(bars, { key: 'ArrowLeft' });
    expect(stops()).toEqual(['Week of Dec 14: 2 workouts']);
    fireEvent.keyDown(bars, { key: 'Home' });
    fireEvent.keyDown(bars, { key: 'ArrowLeft' });
    expect(stops()[0]).toMatch(/^Week of Nov 30/);
    // Weeks that are not in view are not there for a screen reader either.
    expect(within(bars).getAllByRole('button')).toHaveLength(4);
  });

  it('counts what the tiles under it say', () => {
    setState({ trendsWeeklyMetric: 'volume' });
    renderTrends(twiceAWeek);
    expect(activity().getByRole('button', { name: /Volume/, pressed: true })).toBeInTheDocument();
    fireEvent.click(activity().getByRole('button', { name: /Sets/ }));
    expect(state.setTrendsWeeklyMetric).toHaveBeenCalledWith('sets');
  });

  it('explains the weeks in a row', () => {
    renderTrends(twiceAWeek);
    fireEvent.click(activity().getByRole('button', { name: '16 weeks in a row' }));
    const sheet = within(screen.getByRole('dialog', { name: '16 weeks in a row' }));
    expect(sheet.getByText('Sep 7')).toBeInTheDocument();
    expect(sheet.getByText('16 weeks, this one')).toBeInTheDocument();
  });
});

describe('the exercises', () => {
  const log = every(4, 80, 0, (day) => ({
    ...bench(day),
    3: [lift(0, 8)],
    ...(day < 12 ? { 4: [hold(60 - day)], 5: [run(3, 1800)], 2: [lift(100, 10)] } : {}),
  }));

  it('says how each one moved and opens its page', () => {
    renderTrends(log);
    fireEvent.click(screen.getByRole('button', { name: /^Bench Press \+\d+ lb est\. 1RM$/ }));
    expect(whereabouts()).toEqual({ pathname: '/app/trends/exercise/1', state: { from: 'trends' } });
  });

  it('shows four on a phone and the rest behind All', () => {
    renderTrends(log);
    fireEvent.click(screen.getByRole('button', { name: 'All 5 exercises' }));
    const sheet = within(screen.getByRole('dialog', { name: 'Your exercises' }));
    expect(sheet.getAllByRole('listitem')).toHaveLength(5);
    expect(sheet.queryByRole('searchbox')).not.toBeInTheDocument();
  });

  // What an exercise's page has instead of a picker (Nate, 2026-12-30).
  it('opened from a sheet, comes Back to it, once', () => {
    renderTrends(log);
    fireEvent.click(screen.getByRole('button', { name: 'All 5 exercises' }));
    const all = () => screen.queryByRole('dialog', { name: 'Your exercises' });
    fireEvent.click(within(all()).getByRole('button', { name: /^Pull-up/ }));
    expect(whereabouts()).toEqual({ pathname: '/app/trends/exercise/3', state: { from: 'trends' } });
    goBack();
    expect(all()).toBeInTheDocument();
    expect(whereabouts().state).not.toHaveProperty('trendsSheet'); // so a reload doesn't open it again
    fireEvent.click(within(all()).getByRole('button', { name: 'Close' }));
    fireEvent.click(screen.getByRole('button', { name: /^Bench Press/ }));
    goBack();
    expect(all()).not.toBeInTheDocument();

    fireEvent.click(within(screen.getByRole('list', { name: 'Sets per muscle' })).getByRole('button', { name: /Triceps/ }));
    fireEvent.click(within(screen.getByRole('dialog', { name: 'Triceps' })).getByRole('button', { name: /Bench Press/ }));
    goBack();
    expect(screen.getByRole('dialog', { name: 'Triceps' })).toBeInTheDocument();
  });

  it('is not carried to somebody else', () => {
    renderTrends(log);
    fireEvent.click(screen.getByRole('button', { name: 'All 5 exercises' }));
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: /^Pull-up/ }));
    setState({ activePersonId: 8 });
    goBack();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('opens what is behind a muscle, and the two lists add up to it', () => {
    renderTrends(log);
    const row = within(screen.getByRole('list', { name: 'Sets per muscle' })).getByText('Triceps').closest('li');
    expect(row).toHaveTextContent('Triceps21 sets');
    fireEvent.click(within(row).getByRole('button'));
    const sheet = within(screen.getByRole('dialog', { name: 'Triceps' }));
    expect(sheet.getByText('21 sets · last 12 weeks')).toBeInTheDocument();
    expect(sheet.getByText(/Helped by/)).toBeInTheDocument();
    expect(sheet.getByRole('button', { name: /Bench Press/ })).toHaveTextContent('21');
  });
});

describe('the routines', () => {
  const routines = () => within(screen.getByTestId('routines-card'));
  const step = (id, exerciseId, exerciseName) => ({ id, exerciseId, exerciseName });
  const PUSH = { id: 3, name: 'Push Day', exercises: [step(31, 1, 'Bench Press')] };
  const push = [routineRun(3, 'Push Day')];

  it('is not there when none was done in the period', () => {
    renderTrends(twiceAWeek);
    expect(screen.queryByTestId('routines-card')).not.toBeInTheDocument();
  });

  it('says how often, when last and what is up, and opens its page', () => {
    useRoutines.mockReturnValue(routinesAnswer({ routines: [PUSH] }));
    renderTrends(twiceAWeek, { runs: { 1: push, 5: push, 8: push } });
    expect(routines().getByRole('heading', { name: 'Your routines · last 12 weeks' })).toBeInTheDocument();
    fireEvent.click(routines().getByRole('button', { name: /^Push Day 3 times ?· ?yesterday.* 1 of 1 exercise up$/ }));
    expect(whereabouts()).toEqual({ pathname: '/app/trends/routine/3', state: { from: 'trends' } });
  });

  // 2.7's end user test, NUM-F11: the listed one deleted, the program's own copy read as the same routine twice.
  it('says which program a routine is in, where another has its name', () => {
    const copy = { id: 9, name: 'Push Day', programId: 4, listedRoutineId: 3, exercises: [step(91, 1, 'Bench Press')] };
    useRoutines.mockReturnValue(routinesAnswer({ routines: [copy] }));
    const inProgram = [{ ...routineRun(9, 'Push Day'), program: { id: 4, name: 'Spring Build', week: 1 } }];
    renderTrends(twiceAWeek, { runs: { 1: inProgram, 5: push } });
    const rows = routines().getAllByRole('button', { name: /^Push Day/ });
    expect(rows.map((r) => r.textContent.includes('in Spring Build'))).toEqual([true, false]);
  });

  it('shows three on a phone and the rest behind All, with a search once there are many', () => {
    const names = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'Upper'];
    renderTrends(twiceAWeek, { runs: { 1: names.map((name, i) => routineRun(i + 1, name)) } });
    expect(routines().getAllByRole('listitem')).toHaveLength(3);
    fireEvent.click(routines().getByRole('button', { name: 'All 8 routines' }));
    const sheet = within(screen.getByRole('dialog', { name: 'Your routines' }));
    expect(sheet.getAllByRole('listitem')).toHaveLength(8);
    fireEvent.change(sheet.getByRole('searchbox', { name: 'Search your routines' }), { target: { value: 'upp' } });
    expect(sheet.getAllByRole('listitem')).toHaveLength(1);
    fireEvent.change(sheet.getByRole('searchbox', { name: 'Search your routines' }), { target: { value: 'zzz' } });
    expect(sheet.getByText('None of your routines match.')).toBeInTheDocument();
    fireEvent.change(sheet.getByRole('searchbox', { name: 'Search your routines' }), { target: { value: 'upp' } });
    fireEvent.click(sheet.getByRole('button', { name: /^Upper/ }));
    expect(whereabouts().pathname).toBe('/app/trends/routine/8');
    goBack();
    expect(screen.getByRole('searchbox', { name: 'Search your routines' })).toHaveValue('upp');
  });
});

describe('Worth a look', () => {
  it('is not there when there is nothing to say', () => {
    renderTrends(twiceAWeek);
    expect(screen.queryByTestId('worth-a-look')).not.toBeInTheDocument();
  });

  it('states a fact and opens what it is about', () => {
    renderTrends(every(7, 154, 0, (day) => ({ 1: [lift(day > 98 ? 95 : 135, 8)] })));
    const card = within(screen.getByTestId('worth-a-look'));
    fireEvent.click(card.getByRole('button', { name: 'Bench Press has been level for 14 weeks Your best: 135 lb × 8 on Sep 19' }));
    expect(whereabouts().pathname).toBe('/app/trends/exercise/1');
  });
});

it('opens a calendar day in History', () => {
  renderTrends(twiceAWeek);
  fireEvent.click(screen.getByTestId(`heat-${dayAgo(1)}`));
  fireEvent.click(screen.getByRole('button', { name: 'See workout' }));
  expect(whereabouts().state).toEqual({ historyDates: { from: dayAgo(1), to: dayAgo(1), backTo: 'Trends', backPath: '/app/trends' } });
});

describe('TrendsTab and the Free-tier window', () => {
  const windowStart = new Date(NOW - 90 * 864e5).toISOString();
  const clipped = { windowStart, hiddenSessions: 21, earliestHiddenAt: '2025-01-02T10:00:00Z' };
  const seen = twiceFor(12);

  beforeEach(() => useAuth.mockReturnValue({ account: { defaultUnit: 'lb', plan: 'FREE' } }));

  // Everybody starts on 12 weeks, which Free doesn't have (Nate, 2026-12-30: nearly its 90 days), so it opens on
  // the 90. 4 weeks is whole inside the window: "Last 90 days" over it would be false. The calendar and the records
  // still stop at the window, so the heading is there on every range.
  it('names the range when it is whole, and the window when it is not', () => {
    const { unmount } = renderTrends(seen, { window: clipped });
    expect(screen.queryByRole('button', { name: '12 weeks' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: '90 days' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: 'Last 90 days 21 earlier workouts' })).toBeInTheDocument();
    unmount();
    setState({ trendsRangeWeeks: 4 });
    renderTrends(seen, { window: clipped });
    expect(screen.getByRole('button', { name: 'Last 4 weeks 21 earlier workouts' })).toBeInTheDocument();
  });

  it('claims no comparison it cannot see, and no longest streak', () => {
    renderTrends(seen, { window: clipped });
    expect(activity().getByText(/^About 2 workouts a week$/)).toBeInTheDocument();
    fireEvent.click(activity().getByRole('button', { name: /weeks in a row/ }));
    expect(screen.queryByText('Your longest')).not.toBeInTheDocument();
  });

  // Widening the range is exactly what the window clips, so it cannot reach what is behind it.
  it('does not send a household whose workouts are all behind the window round in a circle', () => {
    renderTrends({}, { window: clipped });
    expect(screen.getByText('No workouts in the last 90 days')).toBeInTheDocument();
    expect(screen.getByText(/Earlier training is part of your full history/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /See / })).not.toBeInTheDocument();
  });
});

// Nate, 2026-12-29, version A: the program being done, in one row under the chart.
describe('the program they are doing', () => {
  const at = (day) => new Date(`${dayAgo(day)}T13:00:00`).toISOString();
  const done = (day, lap) => ({ key: `k${day}`, kind: 'DONE', lap, workoutId: 11, routineName: 'Push Day', happenedAt: at(day) });
  const program = (entries, over) => ({
    id: 4, name: 'Home Strength', timesAround: 3, workouts: [{ id: 11, week: 1, routineId: 3, name: 'Push Day' }],
    mine: { startedAt: at(20), endedAt: null, trainingDays: null, entries, ...over },
  });
  const log = { 15: { 1: [lift(100, 5)] }, 8: { 1: [lift(110, 5)] }, 1: { 1: [lift(120, 5)] } };
  const runs = Object.fromEntries(Object.keys(log).map((day) => [day, [routineRun(3, 'Push Day')]]));
  const show = (programs) => {
    useAuth.mockReturnValue({ account: { defaultUnit: 'lb', earlyAccess: ['programs'] } });
    listPrograms.mockResolvedValue(programs);
    renderTrends(log, { runs });
  };
  const card = () => screen.findByTestId('program-card');

  it('says the week, what is done and what went up, and opens its page', async () => {
    show([program([done(15, 1), done(8, 2)])]);
    expect(await card()).toHaveTextContent(/Your program.*Home Strength.*Week 3 of 3 · 2 of 3 done.*1 of 1 up since week 1/);
    fireEvent.click(within(await card()).getByRole('button'));
    expect(whereabouts()).toMatchObject({ pathname: '/app/routines/program/4', state: { from: 'trends' } });
  });

  it('stays once it is finished', async () => {
    show([program([done(15, 1), done(8, 2), done(1, 3)])]);
    expect(await card()).toHaveTextContent(/Finished Dec 25 · 3 workouts/);
  });

  it('is not there for one never started or stopped', async () => {
    show([program([], { endedAt: at(2) }), { ...program([]), id: 5, mine: null }]);
    await act(async () => {});
    expect(listPrograms).toHaveBeenCalled();
    expect(screen.queryByTestId('program-card')).toBeNull();
  });
});
