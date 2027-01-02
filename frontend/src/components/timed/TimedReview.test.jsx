import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import TimedFinish from './TimedFinish';
import TimedReview from './TimedReview';
import { useTimedPlay } from '../../context/TimedPlayContext';
import { useAuth } from '../../context/AuthContext';
import { useAppState } from '../../context/AppStateContext';
import { useUI } from '../../context/UIContext';
import { useExercises } from '../../hooks/useExercises';
import { dispatchDurableWrite } from '../../lib/queryClient';
import { endWorkoutNow } from '../../lib/endWorkout';
import { getHistory } from '../../api/sessions';
import { queryKeys } from '../../api/queryKeys';
import { markSessionEnded } from '../../lib/endedSessions';

// A timed routine's finish and the page behind it where numbers are changed: what each shows, what the sheet
// changes, what Keep logging and Done save, and where they lead. What a line means is timedReview.test.js's; these
// are the screens. TimedPlayer picks between the two by `run.celebrated`, as `Pages` does here.

vi.mock('../../context/TimedPlayContext', () => ({ useTimedPlay: vi.fn() }));
vi.mock('../../context/AuthContext', () => ({ useAuth: vi.fn() }));
vi.mock('../../context/AppStateContext', () => ({ useAppState: vi.fn() }));
vi.mock('../../context/UIContext', () => ({ useUI: vi.fn() }));
vi.mock('../../hooks/useExercises', () => ({ useExercises: vi.fn() }));
let mockCanWrite = () => true;
vi.mock('../../hooks/useAccountAccess', () => ({ useAccountAccess: () => ({ canWritePerson: (id) => mockCanWrite(id) }) }));
vi.mock('../../lib/queryClient', async (actual) => ({ ...(await actual()), dispatchDurableWrite: vi.fn() }));
// Ending a workout is lib/endWorkout's (EndWorkoutSheet shares it); here only whether Discard asks.
let mockHasSets = false;
vi.mock('../../api/sessions', async (actual) => ({ ...(await actual()), getHistory: vi.fn(), getLiveSession: vi.fn().mockResolvedValue(null) }));
vi.mock('../../lib/endWorkout', () => ({ endWorkoutNow: vi.fn(), liveWorkoutHasSets: vi.fn(() => mockHasSets) }));

const T0 = Date.parse('2026-12-07T18:00:00.000Z');
const STARTED = '2026-12-07T18:00:00.000Z';

const STEPS = [
  { stepId: 1, exerciseId: 21, exerciseName: 'Row', stepMode: 'countdown', durationSeconds: 60, targets: {} },
  {
    stepId: 2, exerciseId: 22, exerciseName: 'Goblet Squat', stepMode: 'until_done', durationSeconds: null,
    targets: { 7: { weight: 50, unit: 'lb', reps: 12 }, 8: { weight: 30, unit: 'lb', reps: 10 } },
  },
  { stepId: 3, exerciseId: 23, exerciseName: 'Plank', stepMode: 'countdown', durationSeconds: 30, targets: {} },
];
const CATALOG = [
  { id: 21, name: 'Row', trackingType: 'duration', loadType: 'bodyweight' },
  { id: 22, name: 'Goblet Squat', trackingType: 'strength', loadType: 'external' },
  { id: 23, name: 'Plank', trackingType: 'duration', loadType: 'bodyweight' },
];

let play;
let client;
const openConfirm = vi.fn();
const endRoutineFor = vi.fn();
const showToast = vi.fn();

function person(personId) {
  return { personId, runKey: `k${personId}`, groupKey: 'g', startedAt: STARTED, from: 0, to: null };
}

function setRun(people, results) {
  const run = {
    v: 1, key: 'g', routineId: 5, routineName: 'Intervals', startedAt: T0, steps: STEPS,
    people, seg: 6, segStartedAt: T0, pausedAt: null, extra: 0, results, status: 'review', celebrated: true,
    endedAt: T0 + 300_000,
  };
  play = { ready: true, run, inReview: true, clear: vi.fn(), replace: vi.fn() };
  useTimedPlay.mockReturnValue(play);
}

const did = (seconds, at, extra = {}) => ({ seconds, skipped: false, endedAt: T0 + at, clockTimed: false, ...extra });

function Pages() {
  return useTimedPlay().run.celebrated ? <TimedReview /> : <TimedFinish />;
}

let view;
function mount() {
  view = render(tree());
  return view;
}

// The page behind the finish is left with its Done, which is where the finish's own buttons are.
function toFinish() {
  if (play.run.celebrated) {
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    play = { ...play, run: play.replace.mock.calls.at(-1)[0](play.run) };
    useTimedPlay.mockReturnValue(play);
    view.rerender(tree());
  }
  expect(screen.getByRole('region', { name: 'Routine finished' })).toBeInTheDocument();
}
const closeSheet = () => fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Done' }));
function save(name = 'Done') {
  toFinish();
  fireEvent.click(screen.getByRole('button', { name }));
}
function discard() {
  toFinish();
  fireEvent.click(screen.getByRole('button', { name: 'Discard' }));
}
const ended = () => endWorkoutNow.mock.calls.map(([personId]) => personId);

function tree() {
  return (
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={['/app/log', '/app/play']} initialIndex={1}>
        <Routes>
          <Route path="/app/play" element={<Pages />} />
          <Route path="/app/log" element={<p>Log page</p>} />
          <Route path="/app/follow/:groupKey" element={<p>Follow page</p>} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  mockCanWrite = () => true;
  localStorage.clear();
  getHistory.mockResolvedValue([]);
  client = new QueryClient();
  useAuth.mockReturnValue({ people: [{ id: 7, name: 'Nate' }, { id: 8, name: 'Max' }], account: { defaultUnit: 'lb' } });
  useAppState.mockReturnValue({ endRoutineFor, setRestTimer: vi.fn(), forgetDraft: vi.fn(), activePersonId: 7 });
  useUI.mockReturnValue({ openConfirm, clearRestTimer: vi.fn(), showToast });
  useExercises.mockReturnValue({ exercises: CATALOG });
});

const writes = () => dispatchDurableWrite.mock.calls.map((c) => c[2]);

describe('TimedReview, on your own', () => {
  const results = {
    0: { 7: did(60, 70_000, { clockTimed: true }) },
    1: { 7: did(45, 120_000) },
    2: { 7: { seconds: 2, skipped: true, endedAt: T0 + 125_000 } },
  };

  it('lists each exercise as one line, a skipped one as Skipped, with no person pills', () => {
    setRun([person(7)], results);
    mount();
    expect(screen.getByRole('group', { name: 'Workout' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Row, 1:00. Edit' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Goblet Squat, 50 lb × 12. Edit' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Plank, Skipped. Edit' })).toBeInTheDocument();
    expect(screen.queryByRole('group', { name: 'People' })).toBeNull();
    expect(screen.getByText('Tap a line to change it.')).toBeInTheDocument();
    expect(screen.getByText('2 sets')).toBeInTheDocument();
    expect(screen.getByText('in this routine')).toBeInTheDocument();
    expect(screen.queryByRole('note')).toBeNull();
  });

  it('counts a warm-up apart from the sets in the bar', () => {
    setRun([person(7)], results);
    play.run = { ...play.run, steps: STEPS.map((s) => (s.stepId === 1 ? { ...s, section: 'warmup' } : s)) };
    mount();
    expect(screen.getByText('1 set and 1 warm-up')).toBeInTheDocument();
  });

  // The name alone in the title (a long one is cut off), and whether it finished on its own line
  // (Duet, Dec 11: "complete" after End read as a run that reached its end).
  it('says Ended under the name for a run stopped early, Complete for one that finished', () => {
    setRun([person(7)], results);
    const { unmount } = mount();
    expect(screen.getByText('Intervals', { exact: true })).toBeInTheDocument();
    expect(screen.getByText('Ended', { exact: true })).toBeInTheDocument();
    expect(screen.getByText('Your sets', { exact: true })).toBeInTheDocument();
    unmount();

    play.run = { ...play.run, finished: true };
    mount();
    expect(screen.getByText('Complete', { exact: true })).toBeInTheDocument();
    expect(screen.queryByText('Ended', { exact: true })).toBeNull();
  });

  it('marks a line nobody has numbers for, and Done still saves it, not recorded', () => {
    setRun([person(7)], results);
    play.run = { ...play.run, steps: STEPS.map((s) => (s.stepId === 2 ? { ...s, targets: {} } : s)) };
    mount();
    const line = screen.getByRole('button', { name: 'Goblet Squat, missing lb × missing, no weight and reps yet. Add' });
    // Said once: an empty box for the weight and one for the reps, and Add. No notice above the list.
    expect(line.querySelectorAll('.review-blank')).toHaveLength(2);
    expect(line).not.toHaveTextContent('?');
    expect(within(line).getByText('Add')).toBeInTheDocument();
    expect(screen.queryByRole('note')).toBeNull();
    expect(screen.getByText('Fill in any blanks you know.')).toBeInTheDocument();
    expect(screen.getByText('Blanks are fine to leave')).toBeInTheDocument();

    fireEvent.click(line);
    expect(screen.getByText('Fill in what you know. A blank saves as not recorded.')).toBeInTheDocument();
    expect(screen.getByLabelText('Reps')).toHaveValue('');
    closeSheet();

    save();
    expect(writes().find((w) => w.exerciseId === 22)).toMatchObject({
      weight: 0, reps: 0, weightNotRecorded: true, repsNotRecorded: true,
    });
    expect(showToast).toHaveBeenCalledWith('Routine saved to History. 1 line was saved without all its numbers.');
  });

  it('Done logs the ticked steps at their own times, ends the workout and leads to Log', () => {
    client.setQueryData(queryKeys.liveSession(7), { id: 40, startedAt: STARTED, endedAt: null });
    setRun([person(7)], results);
    mount();
    save();

    expect(writes()).toHaveLength(2);
    expect(writes()[0]).toMatchObject({ exerciseId: 21, durationSeconds: 60, clockTimed: true, clientLoggedAt: new Date(T0 + 70_000).toISOString() });
    expect(writes()[1]).toMatchObject({ exerciseId: 22, weight: 50, reps: 12, elapsedSeconds: 45, idempotencyKey: 'review-k7-1' });
    expect(play.clear).toHaveBeenCalled();
    expect(screen.getByText('Log page')).toBeInTheDocument();
    // After the sets, which are queued by then, so the workout holds them.
    expect(ended()).toEqual([7]);
    expect(endWorkoutNow.mock.invocationCallOrder[0]).toBeGreaterThan(dispatchDurableWrite.mock.invocationCallOrder.at(-1));
    expect(endRoutineFor).toHaveBeenCalledWith(7, 'k7');
    expect(showToast).toHaveBeenCalledWith('Workout saved to History');
  });

  it('Keep logging saves the same sets and leaves the workout open', () => {
    client.setQueryData(queryKeys.liveSession(7), { id: 40, startedAt: STARTED, endedAt: null });
    setRun([person(7)], results);
    mount();
    save('Keep logging');
    expect(writes()).toHaveLength(2);
    expect(endWorkoutNow).not.toHaveBeenCalled();
    expect(endRoutineFor).toHaveBeenCalledWith(7, 'k7');
    expect(showToast).toHaveBeenCalledWith('Saved. Your workout is still going');
    expect(screen.getByText('Log page')).toBeInTheDocument();
  });

  it('saves once however fast Done is tapped (Duet, Dec 11: three taps, every set three times)', () => {
    setRun([person(7)], results);
    mount();
    toFinish();
    const done = screen.getByRole('button', { name: 'Done' });
    fireEvent.click(done);
    fireEvent.click(done);
    fireEvent.click(done);
    expect(writes()).toHaveLength(2);
    expect(play.clear).toHaveBeenCalledTimes(1);
  });

  it('asks for the numbers when a weighted exercise’s target is 0 lb × 0, never saving it as bodyweight', () => {
    setRun([person(7)], results);
    play.run = {
      ...play.run,
      steps: STEPS.map((s) => (s.stepId === 2 ? { ...s, targets: { 7: { weight: 0, unit: 'lb', reps: 0 } } } : s)),
    };
    mount();
    expect(screen.getByRole('button', { name: 'Goblet Squat, missing lb × missing, no weight and reps yet. Add' })).toBeInTheDocument();
    save();
    expect(writes().find((w) => w.exerciseId === 22)).toMatchObject({ weightNotRecorded: true, repsNotRecorded: true });
  });

  // Duet, Dec 13: landing on the Weight field scrolled the sheet past its warning (and would raise the
  // keyboard on a phone). The sheet itself takes the focus.
  it('opens a line’s sheet with the focus on the sheet, never its first field', () => {
    setRun([person(7)], results);
    play.run = {
      ...play.run,
      steps: STEPS.map((s) => (s.stepId === 2 ? { ...s, targets: { 7: { weight: 0, unit: 'lb', reps: 0 } } } : s)),
    };
    mount();
    fireEvent.click(screen.getByRole('button', { name: 'Goblet Squat, missing lb × missing, no weight and reps yet. Add' }));
    const sheet = screen.getByRole('dialog', { name: 'Goblet Squat' });
    expect(sheet.contains(document.activeElement)).toBe(true);
    expect(document.activeElement.tagName).not.toBe('INPUT');
  });

  it("a run whose workout is over saves to History and never ends today's workout", () => {
    // The workout the run was in was ended (or a newer one began): the sets go to the run's own.
    client.setQueryData(queryKeys.liveSession(7), { id: 41, startedAt: '2026-12-09T09:00:00.000Z', endedAt: null });
    setRun([person(7)], results);
    mount();
    save();

    expect(writes()).toHaveLength(2);
    expect(endWorkoutNow).not.toHaveBeenCalled();
    expect(endRoutineFor).toHaveBeenCalledWith(7, 'k7');
    expect(showToast).toHaveBeenCalledWith('Routine saved to History');
  });

  // A following phone's start time is the starter's, converted between two clocks, so it can read as
  // before the workout it is in. The server's own answer decides.
  it('ends the workout the server put the run in, whatever the start times say', () => {
    client.setQueryData(queryKeys.liveSession(7), { id: 43, startedAt: new Date(Date.parse(STARTED) + 3000).toISOString(), endedAt: null });
    setRun([{ ...person(7), sessionId: 43 }], results);
    mount();
    save();
    expect(ended()).toEqual([7]);
  });

  it('never ends a different workout, even one that began when the run did', () => {
    client.setQueryData(queryKeys.liveSession(7), { id: 44, startedAt: STARTED, endedAt: null });
    setRun([{ ...person(7), sessionId: 43 }], results);
    mount();
    save();
    expect(endWorkoutNow).not.toHaveBeenCalled();
    expect(showToast).toHaveBeenCalledWith('Routine saved to History');
  });

  it('an ended workout still in the cache counts as over', () => {
    client.setQueryData(queryKeys.liveSession(7), { id: 42, startedAt: STARTED, endedAt: null });
    markSessionEnded(7, 42);
    setRun([person(7)], results);
    mount();
    save();
    expect(endWorkoutNow).not.toHaveBeenCalled();
    expect(showToast).toHaveBeenCalledWith('Routine saved to History');
  });

  it("the sheet's changes are edits on the run", () => {
    setRun([person(7)], results);
    mount();
    fireEvent.click(screen.getByRole('button', { name: 'Plank, Skipped. Edit' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save this after all' }));
    closeSheet();
    fireEvent.click(screen.getByRole('button', { name: 'Goblet Squat, 50 lb × 12. Edit' }));
    fireEvent.change(screen.getByLabelText('Weight (lb)'), { target: { value: '55' } });
    fireEvent.click(screen.getByRole('button', { name: 'Don’t save this' }));
    const edits = play.replace.mock.calls.map(([fn]) => fn(play.run).review);
    expect(edits[0]).toEqual({ 7: { 2: { ticked: true } } });
    expect(edits[1]).toEqual({ 7: { 1: { weight: 55 } } });
    expect(edits[2]).toEqual({ 7: { 1: { ticked: false } } });
  });

  it('reps typed for a skipped exercise count as doing it, and clearing the box does not', () => {
    setRun([person(7)], { ...results, 1: { 7: { seconds: 2, skipped: true, endedAt: T0 + 120_000 } } });
    mount();
    fireEvent.click(screen.getByRole('button', { name: 'Goblet Squat, Skipped. Edit' }));
    fireEvent.change(screen.getByLabelText('Reps'), { target: { value: '' } });
    fireEvent.change(screen.getByLabelText('Reps'), { target: { value: '6' } });
    const edits = play.replace.mock.calls.map(([fn]) => fn(play.run).review[7][1]);
    expect(edits).toEqual([{ reps: null }, { reps: 6, ticked: true }]);
  });

  it('a step already saved during the run shows as saved and is not logged again', () => {
    setRun([person(7)], { ...results, 1: { 7: did(45, 120_000, { set: { tempId: 'optimistic-a', weight: 45, reps: 10 } }) } });
    mount();
    fireEvent.click(screen.getByRole('button', { name: 'Goblet Squat, 45 lb × 10. Edit' }));
    expect(screen.getByText('Saved during the workout. Change it in History.')).toBeInTheDocument();
    closeSheet();
    save();
    expect(writes().map((w) => w.exerciseId)).toEqual([21]);
  });

  describe('started from a program', () => {
    const program = { programId: 3, lap: 1, week: 2, workoutId: 12 };
    const entries = () => dispatchDurableWrite.mock.calls.filter(([, key]) => key[0] === 'programEntry').map(([, , vars]) => vars);

    it('counts there once saved, named by its run', () => {
      client.setQueryData(queryKeys.liveSession(7), { id: 40, startedAt: STARTED, endedAt: null });
      setRun([{ ...person(7), program }], results);
      mount();
      save();
      expect(entries()).toEqual([
        { ...program, personId: 7, kind: 'DONE', key: 'k7', routineName: 'Intervals', happenedAt: new Date(T0 + 300_000).toISOString() },
      ]);
    });

    it('doesn’t count with nothing done in it', () => {
      setRun([{ ...person(7), program }], { 0: { 7: { seconds: 2, skipped: true, endedAt: T0 + 1000 } } });
      mount();
      save();
      expect(entries()).toEqual([]);
    });
  });

  it('Discard ends the routine and saves nothing', () => {
    setRun([person(7)], results);
    mount();
    discard();
    expect(openConfirm.mock.calls[0][0]).toBe('Nothing from this routine will be saved.');
    openConfirm.mock.calls[0][1]();
    expect(endRoutineFor).toHaveBeenCalledWith(7, 'k7');
    expect(play.clear).toHaveBeenCalled();
    expect(dispatchDurableWrite).not.toHaveBeenCalled();
    expect(endWorkoutNow).not.toHaveBeenCalled();
  });

  it('Discard says the sets saved during the workout stay', () => {
    setRun([person(7)], { ...results, 1: { 7: did(45, 120_000, { set: { tempId: 'optimistic-a' } }) } });
    mount();
    discard();
    expect(openConfirm.mock.calls[0][0]).toBe(
      'Nothing from this routine will be saved. Sets saved during the workout stay in History.',
    );
  });

  it('Discard also ends the workout the routine opened, only while nothing is in it', () => {
    setRun([{ ...person(7), freshWorkout: true }], results);
    mount();
    discard();
    openConfirm.mock.calls[0][1]();
    expect(endWorkoutNow).toHaveBeenCalledWith(7, expect.any(Object), expect.anything());

    vi.mocked(endWorkoutNow).mockClear();
    mockHasSets = true;
    try {
      openConfirm.mock.calls[0][1]();
      expect(endWorkoutNow).not.toHaveBeenCalled();
    } finally {
      mockHasSets = false;
    }
  });
});

describe('TimedReview, rounds', () => {
  it('groups the sets of the only exercise into one line, one not done as "–"', () => {
    const squat = STEPS[1];
    const steps = [1, 2].map((round) => ({ ...squat, baseIndex: 0, round, section: 'main' }));
    setRun([person(7)], { 0: { 7: did(45, 120_000) } });
    play.run = { ...play.run, steps, rounds: 2 };
    mount();
    expect(screen.getByRole('group', { name: 'Workout' })).toBeInTheDocument();
    // One exercise is a plain row, its rounds in its numbers.
    expect(document.querySelector('.routine-list--repeats')).toBeNull();
    const line = screen.getByRole('button', { name: 'Goblet Squat, 50 lb × 12, not done. Edit' });
    fireEvent.click(line);
    // What the rounds' boxes hold (Duet, Dec 11: a lone box said nothing).
    expect(screen.getByRole('dialog').querySelector('.review-rounds-head')).toHaveTextContent('Reps');
    expect(screen.getByRole('button', { name: 'Set 1 done' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: 'Set 2 done' })).toHaveAttribute('aria-pressed', 'false');
    fireEvent.click(screen.getByRole('button', { name: 'Set 2 done' }));
    expect(play.replace.mock.calls.at(-1)[0](play.run).review).toEqual({ 7: { 1: { ticked: true } } });
    fireEvent.click(screen.getByRole('switch', { name: 'Different weight each set' }));
    expect(play.replace.mock.calls.at(-1)[0](play.run).review).toEqual({ 7: { 'line-0': { split: true, weights: null } } });
  });

  it('opens on a line per round when the plan had a different weight each round', () => {
    const squat = { ...STEPS[1], baseIndex: 0, section: 'main' };
    const steps = [[50, 12], [60, 10]].map(([weight, reps], i) => ({
      ...squat, round: i + 1, targets: { 7: { weight, unit: 'lb', reps } },
    }));
    setRun([person(7)], { 0: { 7: did(45, 120_000) }, 1: { 7: did(45, 240_000) } });
    play.run = { ...play.run, steps, rounds: 2 };
    mount();
    fireEvent.click(screen.getByRole('button', { name: 'Goblet Squat, 50×12, 60×10 lb. Edit' }));
    expect(screen.getByRole('switch', { name: 'Different weight each set' })).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByLabelText('Weight (lb), Set 1')).toHaveValue('50');
    expect(screen.getByLabelText('Weight (lb), Set 2')).toHaveValue('60');
    expect(screen.getByLabelText('Reps, Set 2')).toHaveValue('10');
  });
});

describe('TimedReview, together', () => {
  const results = {
    0: { 7: did(60, 70_000, { clockTimed: true }), 8: did(60, 70_000, { clockTimed: true }) },
    1: { 7: did(45, 120_000), 8: did(50, 125_000) },
  };

  // Duet, 2026-12-25: "9 sets for 6 people" when some of them had logged nothing.
  it('counts only the people with sets to save', () => {
    setRun([person(7), person(8)], { 0: { 7: results[0][7] }, 1: { 7: results[1][7] } });
    mount();
    expect(screen.getByText('for Nate')).toBeInTheDocument();
    expect(screen.queryByText('for 2 people')).toBeNull();
  });

  it("Done saves everyone's lines, each as their own", () => {
    client.setQueryData(queryKeys.liveSession(7), { id: 40, startedAt: STARTED, endedAt: null });
    setRun([person(7), person(8)], results);
    mount();
    const pills = screen.getByRole('group', { name: 'People' });
    expect(within(pills).getByRole('button', { name: 'Nate' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByText('for 2 people')).toBeInTheDocument();
    expect(screen.getByText('4 sets')).toBeInTheDocument();

    save();
    const byPerson = (id) => writes().filter((w) => w.personId === id);
    expect(byPerson(7)).toHaveLength(2);
    expect(byPerson(8)).toHaveLength(2);
    expect(byPerson(8)[1]).toMatchObject({ weight: 30, reps: 10, elapsedSeconds: 50, routineRun: { key: 'k8', groupKey: 'g' } });
    // Both routines end now: a reload used to bring the old step card back.
    expect(endRoutineFor).toHaveBeenCalledWith(8, 'k8');
    expect(endRoutineFor).toHaveBeenCalledWith(7, 'k7');
    // Max has no live workout cached here, so there is nothing of his to end.
    expect(ended()).toEqual([7]);
  });

  it("ends everyone's workout whose workout this run is part of", () => {
    client.setQueryData(queryKeys.liveSession(7), { id: 40, startedAt: STARTED, endedAt: null });
    client.setQueryData(queryKeys.liveSession(8), { id: 41, startedAt: STARTED, endedAt: null });
    setRun([person(7), person(8)], results);
    mount();
    save();
    expect(ended()).toEqual([7, 8]);
    expect(showToast).toHaveBeenCalledWith('Workouts saved to History');
  });

  // Duet, Dec 17: Save all from a person whose workout isn't the run's left every workout open.
  it('ends the workouts that hold the run when the person on screen isn’t in it', () => {
    useAppState.mockReturnValue({ endRoutineFor, setRestTimer: vi.fn(), forgetDraft: vi.fn(), activePersonId: 9 });
    client.setQueryData(queryKeys.liveSession(7), { id: 40, startedAt: STARTED, endedAt: null });
    client.setQueryData(queryKeys.liveSession(8), { id: 41, startedAt: STARTED, endedAt: null });
    setRun([person(7), person(8)], results);
    mount();
    save();
    expect(ended()).toEqual([7, 8]);
  });

  it("counts a person's lines with no numbers on their pill, and their tab shows the line", () => {
    const missing = STEPS.map((step) => (step.stepId === 2 ? { ...step, targets: { 7: step.targets[7] } } : step));
    setRun([person(7), person(8)], results);
    play.run = { ...play.run, steps: missing };
    mount();
    const max = screen.getByRole('button', { name: 'Max, 1 line has no numbers yet' });
    expect(within(max).getByText('1')).toBeInTheDocument();
    fireEvent.click(max);
    const line = screen.getByRole('button', { name: 'Max, Goblet Squat, missing lb × missing, no weight and reps yet. Add' });
    fireEvent.click(line);
    expect(screen.getByText('Fill in what you know. A blank saves as not recorded.')).toBeInTheDocument();
  });

  // Nate, 2026-12-29: a family's timed routine ended with 24 empty boxes though the timer had every round.
  it('shows the time where only reps are missing, asks nobody for them, and calls nothing missing', () => {
    const noReps = STEPS.map((step) => (step.stepId === 2 ? { ...step, targets: { 7: { weight: 50, unit: 'lb' }, 8: { weight: 20, unit: 'lb' } } } : step));
    client.setQueryData(queryKeys.liveSession(7), { id: 40, startedAt: STARTED, endedAt: null });
    setRun([person(7), person(8)], results);
    play.run = { ...play.run, steps: noReps };
    mount();
    expect(screen.getByText('Log reps for anything you counted. Tap a line.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /no numbers yet/ })).toBeNull();
    expect(screen.queryByText('Blanks are fine to leave')).toBeNull();
    const line = screen.getByRole('button', { name: 'Nate, Goblet Squat, 50 lb · 0:45. Log reps' });
    expect(line.querySelector('.review-blank')).toBeNull();
    expect(within(line).getByText('Log reps')).toBeInTheDocument();
    fireEvent.click(line);
    expect(screen.getByText('Log reps if you counted. The time is saved either way.')).toBeInTheDocument();
    closeSheet();

    save();
    expect(writes().find((w) => w.exerciseId === 22)).toMatchObject({ weight: 50, reps: 0, repsNotRecorded: true, elapsedSeconds: 45 });
    expect(showToast.mock.calls[0][0]).not.toMatch(/numbers/);
  });

  it('nobody this login cannot log for gets a pill or a set', () => {
    mockCanWrite = (id) => String(id) === '7';
    setRun([person(7), person(8)], results);
    mount();
    expect(screen.queryByRole('group', { name: 'People' })).toBeNull();
    save();
    expect(writes().every((w) => w.personId === 7)).toBe(true);
  });
});

// Phase 6: Max went on following on his own phone, so his review and his workout are his phone's.
describe('TimedReview, someone reviewing on their own phone', () => {
  const results = {
    0: { 7: did(60, 70_000, { clockTimed: true }), 8: did(60, 70_000, { clockTimed: true }) },
    1: { 7: did(45, 120_000), 8: did(45, 120_000) },
  };

  it('says so, gives them no pill, and saves nothing for them', () => {
    client.setQueryData(queryKeys.liveSession(7), { id: 40, startedAt: STARTED, endedAt: null });
    client.setQueryData(queryKeys.liveSession(8), { id: 41, startedAt: STARTED, endedAt: null });
    setRun([person(7), { ...person(8), away: true }], results);
    mount();
    expect(screen.queryByRole('group', { name: 'People' })).toBeNull();
    toFinish();
    expect(screen.getByText('Max saves on their own phone.')).toBeInTheDocument();
    save();
    expect(writes().every((w) => w.personId === 7)).toBe(true);
    expect(endRoutineFor).not.toHaveBeenCalledWith(8, expect.anything());
    expect(ended()).toEqual([7]);
  });

  it('Discard never ends their workout', () => {
    setRun([{ ...person(7), freshWorkout: true }, { ...person(8), freshWorkout: true, away: true }], results);
    mount();
    discard();
    openConfirm.mock.calls[0][1]();
    expect(endWorkoutNow).toHaveBeenCalledTimes(1);
    expect(endWorkoutNow).toHaveBeenCalledWith(7, expect.any(Object), expect.anything());
  });
});

// Phase 6: Max left Nate's routine on his own phone (Leave). The Leave confirm promised a way back
// before saving (Duet, Dec 16).
describe('TimedReview, after leaving someone else\'s routine', () => {
  const results = { 0: { 8: did(60, 70_000, { clockTimed: true }) } };

  function leftRun() {
    setRun([person(8)], results);
    play.run = {
      ...play.run,
      seg: 1,
      group: { key: 'g', role: 'follower', personId: 8, starterName: 'Nate', left: true },
    };
  }

  it('offers Back to the routine, through the follow page', () => {
    leftRun();
    mount();
    toFinish();
    expect(screen.getByText(/You left Nate’s routine/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Back to the routine' }));
    expect(screen.getByText('Follow page')).toBeInTheDocument();
  });

  it('a starter\'s own review offers no way back', () => {
    setRun([person(7)], { 0: { 7: did(60, 70_000, { clockTimed: true }) } });
    mount();
    toFinish();
    expect(screen.queryByRole('button', { name: 'Back to the routine' })).toBeNull();
  });
});

describe('TimedFinish, one page at the end', () => {
  const together = {
    0: { 7: did(60, 70_000, { clockTimed: true }), 8: did(60, 70_000, { clockTimed: true }) },
    1: { 7: did(45, 120_000), 8: did(50, 125_000) },
  };
  function openFinish(people, results, patch = {}) {
    setRun(people, results);
    play.run = { ...play.run, celebrated: false, ...patch };
    mount();
  }

  it('gives everyone who did it a card of their own', () => {
    openFinish([person(7), person(8)], together);
    expect(screen.getByRole('heading', { name: 'Nice work, everyone' })).toBeInTheDocument();
    const cards = [...document.querySelectorAll('.brand-card')];
    expect(cards.map((c) => c.querySelector('.brand-card__name').textContent)).toEqual(['Nate', 'Max']);
    expect(screen.getByRole('button', { name: "Max's card" })).toBeInTheDocument();
  });

  // Nate, 2026-12-30: "instead of 'add reps', we say 'log reps'".
  it('offers to log reps nobody counted, and asks for nothing', () => {
    const noReps = STEPS.map((step) => (step.stepId === 2 ? { ...step, targets: { 7: { weight: 50, unit: 'lb' } } } : step));
    openFinish([person(7)], { 1: { 7: did(45, 120_000) } }, { steps: noReps });
    expect(screen.getByRole('button', { name: 'Log reps' })).toBeInTheDocument();
    expect(screen.queryByText(/add reps/i)).toBeNull();
    expect(screen.getByRole('button', { name: 'Done' })).toBeInTheDocument();
  });

  // A fresh pair of eyes, 2026-12-30: it asked for reps that had just been put in, as if nothing were saved.
  it('knows when some reps are in, and when all are', () => {
    const steps = STEPS.map((step) => (step.stepId === 2 ? { ...step, targets: { 7: { weight: 50, unit: 'lb' } } } : step));
    const more = [steps[0], steps[1], { ...steps[1], stepId: 3, baseIndex: 2 }];
    const done = { 1: { 7: did(45, 120_000) }, 2: { 7: did(45, 180_000) } };
    openFinish([person(7)], done, { steps: more, review: { 7: { 1: { reps: 15 } } } });
    expect(screen.getByText('Some reps are in')).toBeInTheDocument();
    expect(screen.queryByText('Counted your reps?')).toBeNull();
    view.unmount();
    openFinish([person(7)], done, { steps: more, review: { 7: { 1: { reps: 15 }, 2: { reps: 9 } } } });
    expect(screen.getByText('Change anything, or pick next time’s weights.')).toBeInTheDocument();
    view.unmount();
    // Only a hold: no weights to speak of.
    openFinish([person(7)], { 0: { 7: did(60, 60_000) } });
    expect(screen.getByText('Change anything before it’s saved.')).toBeInTheDocument();
  });

  it('asks for a missing weight before it can be saved, once', () => {
    const noWeight = STEPS.map((step) => (step.stepId === 2 ? { ...step, targets: {} } : step));
    openFinish([person(7)], { 1: { 7: did(45, 120_000) } }, { steps: noWeight });
    expect(screen.getByText('Goblet Squat still needs a weight.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Done' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Add weights' }));
    play = { ...play, run: play.replace.mock.calls.at(-1)[0](play.run) };
    useTimedPlay.mockReturnValue(play);
    view.rerender(tree());
    expect(screen.getByRole('region', { name: 'Routine review' })).toBeInTheDocument();
    // Left blank: it may be.
    save();
    expect(writes()).toHaveLength(1);
    expect(showToast).toHaveBeenCalledWith('Routine saved to History. 1 line was saved without all its numbers.');
  });

  // 2.7's end user test, TMR-F5: it opened whoever's card was showing, who missed nothing.
  it('opens the person who misses the weight', () => {
    const steps = STEPS.map((step) => (step.stepId === 2 ? { ...step, targets: { 7: { weight: 50, unit: 'lb', reps: 8 } } } : step));
    openFinish([person(7), person(8)], { 1: { 7: did(45, 120_000), 8: did(45, 120_000) } }, { steps });
    fireEvent.click(screen.getByRole('button', { name: 'Add weights' }));
    expect(play.replace.mock.calls.at(-1)[0](play.run).reviewOf).toBe(8);
  });

  it('puts a routine with nothing done away, with nothing to discard', () => {
    openFinish([person(7)], { 0: { 7: { seconds: 1, skipped: true, endedAt: T0 + 1000 } } });
    expect(screen.getByRole('heading', { name: 'Nothing logged this time' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Discard' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    expect(writes()).toEqual([]);
    expect(play.clear).toHaveBeenCalled();
  });
});

// test-2.6: a hold held until Done was counted as it was, and still read "A countdown counts as held for its whole time."
it('explains a countdown’s time only where there was a countdown', () => {
  const hint = (steps) => {
    setRun([person(7)], { 2: { 7: did(30, 60_000) } });
    play.run = { ...play.run, steps };
    mount();
    fireEvent.click(screen.getByRole('button', { name: /^Plank/ }));
    const shown = screen.queryByText(/^A countdown counts as held/) != null;
    view.unmount();
    return shown;
  };
  expect(hint(STEPS)).toBe(true);
  expect(hint([STEPS[0], STEPS[1], { ...STEPS[2], stepMode: 'until_done', durationSeconds: null }])).toBe(false);
});

describe('TimedReview, somebody did another exercise', () => {
  const GOBLET = { stepId: 2, exerciseId: 22, exerciseName: 'Goblet Squat', trackingType: 'strength', stepMode: 'until_done', durationSeconds: null, targets: { 7: { weight: 50, unit: 'lb', reps: 12 } } };
  const SPLIT = { exerciseId: 24, exerciseName: 'Split Squat', trackingType: 'strength' };
  const rounds = [1, 2, 3].map((round) => ({ ...GOBLET, round, baseIndex: 0, alternatives: [{ ...SPLIT, note: null }] }));

  function open() {
    useExercises.mockReturnValue({ exercises: [...CATALOG, { id: 24, name: 'Split Squat', trackingType: 'strength', loadType: 'external' }] });
    setRun([person(7), person(8)], Object.fromEntries(rounds.map((_, i) => [i, { 7: did(40, 60_000 * (i + 1)) }])));
    play.run = { ...play.run, steps: rounds, rounds: 3 };
    // The run held as the provider holds it, so a change shows.
    play.replace = vi.fn((fn) => {
      play = { ...play, run: fn(play.run) };
      useTimedPlay.mockReturnValue(play);
    });
    mount();
    return { ...view, again: () => view.rerender(tree()) };
  }

  it('changes some of the rounds, and keeps it for next time once saved', async () => {
    const { again } = open();
    fireEvent.click(screen.getByRole('button', { name: /Goblet Squat/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Swap' }));
    const sheet = within(screen.getByRole('dialog', { name: 'What did Nate do?' }));
    fireEvent.click(sheet.getByRole('button', { name: /^Split Squat/ }));
    fireEvent.click(sheet.getByRole('button', { name: 'Set 1' }));
    fireEvent.click(sheet.getByRole('switch', { name: 'Keep for next time' }));
    expect(play.replace).not.toHaveBeenCalled();
    fireEvent.click(sheet.getByRole('button', { name: 'Done' }));
    again();

    // The sheet is now the swapped rounds' line.
    expect(screen.getByRole('dialog')).toHaveTextContent('Instead of Goblet Squat');
    expect([0, 1, 2].map((i) => play.run.swaps[7][i]?.exerciseId)).toEqual([undefined, 24, 24]);
    expect(play.run.keep[7][2]).toEqual(SPLIT);
  });

  it('changes nothing from the X', () => {
    open();
    fireEvent.click(screen.getByRole('button', { name: /Goblet Squat/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Swap' }));
    fireEvent.click(screen.getByRole('button', { name: /^Split Squat/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(play.replace).not.toHaveBeenCalled();
  });

  it('sends each kept choice with the save', async () => {
    const { again } = open();
    play.run = { ...play.run, keep: { 7: { 2: SPLIT } }, swaps: { 7: { 0: SPLIT, 1: SPLIT, 2: SPLIT } }, people: [person(7)] };
    useTimedPlay.mockReturnValue(play);
    again();
    // Weight never carries to another exercise, so it is asked for.
    play.run = { ...play.run, review: { 7: Object.fromEntries([0, 1, 2].map((i) => [i, { weight: 20 }])) } };
    useTimedPlay.mockReturnValue(play);
    again();
    save();
    await vi.waitFor(() =>
      expect(dispatchDurableWrite).toHaveBeenCalledWith(client, ['keepStepChoice'], expect.objectContaining({ personId: 7, routineId: 5, stepId: 2, exerciseId: 24 })),
    );
    expect(writes().filter((w) => w.reps != null).map((w) => w.exerciseId)).toEqual([24, 24, 24]);
  });
});

describe('TimedReview, for next time', () => {
  const rounds = [0, 1].map((round) => ({ ...STEPS[1], stepId: 2, baseIndex: 0, round: round + 1, targets: {} }));

  function open({ reps = [12, 12], planned = {}, plan = 'FREE', suggestWeights = true, runKey = 'k7' } = {}) {
    useAuth.mockReturnValue({ people: [{ id: 7, name: 'Nate', suggestWeights }], account: { defaultUnit: 'lb', plan } });
    client.setQueryData(queryKeys.routines(7), [
      { id: 5, exercises: [{ id: 2, exerciseId: STEPS[1].exerciseId, exerciseName: STEPS[1].exerciseName, targetWeight: null, targetReps: null, ...planned }] },
    ]);
    setRun([{ ...person(7), runKey }], { 0: { 7: did(40, 60_000) }, 1: { 7: did(40, 120_000) } });
    play.run = { ...play.run, steps: rounds, rounds: 2, review: { 7: { 0: { weight: 30, reps: reps[0] }, 1: { weight: 30, reps: reps[1] } } } };
    play.replace = vi.fn((fn) => {
      play = { ...play, run: fn(play.run) };
      useTimedPlay.mockReturnValue(play);
      view.rerender(tree());
    });
    useTimedPlay.mockReturnValue(play);
    mount();
  }
  const raised = () => dispatchDurableWrite.mock.calls.filter(([, [key]]) => key === 'raiseTarget').map(([, , vars]) => vars);
  const remember = () => screen.queryByRole('switch', { name: 'Remember these weights' });
  const NONE = { weight: null, reps: null, unit: null };

  it('keeps the weights, not the reps, behind the sets it saves', () => {
    open({ reps: [10, 9] });
    expect(remember()).toBeChecked();
    save();
    expect(raised()).toEqual([expect.objectContaining({ personId: 7, routineId: 5, stepId: 2, from: NONE, to: { weight: 30, reps: null, unit: 'lb' } })]);
    expect(dispatchDurableWrite.mock.calls.map(([, [key]]) => key)).toEqual(['logSet', 'logSet', 'raiseTarget']);
  });

  it('keeps nothing with the switch off', () => {
    open({ reps: [10, 9] });
    fireEvent.click(remember());
    expect(remember()).not.toBeChecked();
    save();
    expect(raised()).toEqual([]);
  });

  it('has no switch when these are the weights planned', () => {
    open({ planned: { targetWeight: 30, targetUnit: 'lb' } });
    expect(remember()).toBeNull();
  });

  it('offers a little more when it was easy, and Undo takes it back', () => {
    open();
    fireEvent.click(screen.getByRole('button', { name: /: try 32.5 lb next time$/ }));
    expect(screen.getByRole('status')).toHaveTextContent('32.5 lb next time');
    fireEvent.click(screen.getByRole('button', { name: /^Undo/ }));
    fireEvent.click(screen.getByRole('button', { name: /: try 32.5 lb next time$/ }));
    save();
    expect(raised().map((v) => v.to)).toEqual([{ weight: 32.5, reps: null, unit: 'lb' }]);
  });

  it('offers nothing to somebody who has suggestions off', () => {
    open({ suggestWeights: false });
    expect(screen.queryByRole('button', { name: /next time/ })).toBeNull();
    expect(remember()).toBeInTheDocument();
  });

  // Once for a weight: somebody who lifts heavier on their own has the same reason in every workout.
  it('offers one step up for what they lift outside the routine, says why, and only the once', async () => {
    const startedAt = new Date().toISOString();
    getHistory.mockResolvedValue([{ id: 90, startedAt, entries: [{ exerciseId: 22, sets: [{ weight: 45, reps: 12, unit: 'lb' }] }] }]);
    const offer = () => screen.queryByRole('button', { name: /: try 32.5 lb next time$/ });
    open({ reps: [10, 9] });
    expect(await screen.findByText('You did 45 lb × 12 today')).toBeInTheDocument();
    fireEvent.click(offer());
    expect(screen.queryByText('You did 45 lb × 12 today')).toBeNull();
    save();
    expect(raised().map((v) => v.to)).toEqual([{ weight: 32.5, reps: null, unit: 'lb' }]);
    cleanup();

    open({ reps: [10, 9] }); // the same run, opened again after a reload
    expect(await screen.findByText('You did 45 lb × 12 today')).toBeInTheDocument();
    cleanup();

    open({ reps: [10, 9], runKey: 'later' });
    expect(offer()).toBeNull();
    cleanup();
    open({ reps: [12, 12], runKey: 'later still' }); // easy in the routine itself is another reason
    expect(offer()).toBeInTheDocument();
  });

  it("leaves a trainer's planned weight alone", () => {
    open({ plan: 'PRO', planned: { targetWeight: 25, targetUnit: 'lb' } });
    expect(remember()).toBeNull();
    save();
    expect(raised()).toEqual([]);
  });
});
