import { onlineManager, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderWithQuery } from '../../test/queryWrapper';
import { toLocalDateStr } from '../../utils/datetime';
import HistoryTab from './HistoryTab';
import { useAppState } from '../../context/AppStateContext';
import { useAuth } from '../../context/AuthContext';
import { useHistory } from '../../hooks/useHistory';
import { useHistoryWindow } from '../../hooks/useHistoryWindow';
import { listPersonExercises } from '../../api/exercises';
import { listPrograms } from '../../api/programs';
import { formatTime } from '../../utils/datetime';

vi.mock('../../context/AppStateContext', () => ({ useAppState: vi.fn() }));
vi.mock('../../context/AuthContext', () => ({ useAuth: vi.fn() }));
vi.mock('../../hooks/useHistory', () => ({ useHistory: vi.fn() }));
vi.mock('../../hooks/useHistoryWindow', () => ({ useHistoryWindow: vi.fn() }));
const mockSaveAsRoutine = vi.fn();
vi.mock('../routines/useSaveAsRoutine', () => ({ useSaveAsRoutine: () => mockSaveAsRoutine }));
vi.mock('../../api/exercises', () => ({ listPersonExercises: vi.fn(), listExercises: vi.fn(async () => []) }));

vi.mock('../../api/programs', () => ({ listPrograms: vi.fn(async () => []) }));

const mockNavigate = vi.fn();
vi.mock('react-router-dom', async (importOriginal) => {
  const actual = await importOriginal();
  return { ...actual, useNavigate: () => mockNavigate };
});

function renderHistoryTab(routerProps) {
  return renderWithQuery(
    <MemoryRouter {...routerProps}>
      <HistoryTab />
    </MemoryRouter>,
  );
}

// Log a past workout and Export data live in History's ··· menu (Duet loop 4).
function openHistoryMenu() {
  fireEvent.click(screen.getByRole('button', { name: 'History actions' }));
}

describe('HistoryTab: save a workout as a routine', () => {
  const entry = (id, name) => ({ exerciseId: id, exerciseName: name, sets: [{ id, weight: 50, reps: 8, unit: 'lb' }] });
  const session = {
    id: 101,
    startedAt: '2026-07-01T12:00:00Z',
    endedAt: '2026-07-01T13:00:00Z',
    entries: [entry(1, 'Bench Press'), entry(2, 'Barbell Row')],
  };

  beforeEach(() => {
    vi.clearAllMocks();
    useAppState.mockReturnValue({ activePersonId: 7, startEditingSession: vi.fn() });
    useAuth.mockReturnValue({ people: [{ id: 7, name: 'Nate' }] });
    listPersonExercises.mockResolvedValue([]);
    useHistoryWindow.mockReturnValue({ historyWindow: null });
    useHistory.mockReturnValue({ loading: false, history: [session] });
  });

  // A search shows only the exercises that match; the routine is the whole workout.
  it('hands over the whole workout, a search or not', async () => {
    renderHistoryTab({ initialEntries: [{ pathname: '/', state: { historyExerciseFilter: { exerciseId: 1, exerciseName: 'Bench Press' } } }] });

    fireEvent.click(await screen.findByRole('button', { name: /^More: / }));
    expect(screen.queryByText('Barbell Row')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /^Save as a routine/ }));

    expect(mockSaveAsRoutine).toHaveBeenCalledWith(session.entries);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('is not there for somebody who can only look', async () => {
    useAuth.mockReturnValue({ people: [{ id: 7, name: 'Nate' }], membership: { accountRole: 'MEMBER', personId: 8 } });
    renderHistoryTab();

    await screen.findByText('Bench Press');
    expect(screen.queryByRole('button', { name: /^More: / })).toBeNull();
  });
});

describe('HistoryTab session notes', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useAppState.mockReturnValue({ activePersonId: 7, startEditingSession: vi.fn() });
    useAuth.mockReturnValue({ people: [{ id: 7, name: 'Nate' }] });
    listPersonExercises.mockResolvedValue([]);
    useHistoryWindow.mockReturnValue({ historyWindow: null });
  });

  it('shows the session note beneath the sets for an entry that has one', async () => {
    useHistory.mockReturnValue({
      loading: false,
      history: [
        {
          id: 101,
          startedAt: '2026-07-01T12:00:00Z',
          endedAt: '2026-07-01T13:00:00Z',
          entries: [
            {
              exerciseId: 1,
              exerciseName: 'Barbell Bench Press',
              sets: [{ weight: 135, reps: 8, unit: 'lb' }],
              note: 'Shoulder felt off today',
            },
          ],
        },
      ],
    });

    renderHistoryTab();

    expect(await screen.findByText('Shoulder felt off today')).toBeInTheDocument();
  });

  // Phase 1d: a workout done from a routine names it, with how long it took.
  it('names the routine a workout was done from, with its length', async () => {
    const entries = [{ exerciseId: 1, exerciseName: 'Barbell Bench Press', sets: [{ weight: 135, reps: 8, unit: 'lb' }] }];
    useHistory.mockReturnValue({
      loading: false,
      history: [
        { id: 101, startedAt: '2026-07-01T12:00:00Z', endedAt: '2026-07-01T12:52:00Z', routineName: 'Push Day', entries },
        { id: 102, startedAt: '2026-06-30T12:00:00Z', endedAt: '2026-06-30T12:40:00Z', routineName: null, entries },
      ],
    });

    renderHistoryTab();

    expect(await screen.findByText('Push Day')).toBeInTheDocument();
    expect(screen.getByText(/ · 52 min$/)).toBeInTheDocument();
    expect(document.querySelectorAll('.history-block-routine')).toHaveLength(1);
    // The line is only beside the workout that names a routine.
    expect([...document.querySelectorAll('.history-group')].map((g) => g.classList.contains('history-group--routine'))).toEqual([true, false]);
    expect(screen.queryByText('Also in this workout')).not.toBeInTheDocument();
  });

  // Nate, 2026-12-23: exercises logged outside the routine, which happens a lot in a self-paced one.
  it('groups what was added on the day under its own label, after the routine', async () => {
    const entry = (exerciseId, exerciseName, routineName) => ({
      exerciseId, exerciseName, routineName, sets: [{ weight: 50, reps: 8, unit: 'lb' }], note: null,
    });
    useHistory.mockReturnValue({
      loading: false,
      history: [
        {
          id: 101, startedAt: '2026-07-01T12:00:00Z', endedAt: '2026-07-01T12:52:00Z', routineName: 'Push Day',
          entries: [entry(1, 'Bench Press', 'Push Day'), entry(2, 'Bicep Curl', null), entry(3, 'Overhead Press', 'Push Day')],
        },
      ],
    });

    renderHistoryTab();

    await screen.findByText('Bench Press');
    const card = document.querySelector('.history-card').textContent;
    const order = ['Push Day', 'Bench Press', 'Overhead Press', 'Also in this workout', 'Bicep Curl'].map((t) => card.indexOf(t));
    expect(order).toEqual([...order].sort((a, b) => a - b));
    expect(order[0]).toBeGreaterThan(-1);
    // Nate, 2026-12-28: a line runs beside the routine's exercises, and never beside the added ones.
    const [push, added] = document.querySelectorAll('.history-group');
    expect(push).toHaveClass('history-group--routine');
    expect(added).toHaveTextContent('Also in this workout');
    expect(added).not.toHaveClass('history-group--routine');
  });

  // Nate, 2026-12-29: which program a workout belongs to shows in History, under the routine's name.
  describe('done in a program', () => {
    const done = (program) => ({
      id: 101, startedAt: '2026-07-01T12:00:00Z', endedAt: '2026-07-01T12:52:00Z', routineName: 'Full Body A',
      runs: [{ routineId: 1, routineName: 'Full Body A', program }],
      entries: [{ exerciseId: 1, exerciseName: 'Bench Press', routineName: 'Full Body A', sets: [{ weight: 50, reps: 8, unit: 'lb' }] }],
    });
    beforeEach(() => {
      useAuth.mockReturnValue({ account: { earlyAccess: ['programs'] }, people: [{ id: 7, name: 'Nate' }] });
      listPrograms.mockResolvedValue([{ id: 3, name: 'Home Strength', workouts: [], mine: null }]);
    });

    it('names it and the week as they were that day, and opens it', async () => {
      useHistory.mockReturnValue({ loading: false, history: [done({ id: 3, name: 'Dumbbells at Home', week: 4 })] });
      renderHistoryTab();
      const label = await screen.findByRole('button', { name: /^Full Body A/ });
      expect(label).toHaveTextContent('Full Body A Dumbbells at Home · Week 4');
      fireEvent.click(label);
      expect(mockNavigate).toHaveBeenCalledWith('/app/routines/program/3', { state: { from: 'history' } });
    });

    it('keeps the words of one that was deleted, with nothing to open', async () => {
      useHistory.mockReturnValue({ loading: false, history: [done({ id: 99, name: 'Summer Strength', week: 2 })] });
      renderHistoryTab();
      expect(await screen.findByText('Summer Strength')).toBeInTheDocument();
      expect(screen.getByText(/Week 2$/)).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /Summer Strength/ })).toBeNull();
    });
  });

  it('lists an exercise done in two routines under each, its records on the sets that took them', async () => {
    const set = (weight) => ({ weight, reps: 8, unit: 'lb' });
    const bench = { exerciseId: 1, exerciseName: 'Bench Press', note: 'Elbows in' };
    useHistory.mockReturnValue({
      loading: false,
      history: [
        {
          id: 102, startedAt: '2026-07-02T12:00:00Z', endedAt: '2026-07-02T12:52:00Z', routineName: 'Circuit',
          entries: [{ ...bench, routineName: 'Circuit', sets: [set(50), set(90)] }],
          parts: [
            { exerciseId: 1, routineName: 'Circuit', sets: [0] },
            { exerciseId: 1, routineName: 'Push Day', sets: [1] },
          ],
        },
        {
          id: 101, startedAt: '2026-07-01T12:00:00Z', endedAt: '2026-07-01T12:52:00Z', routineName: null,
          entries: [{ ...bench, note: null, routineName: null, sets: [set(60)] }],
        },
      ],
    });

    renderHistoryTab();

    await screen.findByText('Push Day');
    const [circuit, push] = document.querySelectorAll('.history-group');
    expect(circuit).toHaveTextContent('Circuit');
    expect(circuit).toHaveTextContent('Bench Press');
    expect(circuit).toHaveTextContent('50');
    expect(circuit).not.toHaveTextContent('90');
    expect(push).toHaveTextContent('Push DayBench Press');
    expect(push).toHaveTextContent('90');
    // The record is the 90's, in the second routine; the note and the workout's volume record appear once.
    expect(within(push).getAllByLabelText(/record/i).length).toBeGreaterThan(0);
    expect(screen.getAllByText('Elbows in')).toHaveLength(1);
    expect(circuit.querySelectorAll('.history-entry-badge')).toHaveLength(1);
    expect(push.querySelectorAll('.history-entry-badge')).toHaveLength(0);
  });

  it('omits the note line for an entry with no note', async () => {
    useHistory.mockReturnValue({
      loading: false,
      history: [
        {
          id: 102,
          startedAt: '2026-07-02T12:00:00Z',
          endedAt: '2026-07-02T13:00:00Z',
          entries: [
            { exerciseId: 1, exerciseName: 'Barbell Bench Press', sets: [{ weight: 140, reps: 8, unit: 'lb' }], note: null },
          ],
        },
      ],
    });

    renderHistoryTab();

    expect(await screen.findByText('140lb×8')).toBeInTheDocument();
    // The note indicator is an icon now, not a literal emoji. Asserting on its
    // accessible name keeps this meaningful -- a /📝/ text query would pass
    // vacuously against an icon whether or not a note was rendered.
    expect(screen.queryByLabelText('Note')).not.toBeInTheDocument();
  });

  // ⚠️ The note is on its OWN line, not in the header row beside the exercise name. In that row it
  // was the only shrinkable item -- the name is flexShrink: 0 and the record badge has no flex
  // props, while the note carried minWidth: 0 + nowrap + ellipsis -- so it absorbed the whole
  // deficit. On a 390px phone with a Volume badge present that left it ~47px of text; with a long
  // exercise name it left the icon and nothing else.
  //
  // jsdom computes no layout, so this asserts the STRUCTURE that causes the squeeze rather than
  // the pixels: the note must not be a sibling of the exercise name inside the header row.
  it('puts the note on its own line rather than beside the exercise name', async () => {
    useHistory.mockReturnValue({
      loading: false,
      history: [
        {
          id: 103,
          startedAt: '2026-07-03T12:00:00Z',
          endedAt: '2026-07-03T13:00:00Z',
          entries: [
            {
              exerciseId: 1,
              exerciseName: 'Barbell Bench Press',
              sets: [{ weight: 135, reps: 8, unit: 'lb' }],
              note: 'Shoulder felt off today',
            },
          ],
        },
      ],
    });

    renderHistoryTab();

    const note = await screen.findByText('Shoulder felt off today');
    const name = screen.getByRole('button', { name: 'View progress for Barbell Bench Press' });
    // The note must not be INSIDE the header button/row. That is the precise arrangement that
    // made the note the only item able to give up space: in the header row it sat next to a
    // flexShrink: 0 name and a badge with no flex props, so it absorbed the entire deficit.
    expect(name.contains(note)).toBe(false);
  });
});

describe('HistoryTab offline', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    onlineManager.setOnline(true);
    useAppState.mockReturnValue({ activePersonId: 7, startEditingSession: vi.fn() });
    useAuth.mockReturnValue({ people: [{ id: 7, name: 'Nate' }] });
    listPersonExercises.mockResolvedValue([]);
    useHistory.mockReturnValue({ loading: false, history: [], updatedAt: new Date('2026-07-22T15:00:00').getTime() });
  });
  afterEach(() => onlineManager.setOnline(true));

  it('shows the offline data notice only while offline', async () => {
    renderHistoryTab();
    await act(async () => {}); // let the background person-exercises (tag map) query settle
    expect(screen.queryByText(/Offline/)).not.toBeInTheDocument();

    act(() => onlineManager.setOnline(false));
    expect(screen.getByText(/Offline.*data as of/)).toBeInTheDocument();
  });

  it('disables "Log a past workout" and "Export data" while offline', async () => {
    useHistory.mockReturnValue({ loading: false, history: [{ id: 101, startedAt: '2026-07-01T12:00:00Z', endedAt: '2026-07-01T13:00:00Z', entries: [{ exerciseId: 1, exerciseName: 'Bench Press', sets: [{ weight: 135, reps: 8, unit: 'lb' }] }] }], updatedAt: 1 });
    onlineManager.setOnline(false);
    renderHistoryTab();
    await act(async () => {}); // let the background person-exercises (tag map) query settle

    openHistoryMenu();
    expect(screen.getByRole('button', { name: 'Log a past workout' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Export data' })).toBeDisabled();
  });

  // In the ··· sheet a tooltip never shows to a finger, so the reason is a line under the row (Duet
  // loop 4 round 2), and the button keeps its exact name with the line as its description.
  it('says under each action why it is off, in words', async () => {
    useHistory.mockReturnValue({ loading: false, history: [{ id: 101, startedAt: '2026-07-01T12:00:00Z', endedAt: '2026-07-01T13:00:00Z', entries: [{ exerciseId: 1, exerciseName: 'Bench Press', sets: [{ weight: 135, reps: 8, unit: 'lb' }] }] }], updatedAt: 1 });
    onlineManager.setOnline(false);
    renderHistoryTab();
    await act(async () => {});

    openHistoryMenu();
    const logPast = screen.getByRole('button', { name: 'Log a past workout' });
    expect(logPast).toHaveTextContent('Needs a connection.');
    expect(logPast).toHaveAccessibleDescription('Needs a connection.');

    act(() => onlineManager.setOnline(true));
    expect(screen.getByRole('button', { name: 'Log a past workout' })).not.toHaveTextContent('Needs a connection.');
  });

  // Duet loop 5, N21: nothing logged yet, so no ··· menu; the empty state carries Log a past workout
  // itself, gated the same way.
  it('gives a brand-new person no ··· menu, and greys the empty state\'s Log a past workout offline', async () => {
    onlineManager.setOnline(false);
    renderHistoryTab();
    await act(async () => {});

    expect(screen.queryByRole('button', { name: 'History actions' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Log a workout' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Log a past workout' })).toBeDisabled();
    act(() => onlineManager.setOnline(true));
    expect(screen.getByRole('button', { name: 'Log a past workout' })).not.toBeDisabled();
  });
});

describe('HistoryTab PR markers, search/tag filtering, and click-to-filter', () => {
  const benchSession1 = {
    id: 1,
    startedAt: '2026-07-01T12:00:00Z',
    endedAt: '2026-07-01T12:00:00Z',
    entries: [
      { exerciseId: 1, exerciseName: 'Bench Press', sets: [{ weight: 135, reps: 8, unit: 'lb' }], note: null },
      { exerciseId: 2, exerciseName: 'Squat', sets: [{ weight: 225, reps: 5, unit: 'lb' }], note: null },
    ],
  };
  const benchSession2 = {
    id: 2,
    startedAt: '2026-07-08T12:00:00Z',
    endedAt: '2026-07-08T12:00:00Z',
    entries: [{ exerciseId: 1, exerciseName: 'Bench Press', sets: [{ weight: 155, reps: 8, unit: 'lb' }], note: null }],
  };
  const history = [benchSession2, benchSession1];

  let startEditingSession;

  beforeEach(() => {
    vi.clearAllMocks();
    startEditingSession = vi.fn();
    useAppState.mockReturnValue({ activePersonId: 7, startEditingSession });
    useAuth.mockReturnValue({ people: [{ id: 7, name: 'Nate' }] });
    listPersonExercises.mockResolvedValue([
      { id: 1, name: 'Bench Press', tags: [{ id: 10, name: 'Push' }] },
      { id: 2, name: 'Squat', tags: [{ id: 11, name: 'Legs' }] },
    ]);
    useHistory.mockReturnValue({ loading: false, history });
  });

  it('marks a set as a PR only when it beats the prior running best', async () => {
    renderHistoryTab();
    // benchSession1's 135 (Bench, first-ever) and 225 (Squat, first-ever) are both PRs; benchSession2's
    // 155 (Bench) beats the prior 135 best and is also a PR -- three PR pills total.
    //
    // Matched as a PREFIX, not an exact string: the title now names which record fell
    // ("Personal record: top weight, est. 1RM"). The phrase itself is deliberately preserved --
    // see SetPillRow.jsx.
    // Set pills only: the entry header's session-volume badge carries a title of its own.
    await waitFor(() =>
      expect(screen.getAllByTitle(/^Personal record/).filter((el) => el.classList.contains('set-pill'))).toHaveLength(3),
    );
    // benchSession2 also out-did benchSession1's volume, so its entry leads with the volume badge,
    // whose hover title says what the glyph marks.
    expect(screen.getByTitle('Personal record: most volume in one workout')).toBeInTheDocument();
  });

  it('renders each exercise row\'s applied tags', async () => {
    renderHistoryTab();
    await screen.findByRole('button', { name: 'Push' }); // wait for tags to settle
    // "Push"/"Legs" each appear twice: once as a filter-bar toggle chip, once as a read-only
    // chip on the matching row(s) -- getAllByText confirms the row chip rendered without being
    // ambiguous about which "Push" is meant.
    expect(screen.getAllByText('Push').length).toBeGreaterThanOrEqual(2);
    expect(screen.getAllByText('Legs').length).toBeGreaterThanOrEqual(2);
  });

  it('search filters entries by exercise name, dropping sessions left with none', async () => {
    renderHistoryTab();
    await screen.findByRole('button', { name: 'Push' }); // wait for tags (and thus the filter bar's tag row) to settle

    fireEvent.change(screen.getByLabelText('Search exercises'), { target: { value: 'squat' } });

    expect(screen.getByText('Squat')).toBeInTheDocument();
    expect(screen.queryByText('Bench Press')).not.toBeInTheDocument();
  });

  it('tag filter narrows to matching exercises only', async () => {
    renderHistoryTab();
    await screen.findByRole('button', { name: 'Push' });

    fireEvent.click(screen.getByRole('button', { name: 'Legs' }));

    expect(screen.getByText('Squat')).toBeInTheDocument();
    expect(screen.queryByText('Bench Press')).not.toBeInTheDocument();
  });

  it('tapping an exercise opens its page reading that workout, with no question in between', async () => {
    renderHistoryTab();
    await screen.findByRole('button', { name: 'Push' });

    fireEvent.click(screen.getAllByRole('button', { name: 'View progress for Bench Press' })[0]);

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(mockNavigate).toHaveBeenLastCalledWith('/app/trends/exercise/1', {
      state: { from: 'history', pickedWorkout: expect.any(Number) },
    });
  });

  it('keeps the search and the workout in History’s own entry before leaving, and opens with them again', async () => {
    renderHistoryTab();
    await screen.findByRole('button', { name: 'Push' });
    fireEvent.change(screen.getByLabelText('Search exercises'), { target: { value: 'bench' } });
    fireEvent.click(screen.getAllByRole('button', { name: 'View progress for Bench Press' })[0]);

    const [, kept] = mockNavigate.mock.calls.at(-2);
    const [, opened] = mockNavigate.mock.calls.at(-1);
    expect(kept.replace).toBe(true);
    expect(kept.state.historyPlace).toMatchObject({ filter: { text: 'bench' }, sessionId: opened.state.pickedWorkout });

    cleanup();
    mockNavigate.mockClear();
    renderHistoryTab({ initialEntries: [{ pathname: '/app/history', state: kept.state }] });
    expect(await screen.findByLabelText('Search exercises')).toHaveValue('bench');
    expect(screen.queryByText('Squat')).not.toBeInTheDocument();
    // Taken once, so a reload starts clear.
    expect(mockNavigate).toHaveBeenCalledWith('/app/history', { replace: true, state: null });
  });

  it('the Edit button always dispatches the full, unfiltered session even while filtered', async () => {
    renderHistoryTab();
    await screen.findByRole('button', { name: 'Push' });

    fireEvent.change(screen.getByLabelText('Search exercises'), { target: { value: 'bench' } });
    fireEvent.click(screen.getAllByRole('button', { name: 'Edit' })[0]);

    expect(startEditingSession).toHaveBeenCalledTimes(1);
    const editedSession = startEditingSession.mock.calls[0][0];
    // benchSession1 has 2 entries (Bench Press + Squat) even though the on-screen view was
    // filtered down to just Bench Press.
    expect(editedSession.entries).toHaveLength(editedSession.id === benchSession1.id ? 2 : 1);
    // Opened from nowhere in particular: nothing to go back to.
    expect(startEditingSession.mock.calls[0][1]).toBeNull();
  });

  it('Edit remembers the page the day was opened from', async () => {
    const day = toLocalDateStr(benchSession1.startedAt);
    const backPath = '/app/routines/program/3';
    renderHistoryTab({
      initialEntries: [{ pathname: '/app/history', state: { historyDates: { from: day, to: day, backTo: 'Strong Start', backPath } } }],
    });
    fireEvent.click((await screen.findAllByRole('button', { name: 'Edit' }))[0]);
    expect(startEditingSession.mock.calls[0][1]).toMatchObject({ dateRange: { from: day, to: day }, backTo: 'Strong Start', backPath });
  });

  // Reached from an exercise's own menu: "nothing matches this filter" blamed the filter (Duet loop 6).
  describe('filtered to an exercise with nothing logged', () => {
    const arrive = () =>
      renderHistoryTab({
        initialEntries: [{ pathname: '/app/history', state: { historyExerciseFilter: { exerciseId: 9, exerciseName: 'Zorp Press' } } }],
      });

    beforeEach(() => useHistoryWindow.mockReturnValue({ historyWindow: { windowStart: null, hiddenSessions: 0, earliestHiddenAt: null } }));
    afterEach(() => useHistoryWindow.mockReturnValue({ historyWindow: null }));

    it('says it is not logged yet, with no "0 of" count, and offers the way back', async () => {
      arrive();
      expect(await screen.findByText('No Zorp Press logged yet.')).toBeInTheDocument();
      expect(screen.queryByText('No exercises match this filter.')).toBeNull();
      expect(screen.queryByText(/^0 of/)).toBeNull();
      fireEvent.click(screen.getByRole('button', { name: 'Show all workouts' }));
      expect(screen.getAllByText('Bench Press').length).toBeGreaterThan(0);
    });

    it('claims nothing of the kind while older workouts are hidden (Free)', async () => {
      useHistoryWindow.mockReturnValue({
        historyWindow: { windowStart: '2026-03-17T12:00:00Z', hiddenSessions: 12, earliestHiddenAt: '2025-01-02T10:00:00Z' },
      });
      arrive();
      expect(await screen.findByText('No exercises match this filter.')).toBeInTheDocument();
      expect(screen.queryByText('No Zorp Press logged yet.')).toBeNull();
    });

    it('claims nothing before the server has said whether anything is hidden (offline, Free)', async () => {
      useHistoryWindow.mockReturnValue({ historyWindow: null });
      arrive();
      expect(await screen.findByText('No exercises match this filter.')).toBeInTheDocument();
      expect(screen.queryByText('No Zorp Press logged yet.')).toBeNull();
    });

    it('claims nothing while a set of it is still waiting to sync', async () => {
      const { queryClient } = arrive();
      expect(await screen.findByText('No Zorp Press logged yet.')).toBeInTheDocument();
      await act(async () => {
        queryClient.getMutationCache().build(
          queryClient,
          { mutationKey: ['logSet'] },
          { status: 'pending', isPaused: true, variables: { personId: 7, tempId: 'optimistic-z', exerciseId: 9, weight: 50, reps: 5, unit: 'lb' } },
        );
      });
      expect(await screen.findByText('No exercises match this filter.')).toBeInTheDocument();
      expect(screen.queryByText('No Zorp Press logged yet.')).toBeNull();
    });
  });

  it('Clear all restores the full unfiltered list', async () => {
    renderHistoryTab();
    await screen.findByRole('button', { name: 'Push' });

    fireEvent.change(screen.getByLabelText('Search exercises'), { target: { value: 'squat' } });
    expect(screen.queryByText('Bench Press')).not.toBeInTheDocument();

    fireEvent.click(screen.getByText('Clear all'));
    expect(screen.getAllByText('Bench Press').length).toBeGreaterThan(0);
    expect(screen.getByText('Squat')).toBeInTheDocument();
  });

  it('seeds and applies an exercise filter arriving via router state, then scrubs it', async () => {
    renderHistoryTab({
      initialEntries: [{ pathname: '/app/history', state: { historyExerciseFilter: { exerciseId: 1, exerciseName: 'Bench Press' } } }],
    });
    await screen.findByRole('button', { name: 'Push' });

    expect(screen.queryByText('Squat')).not.toBeInTheDocument();
    // The scrub navigates (replace) back to the same pathname with state cleared.
    expect(mockNavigate).toHaveBeenCalledWith('/app/history', { replace: true, state: null });
  });

  it('shows a "Back to" link when the seeded filter came from the exercise’s page, and it returns there', async () => {
    renderHistoryTab({
      initialEntries: [
        { pathname: '/app/history', state: { historyExerciseFilter: { exerciseId: 1, exerciseName: 'Bench Press', fromTrends: true } } },
      ],
    });
    const backLink = await screen.findByText(/Back to Bench Press/);
    fireEvent.click(backLink);
    // useGoBack: the previous entry, or the Log page when there is none (as here).
    expect(mockNavigate).toHaveBeenCalledWith('/app/log', { replace: true });
  });

  it('puts the "Back to" link above the History actions, first on the page', async () => {
    renderHistoryTab({
      initialEntries: [
        { pathname: '/app/history', state: { historyExerciseFilter: { exerciseId: 1, exerciseName: 'Bench Press', fromTrends: true } } },
      ],
    });
    const backLink = await screen.findByRole('button', { name: '← Back to Bench Press' });
    const actions = screen.getByRole('button', { name: 'History actions' });
    expect(backLink.compareDocumentPosition(actions) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('remembers it was opened on the way through Log, once it has read the rest', async () => {
    renderHistoryTab({
      initialEntries: [
        { pathname: '/app/history', state: { historyDates: { from: '2026-07-01', to: '2026-07-01', backTo: 'Bench Press' }, from: 'log' } },
      ],
    });
    expect(await screen.findByRole('button', { name: '← Back to Bench Press' })).toBeInTheDocument();
    expect(mockNavigate).toHaveBeenCalledWith('/app/history', { replace: true, state: { from: 'log' } });
  });

  // test-2.6, PRG-F5: after fixing a set from a program's finished workout there was no way back to the program.
  it('after an edit, leads to the page it was opened from, and not to the edit', async () => {
    const place = { filter: { dateRange: { from: '2026-07-01', to: '2026-07-01' } }, backTo: 'Strong Start', backPath: '/app/routines/program/3', edited: true, sessionId: null };
    renderHistoryTab({ initialEntries: [{ pathname: '/app/history', state: { historyPlace: place } }] });
    fireEvent.click(await screen.findByRole('button', { name: '← Back to Strong Start' }));
    expect(mockNavigate).toHaveBeenLastCalledWith('/app/routines/program/3', { state: { switchedTo: true } });
  });

  it('opens at the newest of them, however far down the page it came from was, unless a workout is to be landed on', () => {
    const scrollTo = vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
    const open = (more) =>
      renderHistoryTab({
        initialEntries: [
          { pathname: '/app/history', state: { historyExerciseFilter: { exerciseId: 1, exerciseName: 'Bench Press', fromTrends: true }, ...more } },
        ],
      });
    const { unmount } = open();
    expect(scrollTo).toHaveBeenCalledWith(0, 0);
    unmount();
    scrollTo.mockClear();
    open({ historyRevealSessionId: 1 });
    expect(scrollTo).not.toHaveBeenCalledWith(0, 0);
    scrollTo.mockRestore();
  });

  it('does not show a "Back to" link for a filter that came from anywhere else', async () => {
    renderHistoryTab({
      initialEntries: [{ pathname: '/app/history', state: { historyExerciseFilter: { exerciseId: 1, exerciseName: 'Bench Press' } } }],
    });
    expect(await screen.findByLabelText('Stop filtering to Bench Press')).toBeInTheDocument();
    expect(screen.queryByText(/Back to Bench Press/)).not.toBeInTheDocument();
  });
});

describe('HistoryTab search by date', () => {
  // Noon UTC, so each is the same local day in any realistic test-machine zone.
  const july1 = {
    id: 1,
    startedAt: '2026-07-01T12:00:00Z',
    endedAt: '2026-07-01T13:00:00Z',
    entries: [
      { exerciseId: 1, exerciseName: 'Bench Press', sets: [{ weight: 135, reps: 8, unit: 'lb' }], note: null },
      { exerciseId: 2, exerciseName: 'Squat', sets: [{ weight: 225, reps: 5, unit: 'lb' }], note: null },
    ],
  };
  const july8 = {
    id: 2,
    startedAt: '2026-07-08T12:00:00Z',
    endedAt: '2026-07-08T13:00:00Z',
    entries: [{ exerciseId: 3, exerciseName: 'Deadlift', sets: [{ weight: 315, reps: 3, unit: 'lb' }], note: null }],
  };

  beforeEach(() => {
    vi.clearAllMocks();
    // Only Date is faked: "today" decides the calendar's month and its max, and RTL needs real timers.
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 6, 10, 10, 0)); // Fri Jul 10 2026, local
    useAppState.mockReturnValue({ activePersonId: 7, startEditingSession: vi.fn() });
    useAuth.mockReturnValue({ people: [{ id: 7, name: 'Nate' }], account: { plan: 'PLUS' } });
    listPersonExercises.mockResolvedValue([]);
    useHistory.mockReturnValue({ loading: false, history: [july8, july1] });
    useHistoryWindow.mockReturnValue({ historyWindow: null });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  function pickDay(name) {
    fireEvent.click(screen.getByRole('button', { name: 'Search by date' }));
    const dialog = screen.getByRole('dialog', { name: 'Choose a date' });
    fireEvent.click(within(dialog).getByRole('button', { name: new RegExp(`^${name}`) }));
  }

  it('sits beside the search field and opens a calendar with a dot on each workout day', async () => {
    renderHistoryTab();
    const trigger = await screen.findByRole('button', { name: 'Search by date' });
    expect(trigger).toHaveAttribute('aria-haspopup', 'dialog');
    // Same row as the search field.
    expect(trigger.parentElement).toContainElement(screen.getByLabelText('Search exercises'));

    fireEvent.click(trigger);
    const dialog = screen.getByRole('dialog', { name: 'Choose a date' });
    expect(within(dialog).getByRole('button', { name: 'Wednesday, July 1, 2026, 1 workout' })).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Wednesday, July 8, 2026, 1 workout' })).toBeInTheDocument();
    // Nothing before the first workout's month to page back to.
    expect(within(dialog).getByRole('button', { name: 'Previous month' })).toBeDisabled();
  });

  it('shows only the workouts from the chosen day, with every exercise and set in them', async () => {
    renderHistoryTab();
    await screen.findByText('Deadlift');

    pickDay('Wednesday, July 1, 2026');

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.getByText('Bench Press')).toBeInTheDocument();
    expect(screen.getByText('Squat')).toBeInTheDocument();
    expect(screen.getByText('135lb×8')).toBeInTheDocument();
    expect(screen.queryByText('Deadlift')).not.toBeInTheDocument();
    // The chip names the day, and the count covers what is shown: WORKOUTS. That one workout holds
    // two exercises, and the count used to say "2 of 3" (exercise entries) over a single card.
    expect(screen.getByRole('button', { name: 'Change date, Wed, Jul 1' })).toBeInTheDocument();
    expect(screen.getByText('1 of 2')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Search by date' })).toHaveAttribute('data-active');
  });

  it('removing the date chip restores every workout', async () => {
    renderHistoryTab();
    await screen.findByText('Deadlift');
    pickDay('Wednesday, July 1, 2026');

    fireEvent.click(screen.getByRole('button', { name: 'Stop filtering to Wed, Jul 1' }));

    expect(screen.getByText('Deadlift')).toBeInTheDocument();
    expect(screen.getByText('Bench Press')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Search by date' })).not.toHaveAttribute('data-active');
  });

  it('tapping the chip reopens the picker on that date', async () => {
    renderHistoryTab();
    await screen.findByText('Deadlift');
    pickDay('Wednesday, July 8, 2026');

    fireEvent.click(screen.getByRole('button', { name: 'Change date, Wed, Jul 8' }));

    const dialog = screen.getByRole('dialog', { name: 'Choose a date' });
    expect(within(dialog).getByRole('button', { name: /^Wednesday, July 8, 2026/ })).toHaveAttribute('aria-pressed', 'true');
  });

  it('composes with the exercise search: the date picks the workout, the search narrows within it', async () => {
    renderHistoryTab();
    await screen.findByText('Deadlift');
    pickDay('Wednesday, July 1, 2026');

    fireEvent.change(screen.getByLabelText('Search exercises'), { target: { value: 'squat' } });

    expect(screen.getByText('Squat')).toBeInTheDocument();
    expect(screen.queryByText('Bench Press')).not.toBeInTheDocument();
    expect(screen.queryByText('Deadlift')).not.toBeInTheDocument();
  });

  it('names the day when nothing was logged on it, and offers the way back', async () => {
    renderHistoryTab();
    await screen.findByText('Deadlift');
    pickDay('Thursday, July 2, 2026');

    expect(screen.getByText('No workouts on Thu, Jul 2.')).toBeInTheDocument();
    expect(screen.queryByText('No exercises match this filter.')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Show all dates' }));
    expect(screen.getByText('Deadlift')).toBeInTheDocument();
  });

  it('keeps the generic message when the day has workouts but the search matches none of them', async () => {
    renderHistoryTab();
    await screen.findByText('Deadlift');
    pickDay('Wednesday, July 1, 2026');
    fireEvent.change(screen.getByLabelText('Search exercises'), { target: { value: 'deadlift' } });

    expect(screen.getByText('No exercises match this filter.')).toBeInTheDocument();
    expect(screen.queryByText(/No workouts on/)).not.toBeInTheDocument();
  });

  it('Clear all clears the date too', async () => {
    renderHistoryTab();
    await screen.findByText('Deadlift');
    pickDay('Wednesday, July 1, 2026');

    fireEvent.click(screen.getByRole('button', { name: 'Clear all' }));

    expect(screen.getByText('Deadlift')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Change date/ })).not.toBeInTheDocument();
  });

  describe('a workout that crosses midnight', () => {
    // 11:30 PM Friday Jul 3 -> 12:40 AM Saturday Jul 4, in local wall-clock time.
    const lateNight = {
      id: 3,
      startedAt: new Date(2026, 6, 3, 23, 30).toISOString(),
      endedAt: new Date(2026, 6, 4, 0, 40).toISOString(),
      entries: [{ exerciseId: 4, exerciseName: 'Overhead Press', sets: [{ weight: 95, reps: 5, unit: 'lb' }], note: null }],
    };

    beforeEach(() => {
      useHistory.mockReturnValue({ loading: false, history: [july8, lateNight, july1] });
    });

    it('has a dot on both days it ran across', async () => {
      renderHistoryTab();
      fireEvent.click(await screen.findByRole('button', { name: 'Search by date' }));
      const dialog = screen.getByRole('dialog', { name: 'Choose a date' });
      expect(within(dialog).getByRole('button', { name: 'Friday, July 3, 2026, 1 workout' })).toBeInTheDocument();
      expect(within(dialog).getByRole('button', { name: 'Saturday, July 4, 2026, 1 workout' })).toBeInTheDocument();
      expect(within(dialog).getByRole('button', { name: 'Sunday, July 5, 2026' })).toBeInTheDocument();
    });

    it.each([
      ['the day it started', 'Friday, July 3, 2026'],
      ['the day it ended', 'Saturday, July 4, 2026'],
    ])('is found by searching %s', async (_, dayName) => {
      renderHistoryTab();
      await screen.findByText('Deadlift');
      pickDay(dayName);
      expect(screen.getByText('Overhead Press')).toBeInTheDocument();
      expect(screen.queryByText('Deadlift')).not.toBeInTheDocument();
      expect(screen.queryByText('Bench Press')).not.toBeInTheDocument();
    });

    it('names both dates in its heading, so finding it under the second day does not look wrong', async () => {
      renderHistoryTab();
      await screen.findByText('Overhead Press');
      const expected = `${formatTime(lateNight.startedAt)} – Jul 4, ${formatTime(lateNight.endedAt)} · 1 h 10 min`;
      expect(screen.getByText('Friday, Jul 3')).toBeInTheDocument();
      expect(screen.getByText(expected)).toBeInTheDocument();
      // A same-day workout keeps the one-date form.
      expect(screen.getByRole('heading', { name: 'Wednesday, Jul 8' })).toBeInTheDocument();
    });
  });

  // Duet, 2026-12-18: "Today · 8:59 AM–8:59 AM" for a workout under a minute.
  it('shows one time for a workout whose start and end fall in the same minute', async () => {
    const quick = {
      id: 9,
      startedAt: '2026-07-08T12:00:05Z',
      endedAt: '2026-07-08T12:00:40Z',
      entries: [{ exerciseId: 3, exerciseName: 'Deadlift', sets: [{ weight: 315, reps: 3, unit: 'lb' }], note: null }],
    };
    useHistory.mockReturnValue({ loading: false, history: [quick] });
    renderHistoryTab();
    await screen.findByText('Deadlift');
    expect(screen.getByText(new RegExp(`^${formatTime(quick.startedAt)}`))).toBeInTheDocument();
  });

  it('on Free, a day before the window says it may be in the full history, not that nothing happened', async () => {
    useAuth.mockReturnValue({ people: [{ id: 7, name: 'Nate' }], account: { plan: 'FREE' } });
    // The window starts partway into the month the calendar opens on (Jul 5), so a day before it
    // (Jul 2) is reachable in the picker.
    useHistoryWindow.mockReturnValue({
      historyWindow: { windowStart: new Date(2026, 6, 5, 0, 0).toISOString(), hiddenSessions: 4, earliestHiddenAt: '2026-03-02T10:00:00Z' },
    });
    useHistory.mockReturnValue({ loading: false, history: [july8] });

    renderHistoryTab();
    await screen.findByText('Deadlift');
    pickDay('Thursday, July 2, 2026');

    expect(screen.getByText('No workouts on Thu, Jul 2.')).toBeInTheDocument();
    expect(screen.getByText(/still part of Nate's full history/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Show all dates' })).not.toBeInTheDocument();
  });
});

describe('HistoryTab filter isolation across a person switch', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    listPersonExercises.mockResolvedValue([]);
    useHistory.mockReturnValue({
      loading: false,
      history: [
        {
          id: 1,
          startedAt: '2026-07-01T12:00:00Z',
          endedAt: '2026-07-01T12:00:00Z',
          entries: [{ exerciseId: 1, exerciseName: 'Bench Press', sets: [{ weight: 135, reps: 8, unit: 'lb' }], note: null }],
        },
      ],
    });
  });

  it('drops the filter when the active person changes (key remount)', async () => {
    useAppState.mockReturnValue({ activePersonId: 7, startEditingSession: vi.fn() });
    useAuth.mockReturnValue({ people: [{ id: 7, name: 'Nate' }, { id: 8, name: 'Sam' }] });
    const { rerender, queryClient } = renderHistoryTab();
    await screen.findByText('Bench Press');

    fireEvent.change(screen.getByLabelText('Search exercises'), { target: { value: 'squat' } });
    expect(screen.queryByText('Bench Press')).not.toBeInTheDocument();

    useAppState.mockReturnValue({ activePersonId: 8, startEditingSession: vi.fn() });
    // Re-supply the same QueryClientProvider wrapper renderWithQuery set up initially --
    // rerender() replaces the WHOLE tree at the root, not just HistoryTab's children.
    rerender(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter>
          <HistoryTab />
        </MemoryRouter>
      </QueryClientProvider>,
    );

    await screen.findByText('Bench Press'); // the search text did not survive the person switch
  });
});

// The gap this closes: a Free household could log a past workout at an out-of-window date, tap
// Done, land here, and be told "No workouts logged yet" -- about a workout the app had just saved.
describe('HistoryTab and the Free-tier window', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useAppState.mockReturnValue({ activePersonId: 7, startEditingSession: vi.fn() });
    useAuth.mockReturnValue({ people: [{ id: 7, name: 'Nate' }], account: { plan: 'FREE' } });
    listPersonExercises.mockResolvedValue([]);
    useHistory.mockReturnValue({ loading: false, history: [] });
  });

  it('does not claim an empty window means nothing was ever logged', async () => {
    useHistoryWindow.mockReturnValue({
      historyWindow: { windowStart: '2026-03-17T12:00:00Z', hiddenSessions: 3, earliestHiddenAt: '2025-11-02T10:00:00Z' },
    });

    renderHistoryTab();

    expect(screen.queryByText(/No workouts logged yet/)).not.toBeInTheDocument();
    expect(await screen.findByText(/Your full history has 3 more workouts/)).toBeInTheDocument();
    // The export is full-history and unclamped, so a session hidden behind the window is still
    // something to download -- Export data must not read this the same as truly-empty history.
    openHistoryMenu();
    expect(screen.getByRole('button', { name: 'Export data' })).not.toBeDisabled();
  });

  // The other side of the same branch: with nothing hidden, an empty History really is empty and
  // the original copy is the honest one.
  // 2.7's end user test, JRN-F10: for somebody who may only look, it led nowhere.
  it('offers Log a workout only to who may log here', async () => {
    useHistoryWindow.mockReturnValue({ historyWindow: { windowStart: '2026-03-17T12:00:00Z', hiddenSessions: 0, earliestHiddenAt: null } });
    renderHistoryTab();
    expect(await screen.findByRole('button', { name: 'Log a workout' })).toBeInTheDocument();
    cleanup();
    useAuth.mockReturnValue({ people: [{ id: 7, name: 'Nate' }, { id: 8, name: 'Sam' }], account: { plan: 'PLUS' }, membership: { accountRole: 'MEMBER', personId: 8 } });
    renderHistoryTab();
    expect(await screen.findByText('No workouts logged yet for Nate.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Log a/ })).toBeNull();
  });

  it('keeps the original copy for a person who really has never logged anything', async () => {
    useHistoryWindow.mockReturnValue({
      historyWindow: { windowStart: '2026-03-17T12:00:00Z', hiddenSessions: 0, earliestHiddenAt: null },
    });

    renderHistoryTab();

    expect(await screen.findByText('No workouts logged yet for Nate.')).toBeInTheDocument();
    // Nothing to export, so no ··· menu at all (Duet loop 5, N21).
    expect(screen.queryByRole('button', { name: 'History actions' })).toBeNull();
  });

  it('marks a populated but clipped list as incomplete', async () => {
    useHistory.mockReturnValue({
      loading: false,
      history: [
        {
          id: 101,
          startedAt: '2026-06-01T12:00:00Z',
          endedAt: '2026-06-01T13:00:00Z',
          entries: [{ exerciseId: 1, exerciseName: 'Squat', sets: [{ weight: 225, reps: 5, unit: 'lb' }], note: null }],
        },
      ],
    });
    useHistoryWindow.mockReturnValue({
      historyWindow: { windowStart: '2026-03-17T12:00:00Z', hiddenSessions: 12, earliestHiddenAt: '2025-01-02T10:00:00Z' },
    });

    renderHistoryTab();

    // The list's heading says so, and the offer comes once, after the last workout.
    expect(await screen.findByRole('button', { name: /12 earlier workouts/ })).toBeInTheDocument();
    const offer = screen.getByRole('link', { name: 'See Plus' });
    const lastWorkout = screen.getByText('Squat');
    expect(lastWorkout.compareDocumentPosition(offer) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();

    // The count is of every earlier workout, so it is not offered as the rest of a search.
    fireEvent.change(screen.getByPlaceholderText('Search exercises'), { target: { value: 'squ' } });
    expect(screen.queryByRole('link', { name: 'See Plus' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /12 earlier workouts/ })).toBeInTheDocument();
  });
});

// The legend explains the record glyphs, which is worth its space only once there is something on
// screen wearing one. With one record colour (see index.css's --color-record-*) the glyph is the
// ENTIRE distinction between record types, which is what makes a key for them earn a row at all.
// Longest time is listed even though it is not its own score: a hold's badge is a clock.
describe('HistoryTab record legend', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useAppState.mockReturnValue({ activePersonId: 7, startEditingSession: vi.fn() });
    useAuth.mockReturnValue({ people: [{ id: 7, name: 'Nate' }] });
    listPersonExercises.mockResolvedValue([]);
    useHistoryWindow.mockReturnValue({ historyWindow: null });
  });

  const withSets = (sets) => ({
    loading: false,
    history: [
      {
        id: 201,
        startedAt: '2026-07-01T12:00:00Z',
        endedAt: '2026-07-01T13:00:00Z',
        entries: [{ exerciseId: 1, exerciseName: 'Bench Press', sets, note: null }],
      },
    ],
  });

  it('shows the legend once something on screen is badged', async () => {
    useHistory.mockReturnValue(withSets([{ weight: 135, reps: 8, unit: 'lb' }]));
    renderHistoryTab();

    // One line of words (Nate, 2026-12-26; a row of six icons before that).
    const key = await screen.findByRole('button', { name: 'What the record badges mean' });
    // Under the search, just above the first workout, whose badges it explains (Duet loop 6).
    const follows = (a, b) => Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
    expect(follows(screen.getByLabelText('Search exercises'), key)).toBe(true);
    expect(follows(key, screen.getAllByText('Bench Press')[0])).toBe(true);
    expect(screen.getByTitle(/Personal record/).querySelector('[data-glyph="est1rm"]')).toBeInTheDocument();
    // It opens the record-badge sheet in place, and the sheet links on to the handbook.
    fireEvent.click(key);
    const sheet = screen.getByRole('dialog', { name: 'Record badges' });
    expect(sheet).toHaveTextContent('beat your previous best');
    expect(sheet).toHaveTextContent('Longest time: your longest single hold');
    expect(within(sheet).getByRole('link', { name: 'More about History in the Help page' })).toHaveAttribute(
      'href',
      '/app/help#history',
    );
  });

  it('badges a hold with a clock, not the estimated-1RM trophy', async () => {
    useHistory.mockReturnValue(withSets([{ weight: 0, reps: 0, durationSeconds: 45, unit: 'lb' }]));
    renderHistoryTab();

    const pill = await screen.findByTitle('Personal record: longest time');
    expect(pill.querySelector('[data-glyph="longestTime"]')).toBeInTheDocument();
    expect(pill.querySelector('[data-glyph="est1rm"]')).not.toBeInTheDocument();
  });

  // ⚠️ Only the EARLIER session's set takes the records; the later one merely ties it and takes
  // none. This is the retired isPrSet tie rule's visible consequence, now gone: the Log screen
  // used to pill both, History badged one, and they were describing the same two sets.
  it('badges only the set that beat the running best, not every set that matches it', async () => {
    useHistory.mockReturnValue({
      loading: false,
      history: [
        {
          id: 301,
          startedAt: '2026-07-02T12:00:00Z',
          endedAt: '2026-07-02T13:00:00Z',
          entries: [{ exerciseId: 1, exerciseName: 'Bench Press', sets: [{ weight: 135, reps: 8, unit: 'lb' }], note: null }],
        },
        {
          id: 302,
          startedAt: '2026-07-01T12:00:00Z',
          endedAt: '2026-07-01T13:00:00Z',
          entries: [{ exerciseId: 1, exerciseName: 'Bench Press', sets: [{ weight: 135, reps: 8, unit: 'lb' }], note: null }],
        },
      ],
    });
    renderHistoryTab();

    await screen.findAllByText('Bench Press');
    expect(screen.getAllByTitle(/^Personal record/)).toHaveLength(1);
  });

  it('renders no legend at all for a person with no history', async () => {
    useHistory.mockReturnValue({ loading: false, history: [] });
    renderHistoryTab();

    await screen.findByText(/No workouts logged yet/);
    expect(screen.queryByRole('button', { name: 'What the record badges mean' })).not.toBeInTheDocument();
  });

  // ⚠️ The legend repeats the badges' own words, and Playwright matches an accessible name as a
  // SUBSTRING. Left addressable it would add three matches to every `getByTitle(/Personal record/)`
  // count on this tab that are not records, only a description of them.
  it('does not add addressable badge names of its own', async () => {
    useHistory.mockReturnValue(withSets([{ weight: 135, reps: 8, unit: 'lb' }]));
    renderHistoryTab();

    await screen.findByRole('button', { name: 'What the record badges mean' });
    // One badged set on screen -> exactly one titled badge, legend notwithstanding.
    expect(screen.getAllByTitle(/^Personal record/)).toHaveLength(1);
  });
});

// History draws its newest workouts first and more as the end of the list scrolls near
// (useGrowingList.js). The DATA is the whole History either way: search, counts and jumps must
// reach workouts that are not drawn yet.
describe('HistoryTab draws a long History a page at a time', () => {
  const observers = [];
  class FakeIntersectionObserver {
    constructor(callback) {
      this.callback = callback;
      observers.push(this);
    }
    observe(el) {
      this.el = el;
    }
    disconnect() {
      this.disconnected = true;
    }
  }
  // What the browser does when the sentinel comes within reach of the viewport.
  const reachEnd = () =>
    act(() => {
      observers.filter((o) => !o.disconnected && o.el).at(-1).callback([{ isIntersecting: true }]);
    });

  // 100 workouts, newest first, one a day. Only the oldest holds a Deadlift.
  const history = Array.from({ length: 100 }, (_, i) => {
    const day = new Date(Date.UTC(2026, 5, 30, 12) - i * 86400000).toISOString();
    return {
      id: 1000 - i,
      startedAt: day,
      endedAt: day,
      entries: [
        i === 99
          ? { exerciseId: 3, exerciseName: 'Deadlift', sets: [{ weight: 315, reps: 3, unit: 'lb' }], note: null }
          : { exerciseId: 1, exerciseName: 'Bench Press', sets: [{ weight: 135, reps: 8, unit: 'lb' }], note: null },
      ],
    };
  });
  const editButtons = () => screen.getAllByRole('button', { name: 'Edit' });

  beforeEach(() => {
    vi.clearAllMocks();
    observers.length = 0;
    vi.stubGlobal('IntersectionObserver', FakeIntersectionObserver);
    useAppState.mockReturnValue({ activePersonId: 7, startEditingSession: vi.fn() });
    useAuth.mockReturnValue({ people: [{ id: 7, name: 'Nate' }] });
    listPersonExercises.mockResolvedValue([]);
    useHistory.mockReturnValue({ loading: false, history });
  });
  afterEach(() => vi.unstubAllGlobals());

  it('draws the newest page first, then the rest as the end of the list comes near', () => {
    renderHistoryTab();
    expect(editButtons()).toHaveLength(40);
    expect(screen.getByTestId('history-more')).toBeInTheDocument();

    reachEnd();
    expect(editButtons()).toHaveLength(100);
    expect(screen.queryByTestId('history-more')).not.toBeInTheDocument();
  });

  it('searches the whole History, not just what is drawn', () => {
    renderHistoryTab();
    expect(screen.queryByText('Deadlift')).not.toBeInTheDocument();
    fireEvent.change(screen.getByPlaceholderText(/search/i), { target: { value: 'Deadlift' } });
    expect(screen.getByText('Deadlift')).toBeInTheDocument();
    expect(editButtons()).toHaveLength(1);
  });

  it('draws everything where the browser cannot say when the end is near', () => {
    vi.stubGlobal('IntersectionObserver', undefined);
    renderHistoryTab();
    expect(editButtons()).toHaveLength(100);
    expect(screen.queryByTestId('history-more')).not.toBeInTheDocument();
  });
});

// A device that has never held this person's History, whose first load is paused (offline) or
// failing (lie-fi): `history` is an empty list and `loading` is false. "No workouts logged yet" would
// tell someone with years of training they have none -- it did, on lower, to a 1,828-workout
// account. PRs and Trends already say "need a connection" here.
describe('HistoryTab when History has never reached this device', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useAppState.mockReturnValue({ activePersonId: 7, startEditingSession: vi.fn() });
    useAuth.mockReturnValue({ people: [{ id: 7, name: 'Nate' }] });
    listPersonExercises.mockResolvedValue([]);
  });

  it.each([
    ['paused (offline)', { isPaused: true, isError: false }],
    ['failing (lie-fi, a struggling backend)', { isPaused: false, isError: true }],
  ])('says it needs a connection when the first load is %s, never "no workouts"', (_, state) => {
    useHistory.mockReturnValue({ loading: false, history: [], held: false, ...state });
    renderHistoryTab();
    expect(screen.getByText('History needs a connection')).toBeInTheDocument();
    expect(screen.queryByText(/No workouts logged yet/)).not.toBeInTheDocument();
    // Export reads the server, not this device, so it is not "nothing to export".
    openHistoryMenu();
    expect(screen.getByRole('button', { name: /Export data/ })).not.toBeDisabled();
  });

  it('still says "no workouts" when History IS held and empty', () => {
    useHistory.mockReturnValue({ loading: false, history: [], held: true, isPaused: true, isError: false });
    renderHistoryTab();
    expect(screen.getByText('No workouts logged yet for Nate.')).toBeInTheDocument();
    expect(screen.queryByText('History needs a connection')).not.toBeInTheDocument();
  });

  it('shows the skeleton, not either message, while the first load is still running', () => {
    useHistory.mockReturnValue({ loading: true, history: [], held: false, isPaused: false, isError: false });
    renderHistoryTab();
    expect(screen.queryByText('History needs a connection')).not.toBeInTheDocument();
    expect(screen.queryByText(/No workouts logged yet/)).not.toBeInTheDocument();
  });
});
