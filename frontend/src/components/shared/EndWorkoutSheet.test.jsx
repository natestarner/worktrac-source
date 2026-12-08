import { MutationObserver, QueryClientProvider, onlineManager } from '@tanstack/react-query';
import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import EndWorkoutSheet from './EndWorkoutSheet';
import { LOG_SET_MUTATION_KEY, queryClient } from '../../lib/queryClient';
import { isCreateInEndedWorkout, isSessionEnded } from '../../lib/endedSessions';
import { queryKeys } from '../../api/queryKeys';
import { noteWorkoutEnded } from '../../lib/reviewPrompt';

vi.mock('../../api/sets', () => ({
  logLiveSet: vi.fn(() => new Promise(() => {})),
  logSetIntoSession: vi.fn(() => new Promise(() => {})),
  editSet: vi.fn(),
  deleteSet: vi.fn(),
}));
vi.mock('../../api/sessions', () => ({
  endWorkout: vi.fn(() => new Promise(() => {})),
  getLiveSession: vi.fn(() => new Promise(() => {})),
  getHistory: vi.fn(() => new Promise(() => {})),
}));
vi.mock('../../context/UIContext', () => ({ useUI: () => ({ clearRestTimer: vi.fn() }) }));
vi.mock('../../context/AppStateContext', () => ({ useAppState: () => ({ setRestTimer: vi.fn() }) }));
vi.mock('../../lib/haptics', () => ({ tryHaptic: vi.fn() }));
vi.mock('../../lib/reviewPrompt', () => ({ noteWorkoutEnded: vi.fn(() => false) }));
// A two-person household, so the End closes the sheet at once (nothing to ask): these tests are
// about what the End tap records. SessionBar.test.jsx covers the sheet's two states.
vi.mock('../../context/AuthContext', () => ({ useAuth: () => ({ people: [{ id: 7 }, { id: 8 }], account: { id: 1 } }) }));
vi.mock('../../hooks/useAccountAccess', () => ({ useAccountAccess: () => ({ isMember: false, canWritePerson: () => true }) }));

const PERSON = 7;

// Logged with the create never landing -- the state the End tap is made in.
function logPendingSet(tempId, overrides = {}) {
  new MutationObserver(queryClient, { ...queryClient.getMutationDefaults(LOG_SET_MUTATION_KEY), mutationKey: LOG_SET_MUTATION_KEY })
    .mutate({
      mode: 'live', personId: PERSON, exerciseId: 1, weight: 0, reps: 8, unit: 'lb',
      tempId, idempotencyKey: `k-${tempId}`, clientLoggedAt: '2026-09-23T10:00:00Z', ...overrides,
    })
    .catch(() => {});
}

function endWorkout(onEnded = () => {}, onClose = () => {}) {
  render(
    <QueryClientProvider client={queryClient}>
      <EndWorkoutSheet personId={PERSON} sessionId={null} onCancel={() => {}} onEnded={onEnded} onClose={onClose} />
    </QueryClientProvider>,
  );
  fireEvent.click(screen.getByRole('button', { name: 'End workout' }));
}

// Ending a workout whose first set is still saving: the live session is the `{ id: null }`
// placeholder, so the End records the pending creates instead of an id, and the session they
// create is marked ended when it lands. docs/incidents/2026-09-23-end-workout-mid-save-resurrected.md
describe('EndWorkoutSheet', () => {
  beforeEach(() => {
    localStorage.clear();
    queryClient.clear();
    onlineManager.setOnline(true);
  });
  afterEach(() => {
    queryClient.clear();
    localStorage.clear();
  });

  it('records this person\'s pending live-set creates when the session has no id yet', () => {
    queryClient.setQueryData(queryKeys.liveSession(PERSON), { id: null, startedAt: '2026-09-23T10:00:00Z' });
    logPendingSet('optimistic-a');
    logPendingSet('optimistic-b');
    logPendingSet('optimistic-other-person', { personId: 8 });
    logPendingSet('optimistic-past-session', { mode: 'session', sessionId: 42 });

    endWorkout();

    expect(isCreateInEndedWorkout(PERSON, 'optimistic-a')).toBe(true);
    expect(isCreateInEndedWorkout(PERSON, 'optimistic-b')).toBe(true);
    // Not this person's live workout: another person's set, and a past-session edit.
    expect(isCreateInEndedWorkout(PERSON, 'optimistic-other-person')).toBe(false);
    expect(isCreateInEndedWorkout(PERSON, 'optimistic-past-session')).toBe(false);
  });

  // The known-id path is unchanged: the id is the marker, and no creates are recorded.
  it('marks the session id, and records no creates, when the session has one', () => {
    queryClient.setQueryData(queryKeys.liveSession(PERSON), { id: 55, startedAt: '2026-09-23T10:00:00Z' });
    logPendingSet('optimistic-a', { sessionId: 55 });

    endWorkout();

    expect(isSessionEnded(PERSON, 55)).toBe(true);
    expect(isCreateInEndedWorkout(PERSON, 'optimistic-a')).toBe(false);
  });

  // The rating schedule (lib/reviewPrompt.js) counts finished workouts by their sets, so the End
  // tap hands it the same count the recap shows -- including sets still queued offline. Counted AT
  // the tap, so a reload with the sheet open cannot lose it; the answer travels to SessionBar, which
  // asks only once the sheet closes.
  it('tells the rating schedule how many sets the ended workout had, and hands its answer on', () => {
    noteWorkoutEnded.mockClear();
    noteWorkoutEnded.mockReturnValueOnce(true);
    queryClient.setQueryData(queryKeys.liveSession(PERSON), { id: null, startedAt: '2026-09-23T09:00:00Z' });
    logPendingSet('optimistic-a');
    logPendingSet('optimistic-b');
    const onEnded = vi.fn();
    const onClose = vi.fn();

    endWorkout(onEnded, onClose);

    expect(noteWorkoutEnded).toHaveBeenCalledTimes(1);
    expect(noteWorkoutEnded).toHaveBeenCalledWith({ setCount: 2 });
    expect(onEnded).toHaveBeenCalledWith({ hadSets: true, staysOpen: false });
    // Nothing to ask in a two-person household, so the End is also the close.
    expect(onClose).toHaveBeenCalledWith({ reviewDue: true });
  });

  // Nothing logged means nothing to summarise: SessionBar shows the plain toast instead of a card.
  it('reports no sets for a workout with nothing in it', () => {
    queryClient.setQueryData(queryKeys.liveSession(PERSON), { id: 55, startedAt: '2026-09-23T09:00:00Z' });
    const onEnded = vi.fn();
    const onClose = vi.fn();

    endWorkout(onEnded, onClose);

    expect(onEnded).toHaveBeenCalledWith({ hadSets: false, staysOpen: false });
    expect(onClose).toHaveBeenCalledWith({ reviewDue: false });
  });
});

// A family timed routine's review (Nate, Dec 7): one End for everyone on the device. Each person in
// `alsoEnds` gets exactly the End the person on screen gets.
describe("EndWorkoutSheet: ending everyone's workout", () => {
  beforeEach(() => {
    localStorage.clear();
    queryClient.clear();
    onlineManager.setOnline(true);
  });
  afterEach(() => {
    queryClient.clear();
    localStorage.clear();
  });

  it("ends the workout of everyone named with the person on screen's", () => {
    queryClient.setQueryData(queryKeys.liveSession(PERSON), { id: 55, startedAt: '2026-12-07T10:00:00Z' });
    queryClient.setQueryData(queryKeys.liveSession(8), { id: 56, startedAt: '2026-12-07T10:00:00Z' });
    const onEnded = vi.fn();
    render(
      <QueryClientProvider client={queryClient}>
        <EndWorkoutSheet
          personId={PERSON}
          sessionId={55}
          routine={{ name: 'Fam', status: '3 of 3 done', doneCount: 3, total: 3, hadSets: true }}
          alsoEnds={[8]}
          onCancel={() => {}}
          onEndRoutineOnly={() => {}}
          onEnded={onEnded}
          onClose={() => {}}
        />
      </QueryClientProvider>,
    );

    fireEvent.click(screen.getByRole('button', { name: 'End routine & everyone’s workout' }));

    expect(isSessionEnded(PERSON, 55)).toBe(true);
    expect(isSessionEnded(8, 56)).toBe(true);
    expect(queryClient.getQueryData(queryKeys.liveSession(8))).toBeNull();
    const ends = queryClient
      .getMutationCache()
      .getAll()
      .filter((m) => m.options.mutationKey?.[0] === 'endWorkout')
      .map((m) => m.state.variables.personId);
    expect(ends.sort()).toEqual([7, 8]);
    expect(onEnded).toHaveBeenCalledTimes(1);
  });
});
