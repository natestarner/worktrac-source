import { MutationObserver, QueryClientProvider, onlineManager } from '@tanstack/react-query';
import { act, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import WatchFinish from './WatchFinish';
import EndWorkoutSheet from '../shared/EndWorkoutSheet';
import { queryKeys } from '../../api/queryKeys';
import { getLiveSession } from '../../api/sessions';
import { END_WORKOUT_MUTATION_KEY, LOG_SET_MUTATION_KEY, queryClient } from '../../lib/queryClient';
import { noteWorkoutEnded } from '../../lib/reviewPrompt';

// Nate, 2026-12-29, after finishing a workout with the Watch on: "you come back to a phone that doesn't say anything
// about it unless you go looking for it in the history feels a bit off", then "just make it work the exact same as
// it does today whenever you are doing a routine on your phone... It shouldn't matter where that finish or done tap
// came from" and "Make it as simple as possible."
vi.mock('../../api/sets', () => ({ logLiveSet: vi.fn(() => new Promise(() => {})), logSetIntoSession: vi.fn(() => new Promise(() => {})), editSet: vi.fn(), deleteSet: vi.fn() }));
vi.mock('../../api/sessions', () => ({
  endWorkout: vi.fn(() => new Promise(() => {})),
  getLiveSession: vi.fn(() => new Promise(() => {})),
  getHistory: vi.fn(() => new Promise(() => {})),
}));
const ui = vi.hoisted(() => ({ endSheet: null, clearRestTimer: vi.fn(), setEndSheet: vi.fn((sheet) => { ui.endSheet = sheet; }) }));
const app = vi.hoisted(() => ({ activePersonId: 7, setRestTimer: vi.fn(), forgetDraft: vi.fn() }));
const screens = vi.hoisted(() => ({ closeExercise: vi.fn() }));
const native = vi.hoisted(() => ({ forgetWatchSets: vi.fn() }));
vi.mock('../../context/UIContext', () => ({ useUI: () => ui }));
vi.mock('../../context/AppStateContext', () => ({ useAppState: () => app }));
vi.mock('../log/useExerciseScreen', () => ({ useExerciseScreen: () => screens }));
vi.mock('../../lib/native', async (real) => ({ ...(await real()), ...native }));
vi.mock('../../lib/haptics', () => ({ tryHaptic: vi.fn() }));
vi.mock('../../lib/reviewPrompt', () => ({ noteWorkoutEnded: vi.fn(() => false) }));
vi.mock('../../context/AuthContext', () => ({ useAuth: () => ({ people: [{ id: 7, name: 'Sam' }, { id: 8, name: 'Max' }], account: { id: 1 } }) }));
vi.mock('../../hooks/useAccountAccess', () => ({ useAccountAccess: () => ({ isMember: false, canWritePerson: () => true }) }));

const PERSON = 7;
const START = Date.parse('2026-12-24T12:00:00Z');
const END = START + 30 * 60_000;
const FINISH = { key: 'finish-1', personId: PERSON, endedAt: END, run: null };

// A set from the Watch, as the page queues it (lib/watchSets.js): never landing, as with no signal.
function queuedSet(tempId, at, over = {}) {
  new MutationObserver(queryClient, { ...queryClient.getMutationDefaults(LOG_SET_MUTATION_KEY), mutationKey: LOG_SET_MUTATION_KEY })
    .mutate({ mode: 'live', personId: PERSON, exerciseId: 1, weight: 95, reps: 8, unit: 'lb', tempId, idempotencyKey: tempId, clientLoggedAt: new Date(at).toISOString(), ...over })
    .catch(() => {});
}

const onDone = vi.fn();
const show = (finish = FINISH) => render(<QueryClientProvider client={queryClient}><WatchFinish finish={finish} onDone={onDone} /></QueryClientProvider>);
const wait = (ms) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
const ends = () => queryClient.getMutationCache().getAll().filter((m) => m.options.mutationKey?.[0] === END_WORKOUT_MUTATION_KEY[0]).map((m) => m.state.variables);
const tiles = () => ui.endSheet?.done.tiles.map((t) => `${t.value} ${t.label}`);

beforeEach(() => {
  vi.useFakeTimers({ now: END + 3 * 3_600_000 }); // Huddle is opened three hours after the workout ended
  vi.clearAllMocks();
  localStorage.clear();
  queryClient.clear();
  ui.endSheet = null;
  app.activePersonId = 7;
  onlineManager.setOnline(false);
});
afterEach(() => {
  queryClient.clear();
  onlineManager.setOnline(true);
  vi.useRealTimers();
});

describe('a workout finished on the Apple Watch', () => {
  it('ends here with the Watch’s time and shows the card an End on the iPhone shows', async () => {
    queryClient.setQueryData(queryKeys.liveSession(PERSON), { id: null, startedAt: new Date(START).toISOString() });
    queuedSet('optimistic-a', START + 60_000);
    queuedSet('optimistic-b', START + 300_000);
    show();
    expect(ends()).toEqual([]); // the card is read first
    await wait(500);

    expect(ends()).toEqual([expect.objectContaining({ personId: PERSON, endedAt: new Date(END).toISOString() })]);
    expect(queryClient.getQueryData(queryKeys.liveSession(PERSON))).toBeNull();
    // Native may forget the finish only now that the End is queued here.
    expect(native.forgetWatchSets).toHaveBeenCalledWith(['finish-1']);
    expect(app.forgetDraft).toHaveBeenCalledWith(7);
    expect(onDone).toHaveBeenCalledWith('finish-1');
    // The workout's own length, not the three hours since.
    expect(tiles()).toEqual(['1 exercise', '2 sets', '30 minutes']);
    expect(ui.endSheet).toMatchObject({ personId: PERSON, ended: true, done: { at: END } });
    expect(noteWorkoutEnded).toHaveBeenCalledWith({ setCount: 2 });
    expect(screens.closeExercise).toHaveBeenCalledTimes(1);
  });

  it('is the end sheet’s own "Workout done", with nothing after it', async () => {
    queryClient.setQueryData(queryKeys.liveSession(PERSON), { id: null, startedAt: new Date(START).toISOString() });
    queuedSet('optimistic-a', START + 60_000);
    show();
    await wait(500);
    const onClose = vi.fn();
    render(
      <QueryClientProvider client={queryClient}>
        <EndWorkoutSheet personId={ui.endSheet.personId} sessionId={null} ended={ui.endSheet.done} canEndWorkout onCancel={() => {}} onEnded={() => {}} onClose={onClose} />
      </QueryClientProvider>,
    );
    expect(screen.getByRole('dialog', { name: 'Workout done' })).toBeInTheDocument();
    expect(screen.getByText('Sam')).toBeInTheDocument();
    expect(screen.getByText('Thu, Dec 24')).toBeInTheDocument(); // the day it was done
    expect(screen.getByText('30')).toBeInTheDocument();
    // One card and one button: no question, no second sheet, no words of its own.
    expect(screen.queryByText(/End this workout/)).toBeNull();
    expect(screen.queryByRole('button', { name: 'End workout' })).toBeNull();
    act(() => screen.getByRole('button', { name: 'Done' }).click());
    expect(onClose).toHaveBeenCalledWith({ reviewDue: false });
  });

  it('waits for what the locked iPhone saved by itself to be read, and counts it', async () => {
    // Locked for the whole workout: native saved every set, and this page has heard of none of them.
    onlineManager.setOnline(true);
    let answer;
    getLiveSession.mockReturnValueOnce(new Promise((resolve) => { answer = resolve; }));
    queryClient.setQueryData(queryKeys.history(PERSON), [{ id: 55, startedAt: new Date(START).toISOString(), entries: [{ exerciseId: 1, sets: [{ id: 1, weight: 95, reps: 8 }, { id: 2, weight: 95, reps: 8 }, { id: 3, weight: 95, reps: 6 }] }, { exerciseId: 2, sets: [{ id: 4, weight: 0, reps: 12 }] }] }]);
    show();
    await wait(1500);
    expect(ends()).toEqual([]); // still being read: ending now would show an empty card, or none

    await act(async () => answer({ id: 55, startedAt: new Date(START).toISOString() }));
    await wait(500);
    expect(ends()).toHaveLength(1);
    expect(tiles()).toEqual(['2 exercises', '4 sets', '30 minutes']);
  });

  it('never waits longer than four seconds: the workout ends even if nothing answers', async () => {
    onlineManager.setOnline(true); // a read that hangs, as on a bad connection
    queryClient.setQueryData(queryKeys.liveSession(PERSON), { id: null, startedAt: new Date(START).toISOString() });
    queuedSet('optimistic-a', START + 60_000);
    show();
    await wait(3900);
    expect(ends()).toEqual([]);
    await wait(200);
    expect(ends()).toHaveLength(1);
    expect(tiles()).toEqual(['1 exercise', '1 set', '30 minutes']);
  });

  it('counts a timed routine started on the Watch from its start, not from its first saved set', async () => {
    // This page first hears of the workout at the first set, the end of the first step.
    queryClient.setQueryData(queryKeys.liveSession(PERSON), { id: null, startedAt: new Date(START + 4 * 60_000).toISOString() });
    queuedSet('optimistic-a', START + 4 * 60_000);
    show({ ...FINISH, run: { key: 'r', startedAt: new Date(START).toISOString(), startedBy: new Date(START).toISOString() } });
    await wait(500);
    expect(tiles()).toEqual(['1 exercise', '1 set', '30 minutes']);
  });

  it('says nothing after a workout with nothing in it', async () => {
    queryClient.setQueryData(queryKeys.liveSession(PERSON), { id: null, startedAt: new Date(START).toISOString() });
    show();
    await wait(500);
    expect(ends()).toHaveLength(1);
    expect(ui.setEndSheet).not.toHaveBeenCalled();
  });

  it('leaves a card that is already showing what somebody else ended, and takes the place of a question about this workout', async () => {
    queryClient.setQueryData(queryKeys.liveSession(PERSON), { id: null, startedAt: new Date(START).toISOString() });
    queuedSet('optimistic-a', START + 60_000);
    ui.endSheet = { personId: 8, ended: true };
    const view = show();
    await wait(500);
    expect(ends()).toHaveLength(1);
    expect(ui.setEndSheet).not.toHaveBeenCalled();
    view.unmount();

    queryClient.setQueryData(queryKeys.liveSession(PERSON), { id: null, startedAt: new Date(START).toISOString() });
    ui.endSheet = { personId: PERSON, ended: false, routine: null }; // "End this workout?", open on the iPhone
    show({ ...FINISH, key: 'finish-2' });
    await wait(500);
    expect(ui.endSheet).toMatchObject({ personId: PERSON, ended: true });
  });

  it('leaves whoever is on the iPhone’s screen where they are when it was somebody else’s workout', async () => {
    app.activePersonId = 8;
    queryClient.setQueryData(queryKeys.liveSession(PERSON), { id: null, startedAt: new Date(START).toISOString() });
    queuedSet('optimistic-a', START + 60_000);
    show();
    await wait(500);
    expect(screens.closeExercise).not.toHaveBeenCalled();
    expect(ui.endSheet).toMatchObject({ personId: PERSON, ended: true }); // their card still shows, with their name
  });
});
