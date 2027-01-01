import { onlineManager } from '@tanstack/react-query';
import { fireEvent, screen, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderWithQuery } from '../../test/queryWrapper';
import { CATALOG, NOW, lift, sessionsOf } from '../../test/trendsHistory';
import Whereabouts from '../../test/Whereabouts';
import { digestSessions } from '../../utils/statsFromHistory';
import { useStatsFromHistory } from '../../hooks/useStatsFromHistory';
import FamilyPage from './FamilyPage';
import { facts } from '../../test/facts';

// Everything under each person's History is real: the sums, the board and the journal (utils/familyPage.js).
const state = vi.hoisted(() => ({ account: null, people: [], selectPerson: null }));
vi.mock('../../context/AuthContext', () => ({ useAuth: () => ({ account: state.account, people: state.people }) }));
vi.mock('../../context/AppStateContext', () => ({ useAppState: () => ({ selectPerson: state.selectPerson }) }));
vi.mock('../../hooks/useAccountAccess', () => ({ useAccountAccess: () => ({ visiblePeople: state.people }) }));
vi.mock('../../hooks/useExercises', () => ({ useExercises: () => ({ exercises: CATALOG }) }));
vi.mock('../../hooks/useStatsFromHistory', async (original) => ({ ...(await original()), useStatsFromHistory: vi.fn() }));
// Body weight and check-ins are private to each person and never belong on this page (family-page.md). These
// stand in for every way the app reads them, each answering with a weight the page could be caught showing.
const privateReads = vi.hoisted(() => ({ weights: vi.fn(), bodyWeights: vi.fn(), checkIns: vi.fn() }));
vi.mock('../../hooks/useBodyWeights', () => ({ useBodyWeights: privateReads.weights }));
vi.mock('../../api/bodyWeights', async (original) => ({ ...(await original()), listBodyWeights: privateReads.bodyWeights }));
vi.mock('../../api/checkIns', async (original) => ({ ...(await original()), listCheckIns: privateReads.checkIns }));

const DAD = { id: 1, name: 'Dad' };
const SAM = { id: 2, name: 'Sam' };
const LILY = { id: 3, name: 'Lily' };

const run = (group) => ({ routineId: 7, routineName: 'Family Legs', seconds: 2700, parts: null, ...(group && { groupKey: group }) });
const bench = (weight) => ({ 1: [lift(weight, 5)] });
const ready = (log, runs = {}, historyWindow = null) => ({ digests: [digestSessions(sessionsOf(log, runs))], status: 'ready', historyWindow });
const UNAVAILABLE = { digests: [], status: 'unavailable', historyWindow: null };
const LOADING = { digests: [], status: 'loading', historyWindow: null };

// Wednesday (3 days ago) together, and each on their own before it. Today is Saturday Dec 26 2026.
const HOUSE = {
  1: ready({ 30: bench(100), 3: bench(120), 1: bench(110) }, { 3: [run('wed')] }),
  2: ready({ 30: bench(40), 3: bench(40) }, { 3: [run('wed')] }),
  3: ready({}),
};

function renderFamily(feeds = HOUSE, { path = '/app/family' } = {}) {
  useStatsFromHistory.mockImplementation((personId) => feeds[personId] ?? LOADING);
  return renderWithQuery(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/app/family" element={<FamilyPage />} />
        <Route path="*" element={null} />
      </Routes>
      <Whereabouts />
    </MemoryRouter>,
  );
}
const whereabouts = () => JSON.parse(screen.getByTestId('whereabouts').textContent);
const card = (title) => within(screen.getByRole('heading', { name: title }).closest('.card'));

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: NOW });
  state.account = { plan: 'PLUS', defaultUnit: 'lb' };
  state.people = [DAD, SAM, LILY];
  state.selectPerson = vi.fn();
});
afterEach(() => vi.useRealTimers());

describe('FamilyPage', () => {
  // 2.7's end user test, GAP-F3: without signal it left out what waits, and didn't say so.
  it('says without signal how old it is', () => {
    onlineManager.setOnline(false);
    const from = (feed) => ({ ...feed, updatedAt: NOW });
    renderFamily({ 1: from(HOUSE[1]), 2: from(HOUSE[2]), 3: from(HOUSE[3]) });
    expect(screen.getByText(/^Offline: data as of/)).toBeInTheDocument();
    onlineManager.setOnline(true);
  });

  it('shows the time together, this week, each person’s own progress, and the days', () => {
    renderFamily();
    expect(screen.getByRole('heading', { level: 1, name: 'Family' })).toBeInTheDocument();

    expect(card('Time together').getByText('1 workout together')).toBeInTheDocument();
    expect(card('Time together').getByText('45')).toBeInTheDocument();

    const week = card('This week');
    expect(week.getByText('3')).toBeInTheDocument();
    expect(week.getByText('Together once')).toBeInTheDocument();
    expect(week.getByText('Dad trained Wednesday with Sam and Friday.')).toBeInTheDocument();
    expect(week.getByText('Lily hasn’t trained this week.')).toBeInTheDocument();

    const since = card('Since they started');
    expect(since.getByRole('button', { name: 'Dad, Bench Press: from 100 to 120 lb. Open in Trends.' })).toBeInTheDocument();
    // Sam's has not gone up, so Sam has no line: nobody is shown standing still beside someone who isn't.
    expect(since.queryByText('Sam')).toBeNull();

    const wednesday = within(screen.getByRole('region', { name: /^Wednesday/ }));
    expect(wednesday.getByText('Family Legs')).toBeInTheDocument();
    expect(wednesday.getByText(facts('Dad and Sam together · 45 min'))).toBeInTheDocument();
    expect(wednesday.getByText('New PR')).toBeInTheDocument();
  });

  it('never puts a count beside a name', () => {
    renderFamily();
    for (const row of document.querySelectorAll('.family-who')) expect(row.textContent).toMatch(/^[A-Z]?(Dad|Sam|Lily)$/);
  });

  it('opens a workout in History as the person whose it is', () => {
    renderFamily();
    fireEvent.click(within(screen.getByRole('region', { name: 'Yesterday' })).getByRole('button', { name: /Dad/ }));
    expect(state.selectPerson).toHaveBeenCalledWith(1);
    expect(whereabouts()).toMatchObject({ pathname: '/app/history', state: { historyRevealSessionId: 999 } });
  });

  it('opens a person’s exercise on Trends as that person', () => {
    renderFamily();
    fireEvent.click(screen.getByRole('button', { name: /^Dad, Bench Press/ }));
    expect(state.selectPerson).toHaveBeenCalledWith(1);
    expect(whereabouts()).toMatchObject({ pathname: '/app/trends/exercise/1', state: { from: 'family' } });
  });

  it('goes back a week and forward again', () => {
    renderFamily();
    expect(screen.getByRole('button', { name: 'Later week' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Earlier week' }));
    expect(screen.queryByRole('heading', { name: 'This week' })).toBeNull();
    expect(screen.getByText('A week off')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Later week' }));
    expect(screen.getByRole('heading', { name: 'This week' })).toBeInTheDocument();
  });

  it('says how time together starts for a family that has not trained together yet', () => {
    renderFamily({ 1: ready({ 1: bench(100) }), 2: ready({ 2: bench(40) }), 3: ready({}) });
    expect(card('Time together').getByText(/Start a routine for two or more of you/)).toBeInTheDocument();
    expect(screen.queryByText('Trained together')).toBeNull();
  });

  it('says a fresh week, not a row of zeros', () => {
    renderFamily({ 1: ready({ 10: bench(100) }), 2: ready({}), 3: ready({}) });
    expect(card('This week').getByText('A fresh week')).toBeInTheDocument();
    expect(card('This week').queryByText('0')).toBeNull();
  });

  it('waits for everyone’s History before it shows a number', () => {
    renderFamily({ 1: HOUSE[1], 2: LOADING, 3: HOUSE[3] });
    expect(screen.getByLabelText('Loading')).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'This week' })).toBeNull();
  });

  describe('a device that has never held somebody’s History, with no connection', () => {
    it('names them and leaves them out, instead of showing them as not training', () => {
      renderFamily({ 1: HOUSE[1], 2: UNAVAILABLE, 3: HOUSE[3] });
      expect(screen.getByText('Sam’s workouts need a connection the first time, so they aren’t counted here yet.')).toBeInTheDocument();
      expect(card('This week').queryByText(/^Sam/)).toBeNull();
      expect(card('This week').getByText('Dad trained Wednesday and Friday.')).toBeInTheDocument();
    });

    it('says the page needs a connection when it has nobody’s', () => {
      renderFamily({ 1: UNAVAILABLE, 2: UNAVAILABLE, 3: UNAVAILABLE });
      expect(screen.getByText('Family needs a connection the first time')).toBeInTheDocument();
      expect(screen.queryByText('Nothing here yet')).toBeNull();
    });
  });

  it('says so for a household nobody has trained in yet', () => {
    renderFamily({ 1: ready({}), 2: ready({}), 3: ready({}) });
    expect(screen.getByText('Nothing here yet')).toBeInTheDocument();
  });

  describe('on Free, with more saved than the device holds', () => {
    const windowStart = new Date(NOW - 90 * 864e5).toISOString();
    const free = (hiddenSessions) => ({ windowStart, hiddenSessions, earliestHiddenAt: '2026-01-05T12:00:00Z' });
    // Four workouts each, so a new exercise in the fourth would be called a first time on a device with it all.
    const fourth = { 1: [lift(120, 5)], 2: [lift(50, 10)] };
    const log = (first) => ({ 30: bench(first), 20: bench(first), 10: bench(first), 3: fourth });
    const feeds = {
      1: ready(log(100), { 3: [run('wed')] }, free(40)),
      2: ready(log(40), { 3: [run('wed')] }, free(2)),
      3: ready({}, {}, free(0)),
    };

    beforeEach(() => {
      state.account = { plan: 'FREE', defaultUnit: 'lb' };
    });

    it('is the same page over the window, said once, with nothing locked', () => {
      renderFamily(feeds);
      expect(screen.getByRole('button', { name: /Last 90 days.*42 earlier workouts/ })).toBeInTheDocument();
      expect(card('Time together').getByText('Last 90 days')).toBeInTheDocument();
      expect(screen.getByRole('heading', { name: 'In the last 90 days' })).toBeInTheDocument();
      expect(screen.queryByRole('heading', { name: 'Since they started' })).toBeNull();
      expect(screen.queryByText(/Plus/)).toBeNull();
    });

    it('leaves out a first time, which it cannot know', () => {
      renderFamily(feeds);
      expect(screen.queryByText(/First time doing/)).toBeNull();
    });

    it('is the whole page for a Free household still inside the window', () => {
      renderFamily({ 1: ready(log(100), { 3: [run('wed')] }, free(0)), 2: ready(log(40), { 3: [run('wed')] }, free(0)), 3: ready({}, {}, free(0)) });
      expect(screen.getByRole('heading', { name: 'Since they started' })).toBeInTheDocument();
      expect(screen.getAllByText(/First time doing Calf Raise/)).toHaveLength(2);
      expect(card('Time together').getByText('Last 12 months')).toBeInTheDocument();
    });
  });

  describe('what stays private to each person', () => {
    const WEIGH_IN = { date: '2026-12-23', weight: 187.4, unit: 'lb' };
    const CHECK_IN = { id: 9, enteredAt: '2026-12-23T08:00:00Z', bodyWeight: 187.4, bodyWeightUnit: 'lb', note: 'Down two pounds' };

    beforeEach(() => {
      privateReads.weights.mockReturnValue({ entries: [WEIGH_IN], loading: false, unavailable: false, updatedAt: NOW });
      privateReads.bodyWeights.mockResolvedValue([WEIGH_IN]);
      privateReads.checkIns.mockResolvedValue([CHECK_IN]);
      state.people = [{ ...DAD, bodyWeightOn: true }, { ...SAM, bodyWeightOn: true }, LILY];
    });

    it('never reads or shows anyone’s body weight or check-ins, even for people who track theirs', () => {
      const { container } = renderFamily();
      expect(card('This week').getByText('Together once')).toBeInTheDocument();

      expect(privateReads.weights).not.toHaveBeenCalled();
      expect(privateReads.bodyWeights).not.toHaveBeenCalled();
      expect(privateReads.checkIns).not.toHaveBeenCalled();
      expect(container).not.toHaveTextContent('187.4');
      expect(container).not.toHaveTextContent(/body ?weight|weigh-in|check-in/i);
    });
  });

  describe('who it is for', () => {
    const lands = () => whereabouts().pathname;

    it('sends a trainer’s practice to Log', () => {
      state.account = { plan: 'PRO' };
      renderFamily();
      expect(lands()).toBe('/app/log');
    });

    it('sends one person to Log', () => {
      state.people = [DAD];
      renderFamily();
      expect(lands()).toBe('/app/log');
    });

    it('sends a sign-in that cannot see everyone to Log', () => {
      state.account = { plan: 'PLUS', membersSeeEveryone: false };
      renderFamily();
      expect(lands()).toBe('/app/log');
    });
  });
});
