import { fireEvent, render, screen, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import TimedReview from './TimedReview';
import { useTimedPlay } from '../../context/TimedPlayContext';
import { useAuth } from '../../context/AuthContext';
import { useAppState } from '../../context/AppStateContext';
import { useUI } from '../../context/UIContext';
import { useExercises } from '../../hooks/useExercises';
import { dispatchDurableWrite } from '../../lib/queryClient';
import { endWorkoutNow } from '../../lib/endWorkout';
import { queryKeys } from '../../api/queryKeys';
import { markSessionEnded } from '../../lib/endedSessions';

// The review (phase 5): what it lists, what Save / Log everything send, and where they lead.
// What a row means is timedReview.test.js's; this is the screen.

vi.mock('../../context/TimedPlayContext', () => ({ useTimedPlay: vi.fn() }));
vi.mock('../../context/AuthContext', () => ({ useAuth: vi.fn() }));
vi.mock('../../context/AppStateContext', () => ({ useAppState: vi.fn() }));
vi.mock('../../context/UIContext', () => ({ useUI: vi.fn() }));
vi.mock('../../hooks/useExercises', () => ({ useExercises: vi.fn() }));
vi.mock('../../lib/queryClient', () => ({ dispatchDurableWrite: vi.fn(), LOG_SET_MUTATION_KEY: ['logSet'] }));
// Ending a workout is lib/endWorkout's (EndWorkoutSheet shares it); here only whether Discard asks.
let mockHasSets = false;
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
const setEndSheet = vi.fn();
const showToast = vi.fn();

function person(personId) {
  return { personId, runKey: `k${personId}`, groupKey: 'g', startedAt: STARTED, from: 0, to: null };
}

function setRun(people, results) {
  const run = {
    v: 1, key: 'g', routineId: 5, routineName: 'Intervals', startedAt: T0, steps: STEPS,
    people, seg: 6, segStartedAt: T0, pausedAt: null, extra: 0, results, status: 'review',
    endedAt: T0 + 300_000,
  };
  play = { ready: true, run, inReview: true, clear: vi.fn(), replace: vi.fn() };
  useTimedPlay.mockReturnValue(play);
}

const did = (seconds, at, extra = {}) => ({ seconds, skipped: false, endedAt: T0 + at, clockTimed: false, ...extra });

function mount() {
  return render(tree());
}

function tree() {
  return (
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={['/app/log', '/app/play']} initialIndex={1}>
        <Routes>
          <Route path="/app/play" element={<TimedReview />} />
          <Route path="/app/log" element={<p>Log page</p>} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  client = new QueryClient();
  useAuth.mockReturnValue({ people: [{ id: 7, name: 'Nate' }, { id: 8, name: 'Max' }], account: { defaultUnit: 'lb' } });
  useAppState.mockReturnValue({ endRoutineFor, activePersonId: 7 });
  useUI.mockReturnValue({ openConfirm, setEndSheet, showToast });
  useExercises.mockReturnValue({ exercises: CATALOG });
});

const writes = () => dispatchDurableWrite.mock.calls.map((c) => c[2]);

describe('TimedReview, on your own', () => {
  const results = {
    0: { 7: did(60, 70_000, { clockTimed: true }) },
    1: { 7: did(45, 120_000) },
    2: { 7: { seconds: 2, skipped: true, endedAt: T0 + 125_000 } },
  };

  it('lists each step as it will be saved, a skipped one unticked', () => {
    setRun([person(7)], results);
    mount();
    // The Plank's result, and its Time field (a Countdown's time can be lowered before saving).
    expect(screen.getAllByText('1:00')).toHaveLength(2);
    expect(screen.getByText('50 lb × 12 in 0:45')).toBeInTheDocument();
    expect(screen.getByText('Skipped')).toBeInTheDocument();
    expect(screen.getByRole('checkbox', { name: 'Log Plank' })).not.toBeChecked();
    expect(screen.getByRole('checkbox', { name: 'Log Row' })).toBeChecked();
    expect(screen.queryByRole('button', { name: 'Log everything' })).toBeNull();
  });

  it('Save goes to a missing reps field instead of saving, and saves once it is typed', () => {
    setRun([person(7)], results);
    play.run = { ...play.run, steps: STEPS.map((s) => (s.stepId === 2 ? { ...s, targets: {} } : s)) };
    const view = mount();
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(dispatchDurableWrite).not.toHaveBeenCalled();
    expect(screen.getByLabelText(/Reps/)).toHaveFocus();
    expect(screen.getByText('Add reps, or untick this step.')).toBeInTheDocument();

    // Typed (the edit lands on the run), the same Save saves it.
    play.run = { ...play.run, review: { 7: { 1: { reps: 11 } } } };
    useTimedPlay.mockReturnValue({ ...play });
    view.rerender(tree());
    expect(screen.queryByText('Add reps, or untick this step.')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(writes().find((w) => w.exerciseId === 22)).toMatchObject({ reps: 11, weightNotRecorded: true });
  });

  it('Save logs the ticked steps at their own times and opens Routine complete', () => {
    client.setQueryData(queryKeys.liveSession(7), { id: 40, startedAt: STARTED, endedAt: null });
    setRun([person(7)], results);
    mount();
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    expect(writes()).toHaveLength(2);
    expect(writes()[0]).toMatchObject({ exerciseId: 21, durationSeconds: 60, clockTimed: true, clientLoggedAt: new Date(T0 + 70_000).toISOString() });
    expect(writes()[1]).toMatchObject({ exerciseId: 22, weight: 50, reps: 12, elapsedSeconds: 45, idempotencyKey: 'review-k7-1' });
    expect(play.clear).toHaveBeenCalled();
    expect(screen.getByText('Log page')).toBeInTheDocument();
    expect(setEndSheet).toHaveBeenCalledWith(expect.objectContaining({
      personId: 7,
      routine: expect.objectContaining({ name: 'Intervals', status: '2 of 3 done · 1 skipped', hadSets: true }),
    }));
    // The routine's end sheet ends this person's routine; nothing else does.
    expect(endRoutineFor).not.toHaveBeenCalled();
  });

  it("a run whose workout is over saves to History and never asks about today's workout", () => {
    // The workout the run was in was ended (or a newer one began): the sets go to the run's own.
    client.setQueryData(queryKeys.liveSession(7), { id: 41, startedAt: '2026-12-09T09:00:00.000Z', endedAt: null });
    setRun([person(7)], results);
    mount();
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    expect(writes()).toHaveLength(2);
    expect(setEndSheet).not.toHaveBeenCalled();
    expect(endRoutineFor).toHaveBeenCalledWith(7, 'k7');
    expect(showToast).toHaveBeenCalledWith('Routine saved to History.');
  });

  it('an ended workout still in the cache counts as over', () => {
    client.setQueryData(queryKeys.liveSession(7), { id: 42, startedAt: STARTED, endedAt: null });
    markSessionEnded(7, 42);
    setRun([person(7)], results);
    mount();
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(setEndSheet).not.toHaveBeenCalled();
    expect(showToast).toHaveBeenCalledWith('Routine saved to History.');
  });

  it('ticking a skipped step and changing a weight are edits on the run', () => {
    setRun([person(7)], results);
    mount();
    fireEvent.click(screen.getByRole('checkbox', { name: 'Log Plank' }));
    fireEvent.change(screen.getByLabelText('Weight (lb)'), { target: { value: '55' } });
    const edits = play.replace.mock.calls.map(([fn]) => fn(play.run).review);
    expect(edits[0]).toEqual({ 7: { 2: { ticked: true } } });
    expect(edits[1]).toEqual({ 7: { 1: { weight: 55 } } });
  });

  it('a step already saved during the run shows as saved and is not logged again', () => {
    setRun([person(7)], { ...results, 1: { 7: did(45, 120_000, { set: { tempId: 'optimistic-a' } }) } });
    mount();
    expect(screen.getByText('Saved')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(writes().map((w) => w.exerciseId)).toEqual([21]);
  });

  it('Discard ends the routine and saves nothing', () => {
    setRun([person(7)], results);
    mount();
    fireEvent.click(screen.getByRole('button', { name: 'Discard this routine' }));
    openConfirm.mock.calls[0][1]();
    expect(endRoutineFor).toHaveBeenCalledWith(7, 'k7');
    expect(play.clear).toHaveBeenCalled();
    expect(dispatchDurableWrite).not.toHaveBeenCalled();
    expect(endWorkoutNow).not.toHaveBeenCalled();
  });

  it('Discard also ends the workout the routine opened, only while nothing is in it', () => {
    setRun([{ ...person(7), freshWorkout: true }], results);
    mount();
    fireEvent.click(screen.getByRole('button', { name: 'Discard this routine' }));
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

describe('TimedReview, together', () => {
  const results = {
    0: { 7: did(60, 70_000, { clockTimed: true }), 8: did(60, 70_000, { clockTimed: true }) },
    1: { 7: did(45, 120_000), 8: did(50, 125_000) },
  };

  it("Log everything saves everyone's list, each as their own", () => {
    client.setQueryData(queryKeys.liveSession(7), { id: 40, startedAt: STARTED, endedAt: null });
    setRun([person(7), person(8)], results);
    mount();
    expect(screen.getByRole('heading', { name: 'Nate' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Max' })).toBeInTheDocument();
    // Read-only until "Edit by person".
    expect(screen.queryByRole('checkbox')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Log everything' }));
    const byPerson = (id) => writes().filter((w) => w.personId === id);
    expect(byPerson(7)).toHaveLength(2);
    expect(byPerson(8)).toHaveLength(2);
    expect(byPerson(8)[1]).toMatchObject({ weight: 30, reps: 10, elapsedSeconds: 50, routineRun: { key: 'k8', groupKey: 'g' } });
    // Max's routine ends now; Nate (on this device) gets Routine complete.
    expect(endRoutineFor).toHaveBeenCalledWith(8, 'k8');
    expect(endRoutineFor).not.toHaveBeenCalledWith(7, 'k7');
    // Nate, Dec 7: the routine's End ends everyone's workout on this device, Max's with Nate's.
    // Max has no live workout cached here, so there is nothing of his to end.
    expect(setEndSheet).toHaveBeenCalledWith(expect.objectContaining({ personId: 7, alsoEnds: [] }));
  });

  it("offers to end everyone's workout whose workout this run is part of", () => {
    client.setQueryData(queryKeys.liveSession(7), { id: 40, startedAt: STARTED, endedAt: null });
    client.setQueryData(queryKeys.liveSession(8), { id: 41, startedAt: STARTED, endedAt: null });
    setRun([person(7), person(8)], results);
    mount();

    fireEvent.click(screen.getByRole('button', { name: 'Log everything' }));
    expect(setEndSheet).toHaveBeenCalledWith(expect.objectContaining({ personId: 7, alsoEnds: [8] }));
  });

  it("asks for reps nobody knows instead of saving them as 0, starting at that person's page", () => {
    const missing = STEPS.map((step) =>
      step.stepId === 2 ? { ...step, targets: { 7: step.targets[7] } } : step,
    );
    setRun([person(7), person(8)], results);
    play.run = { ...play.run, steps: missing };
    mount();
    // Max has no target and has never done it: his row says so before anything is pressed.
    expect(screen.getByText('Add reps')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Log everything' }));
    expect(dispatchDurableWrite).not.toHaveBeenCalled();
    expect(play.clear).not.toHaveBeenCalled();
    const pager = screen.getByRole('region', { name: 'Edit by person' });
    expect(within(pager).getByText('Max')).toBeInTheDocument();
    const reps = within(pager).getByLabelText(/Reps/);
    expect(reps).toHaveFocus();
    expect(reps).toHaveAttribute('aria-invalid', 'true');
    expect(within(pager).getByText('Add reps, or untick this step.')).toBeInTheDocument();
  });

  it('Edit by person pages through people, by arrow and by swipe', () => {
    setRun([person(7), person(8)], results);
    mount();
    fireEvent.click(screen.getByRole('button', { name: 'Edit by person' }));
    const pager = screen.getByRole('region', { name: 'Edit by person' });
    expect(within(pager).getByText('Nate')).toBeInTheDocument();
    expect(within(pager).getByText('1 of 2')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Next person' }));
    expect(screen.getByText('Max')).toBeInTheDocument();

    const region = screen.getByRole('region', { name: 'Edit by person' });
    fireEvent.touchStart(region, { touches: [{ clientX: 50 }] });
    fireEvent.touchEnd(region, { changedTouches: [{ clientX: 200 }] });
    expect(screen.getByText('Nate')).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Reps'), { target: { value: '8' } });
    expect(play.replace.mock.calls.at(-1)[0](play.run).review).toEqual({ 7: { 1: { reps: 8 } } });

    fireEvent.click(screen.getByRole('button', { name: 'Done editing' }));
    expect(screen.getByRole('button', { name: 'Log everything' })).toBeInTheDocument();
  });
});
