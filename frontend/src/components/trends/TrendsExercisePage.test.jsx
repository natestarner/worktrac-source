import { fireEvent, screen, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderWithQuery } from '../../test/queryWrapper';
import { CATALOG, NOW, dayAgo, every, hold, lift, run, statsReady } from '../../test/trendsHistory';
import Whereabouts from '../../test/Whereabouts';
import TrendsExercisePage from './TrendsExercisePage';
import { useAppState } from '../../context/AppStateContext';
import { useAuth } from '../../context/AuthContext';
import { useHistoryWindow } from '../../hooks/useHistoryWindow';
import { useStatsFromHistory } from '../../hooks/useStatsFromHistory';

vi.mock('../../context/AppStateContext', () => ({ useAppState: vi.fn() }));
vi.mock('../../context/AuthContext', () => ({ useAuth: vi.fn() }));
vi.mock('../../hooks/useHistoryWindow', () => ({ useHistoryWindow: vi.fn() }));
vi.mock('../../hooks/useExercises', () => ({ useExercises: () => ({ exercises: CATALOG }) }));
vi.mock('../../hooks/useStatsFromHistory', async (original) => ({ ...(await original()), useStatsFromHistory: vi.fn() }));

let state;
function renderPage(log, id, { metric = 'est1rm', weeks = 12, window: historyWindow = null, from, pickedWorkout, stats } = {}) {
  state = {
    activePersonId: 7,
    trendsRangeWeeks: weeks,
    setTrendsRange: vi.fn(),
    trendsExerciseMetric: metric,
    setTrendsExerciseMetric: vi.fn(),
  };
  useAppState.mockReturnValue(state);
  useHistoryWindow.mockReturnValue({ historyWindow });
  useStatsFromHistory.mockReturnValue({ ...statsReady(log, historyWindow), ...stats });
  return renderWithQuery(
    <MemoryRouter initialEntries={[{ pathname: `/app/trends/exercise/${id}`, state: from ? { from, pickedWorkout } : null }]}>
      <Routes>
        <Route path="/app/trends/exercise/:exerciseId" element={<TrendsExercisePage />} />
        <Route path="*" element={null} />
      </Routes>
      <Whereabouts />
    </MemoryRouter>,
  );
}
const whereabouts = () => JSON.parse(screen.getByTestId('whereabouts').textContent);
const chart = () => within(screen.getByTestId('exercise-progress'));
const records = () =>
  within(screen.getByTestId('exercise-records')).getAllByRole('listitem').map((row) => row.textContent.replace(/\s+/g, ' ').trim());

const BENCH = {
  1: { 1: { sets: [lift(150, 5), lift(130, 8)], note: 'Belt on for the last one.' }, 3: [lift(0, 9)] },
  8: { 1: [lift(140, 5)] },
  15: { 1: { sets: [lift(145, 5)], note: 'Felt easy.' } },
  22: { 1: [lift(135, 5)] },
};

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: NOW });
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
  useAuth.mockReturnValue({ account: { defaultUnit: 'lb' } });
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe('an exercise’s page on Trends', () => {
  it('opens on the latest workout, with its note and the way to it', () => {
    renderPage(BENCH, 1);
    expect(chart().getByRole('heading', { name: 'Latest · Dec 25' })).toBeInTheDocument();
    expect(chart().getByTestId('exercise-figure')).toHaveTextContent('175 lb est. 1RM');
    expect(chart().getByText('New PR')).toBeInTheDocument();
    expect(chart().getByText('Belt on for the last one.')).toBeInTheDocument();
    fireEvent.click(chart().getByRole('button', { name: /2 sets · best 150 lb × 5 See workout/ }));
    expect(whereabouts()).toEqual({
      pathname: '/app/history',
      state: { historyDates: { from: dayAgo(1), to: dayAgo(1), backTo: 'Bench Press', backPath: '/app/trends/exercise/1' } },
    });
  });

  it('reads any workout along the line, from the keyboard too', () => {
    renderPage(BENCH, 1);
    const line = chart().getByRole('slider', { name: 'Workout on the chart' });
    expect(line).toHaveAttribute('aria-valuenow', '4');
    fireEvent.keyDown(line, { key: 'ArrowLeft' });
    expect(chart().getByRole('heading', { name: 'Fri, Dec 18' })).toBeInTheDocument();
    expect(line.getAttribute('aria-valuetext')).toMatch(/^Dec 18: .* lb$/);
    // No note that day, so no note is left standing from another.
    expect(chart().queryByText('Belt on for the last one.')).not.toBeInTheDocument();
    fireEvent.keyDown(line, { key: 'ArrowLeft' });
    expect(line.getAttribute('aria-valuetext')).toMatch(/new record$/);
    expect(chart().getByText('Felt easy.')).toBeInTheDocument();
    fireEvent.keyDown(line, { key: 'Home' });
    expect(chart().getByText('The first on the chart.')).toBeInTheDocument();
  });

  it('reads the workout nearest a tap', () => {
    renderPage(BENCH, 1);
    const line = chart().getByRole('slider', { name: 'Workout on the chart' });
    line.getBoundingClientRect = () => ({ left: 0, width: 300 });
    fireEvent.pointerDown(line, { clientX: 95 });
    expect(line).toHaveAttribute('aria-valuenow', '2');
  });

  it('marks records and notes on the line', () => {
    renderPage(BENCH, 1);
    expect(chart().getAllByTestId('exercise-dot').map((dot) => dot.hasAttribute('data-record'))).toEqual([false, true, false, true]);
    expect(chart().getAllByTestId('note-mark')).toHaveLength(2);
  });

  it('shows its records whatever the range, each opening its workout', () => {
    renderPage({ ...BENCH, 300: { 1: [lift(225, 1)] } }, 1);
    expect(records()).toEqual([
      expect.stringMatching(/^Best est\. 1RM Mar 1 225 lb 225 lb × 1$/),
      expect.stringMatching(/^Heaviest weight Mar 1 225 lb × 1$/),
      expect.stringMatching(/^Most volume in a workout Dec 25 1,790 lb$/),
      expect.stringMatching(/^Best set volume Dec 25 1,040 lb$/),
      expect.stringMatching(/^Most reps in a set Dec 25 8 reps at 130 lb$/),
    ]);
    fireEvent.click(screen.getByRole('button', { name: /^Heaviest weight/ }));
    expect(whereabouts().state.historyDates).toMatchObject({ from: dayAgo(300), to: dayAgo(300) });
  });

  // Nate kept this row knowing its ends repeat two records (2026-12-26); three counts is when it says something new.
  it('gives the best at each rep count once there are three', () => {
    const { unmount } = renderPage(BENCH, 1);
    expect(screen.queryByText(/Best at each rep count/i)).not.toBeInTheDocument();
    unmount();
    renderPage({ ...BENCH, 2: { 1: [lift(160, 3), lift(100, 12)] } }, 1);
    const card = screen.getByText(/Best at each rep count/i).closest('.card');
    expect(within(card).getAllByRole('listitem').map((li) => li.textContent.replace(/\s+/g, ' '))).toEqual([
      '3 reps 160 Dec 24',
      '5 reps 150 Dec 25',
      '8 reps 130 Dec 25',
      '12 reps 100 Dec 24',
    ]);
  });

  // trendsHistory.js numbers a workout 1000 less its days ago: Dec 11.
  const SESSION = 985;
  it('opened on one workout, reads it and sends its history to it', () => {
    renderPage(BENCH, 1, { from: 'history', pickedWorkout: SESSION });
    expect(chart().getByRole('heading', { name: /Dec 11/ })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'All 4 workouts' }));
    expect(whereabouts().state).toEqual({
      historyExerciseFilter: { exerciseId: 1, exerciseName: 'Bench Press', fromTrends: true },
      historyRevealSessionId: SESSION,
    });
  });

  it('goes to its history', () => {
    renderPage(BENCH, 1);
    fireEvent.click(screen.getByRole('button', { name: 'All 4 workouts' }));
    expect(whereabouts()).toEqual({
      pathname: '/app/history',
      state: { historyExerciseFilter: { exerciseId: 1, exerciseName: 'Bench Press', fromTrends: true } },
    });
  });

  // Nate, 2026-12-30: "the dropdown on the name is really confusing", and no "Next exercise" at the bottom.
  it('is about one exercise: its name is only a name, and nothing on it opens another', () => {
    renderPage(BENCH, 1);
    const name = screen.getByRole('heading', { name: 'Bench Press' });
    expect(name).toBeVisible();
    expect(name).not.toHaveClass('sr-only');
    expect(name.closest('.exercise-head').querySelector('button')).toBeNull();
    expect(screen.queryByText(/Next exercise/)).not.toBeInTheDocument();
    expect(screen.queryByText('Pull-up')).not.toBeInTheDocument();
  });

  // Nate, 2026-12-29: chart first, then the recent workouts, then the records.
  it('lists the last three workouts under the chart, over the records, each opening its day', () => {
    renderPage(BENCH, 1, { from: 'log' });
    const recent = screen.getByTestId('recent-workouts');
    const follows = (a, b) => Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
    expect(follows(screen.getByTestId('exercise-progress'), recent)).toBe(true);
    expect(follows(recent, screen.getByTestId('exercise-records'))).toBe(true);
    const rows = within(recent).getAllByRole('listitem');
    expect(rows.map((row) => row.querySelector('b').textContent)).toEqual(['Yesterday', 'Fri, Dec 18', 'Fri, Dec 11']);
    expect(rows[0]).toHaveTextContent('150lb×5');
    expect(rows[0]).toHaveTextContent('Belt on for the last one.');
    expect(rows.map((row) => within(row).queryByRole('img', { name: 'New PR' }) != null)).toEqual([true, false, true]);
    fireEvent.click(within(rows[1]).getByRole('button'));
    expect(whereabouts().state).toEqual({ historyDates: { from: dayAgo(8), to: dayAgo(8), backTo: 'Bench Press', backPath: '/app/trends/exercise/1' }, from: 'log' });
  });

  it('offers all of them only when there are more, and says so on Free', () => {
    const { unmount } = renderPage(BENCH, 1, { window: { windowStart: dayAgo(90), hiddenCount: 0 } });
    expect(screen.getByRole('button', { name: /^All 4 from the last 9[01] days$/ })).toBeInTheDocument();
    unmount();
    renderPage({ 2: { 1: [lift(100, 5)] }, 9: { 1: [lift(95, 5)] } }, 1);
    expect(within(screen.getByTestId('recent-workouts')).getAllByRole('listitem')).toHaveLength(2);
    expect(screen.queryByRole('button', { name: /^All \d/ })).toBeNull();
  });

  it('keeps the recent workouts whatever the range', () => {
    renderPage({ 200: { 1: [lift(100, 5)] } }, 1, { weeks: 4 });
    expect(screen.getByText('Not done in the last 4 weeks')).toBeInTheDocument();
    expect(within(screen.getByTestId('recent-workouts')).getAllByRole('listitem')).toHaveLength(1);
  });

  it('names where Back goes', () => {
    const { unmount } = renderPage(BENCH, 1, { from: 'history' });
    expect(screen.getByRole('button', { name: /History$/ })).toBeInTheDocument();
    unmount();
    const logging = renderPage(BENCH, 1, { from: 'log' });
    expect(screen.getByRole('button', { name: '← Back to logging' })).toBeInTheDocument();
    logging.unmount();
    renderPage(BENCH, 1);
    fireEvent.click(screen.getByRole('button', { name: /Trends$/ }));
    expect(whereabouts().pathname).toBe('/app/trends');
  });
});

describe('what each kind of exercise shows', () => {
  const tiles = () => within(chart().getByRole('group', { name: 'Exercise metric' })).getAllByRole('button').map((b) => b.textContent);

  it('a hold is times, never a weight or reps', () => {
    renderPage({ 1: { 4: [hold(60), hold(75)] }, 5: { 4: [hold(60)] } }, 4);
    expect(tiles()).toEqual(['1:15 Longest time', '2:15 Total time']);
    expect(screen.getByTestId('exercise-progress')).not.toHaveTextContent(/lb|rep/);
    expect(records()).toEqual([expect.stringMatching(/^Longest time/), expect.stringMatching(/^Most time in a workout/)]);
  });

  it('a run is distance, pace and time', () => {
    renderPage({ 1: { 5: [run(3, 1500)] }, 5: { 5: [run(4, 2400)] } }, 5, { metric: 'bestPace' });
    expect(tiles()).toEqual(['3 Distance', '8:20 Pace', '25:00 Time']);
    expect(chart().getByText('1:40 faster')).toBeInTheDocument();
    expect(chart().getByRole('button', { name: /1 set · 3 mi in 25:00/ })).toBeInTheDocument();
    expect(records()[0]).toMatch(/^Longest distance Dec 21 4 mi/);
  });

  it('an assisted machine is its help, the least of it the record, and no volume record', () => {
    const helped = (weight, reps) => ({ ...lift(weight, reps), assisted: true });
    renderPage({ 1: { 3: [helped(40, 5), helped(60, 12)] }, 5: { 3: [helped(60, 8)] } }, 3);
    expect(tiles()).toEqual(['40 Least help', '17 Total reps']);
    expect(chart().getByTestId('exercise-figure')).toHaveTextContent('40 lb of help');
    expect(chart().getByText('New PR')).toBeInTheDocument();
    expect(chart().getByRole('button', { name: /2 sets · 40 lb help × 5/ })).toBeInTheDocument();
    expect(records()).toEqual([
      expect.stringMatching(/^Least help Dec 25 40 lb × 5/),
      expect.stringMatching(/^Most reps in a set Dec 25 12 reps with 60 lb of help/),
    ]);
    expect(screen.getByTestId('exercise-records')).not.toHaveTextContent(/lifted/);
  });

  it('a bodyweight exercise is reps, and the metric chosen for lifts is left as it was', () => {
    renderPage({ 1: { 3: [lift(0, 9)] }, 5: { 3: [lift(0, 8)] } }, 3, { metric: 'heaviest' });
    expect(tiles()).toEqual(['9 Most reps', '9 Total reps']);
    expect(state.setTrendsExerciseMetric).not.toHaveBeenCalled();
    fireEvent.click(chart().getByRole('button', { name: /Total reps/ }));
    expect(state.setTrendsExerciseMetric).toHaveBeenCalledWith('totalReps');
  });
});

describe('when there is little or nothing to draw', () => {
  it('says one workout is one workout', () => {
    renderPage({ 1: { 1: [lift(135, 5)] } }, 1);
    expect(chart().getByText('One workout here so far. Log it again to start the line.')).toBeInTheDocument();
    expect(chart().queryByText('New PR')).not.toBeInTheDocument();
  });

  it('says when it was last done, keeps its records, and offers everything', () => {
    renderPage({ 120: { 1: [lift(135, 5)] } }, 1);
    expect(chart().getByText('Not done in the last 12 weeks')).toBeInTheDocument();
    expect(chart().getByText('The last time was Aug 28.')).toBeInTheDocument();
    expect(records()).toHaveLength(5);
    fireEvent.click(chart().getByRole('button', { name: 'See everything' }));
    expect(state.setTrendsRange).toHaveBeenCalledWith(260);
  });

  it('knows an exercise nobody has logged, and an address that is no exercise', () => {
    const { unmount } = renderPage(BENCH, 2);
    expect(screen.getByText('Nothing logged for Calf Raise')).toBeInTheDocument();
    unmount();
    renderPage(BENCH, 'nonsense');
    expect(screen.getByText('Nothing logged for this exercise')).toBeInTheDocument();
  });

  // The same honest answer Trends itself gives, on a device that has never held this person's History.
  it('says it needs a connection rather than that nothing was logged', () => {
    renderPage({}, 1, { stats: { digests: [], status: 'unavailable', isPaused: true } });
    expect(screen.getByText('Trends need a connection')).toBeInTheDocument();
    expect(screen.queryByText(/Nothing logged/)).not.toBeInTheDocument();
  });

  it('shows a skeleton only while History is on its way', () => {
    renderPage({}, 1, { stats: { digests: [], status: 'loading' } });
    expect(screen.getByTestId('trends-exercise-skeleton')).toBeInTheDocument();
  });
});

it('says on Free that the records are the last 90 days’', () => {
  const windowStart = new Date(NOW - 90 * 864e5).toISOString();
  renderPage(every(5, 80, 0, () => ({ 1: [lift(160, 3), lift(150, 5), lift(100, 12)] })), 1, {
    window: { windowStart, hiddenSessions: 3 },
  });
  expect(screen.getByRole('heading', { name: 'Records · last 90 days' })).toBeInTheDocument();
  expect(screen.getByText(/Best at each rep count/i)).toHaveTextContent('last 90 days');
});

// A timed routine's bodyweight step saved with its time and no reps (Nate, 2026-12-30: "when I tap on air squats, it
// takes me to glute bridge but shows the air squat image").
describe('an exercise with nothing to chart', () => {
  const unwritten = { ...lift(0, 0), repsNotRecorded: true, elapsedSeconds: 30 };

  it('is still named as itself', () => {
    renderPage({ 0: { 1: [lift(150, 5)], 3: [unwritten] } }, 3, { from: 'history', weeks: 4 });
    expect(screen.getByRole('heading', { name: 'Pull-up' })).toBeInTheDocument();
    expect(screen.queryByText('Bench Press')).not.toBeInTheDocument();
  });

  it('says it was done and what is missing, never "Not done", and shows the sets', () => {
    renderPage({ 0: { 1: [lift(150, 5)], 3: [unwritten] } }, 3, { weeks: 4 });
    expect(chart().getByRole('heading', { name: 'Nothing to chart yet' })).toBeInTheDocument();
    expect(chart().getByText('Last done Dec 26, with no reps saved. Add them to see progress here.')).toBeInTheDocument();
    expect(chart().queryByRole('button')).toBeNull(); // a longer range has nothing more
    const rows = within(screen.getByTestId('recent-workouts')).getAllByRole('listitem');
    expect(rows).toHaveLength(1);
    expect(rows[0]).toHaveTextContent(/Today.*BW · 0:30/);
  });

  it('says so of a warm-up, and of a weight nobody saved', () => {
    const { unmount } = renderPage({ 1: { 3: [{ ...lift(0, 10), warmup: true }] } }, 3);
    expect(chart().getByText('Last done Dec 25, as a warm-up. Warm-ups aren’t charted.')).toBeInTheDocument();
    unmount();
    renderPage({ 1: { 1: [{ ...lift(0, 12), weightNotRecorded: true }] } }, 1);
    expect(chart().getByText('Last done Dec 25, with no weight saved. Add it to see progress here.')).toBeInTheDocument();
  });

  it('done this week without its reps, and with them before the range, offers the longer range', () => {
    renderPage({ 1: { 3: [unwritten] }, 60: { 3: [lift(0, 12)] } }, 3, { weeks: 4 });
    expect(chart().getByRole('heading', { name: 'Nothing to chart in the last 4 weeks' })).toBeInTheDocument();
    fireEvent.click(chart().getByRole('button', { name: 'See everything' }));
    expect(state.setTrendsRange).toHaveBeenCalledWith(260);
    const rows = within(screen.getByTestId('recent-workouts')).getAllByRole('listitem');
    expect(rows.map((row) => row.querySelector('.set-pill').textContent)).toEqual(['BW · 0:30', 'BW×12']);
  });
});
