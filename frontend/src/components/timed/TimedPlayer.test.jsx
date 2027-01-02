import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import PlayingBar from './PlayingBar';
import TimedPlayer from './TimedPlayer';
import { useTimedPlay } from '../../context/TimedPlayContext';
import { useAuth } from '../../context/AuthContext';
import { useAppState } from '../../context/AppStateContext';
import { useUI } from '../../context/UIContext';
import { useExercises } from '../../hooks/useExercises';
import { circuitRoutine } from '../../test/circuitRoutine';
import { buildPlaySteps } from './playSteps';
import { segmentsOf } from '../../utils/timedPlay';

// The player screen (phase 4): what it draws for each moment of a run, and which control does what.
// The run's own rules are timedPlay.test.js's; the provider's TimedPlayContext.test.jsx's.

vi.mock('../../context/TimedPlayContext', () => ({ useTimedPlay: vi.fn(), usePlayClock: () => Date.now() }));
vi.mock('../../context/AuthContext', () => ({ useAuth: vi.fn() }));
vi.mock('../../context/AppStateContext', () => ({ useAppState: vi.fn() }));
vi.mock('../../context/UIContext', () => ({ useUI: vi.fn() }));
vi.mock('../../hooks/useExercises', () => ({ useExercises: vi.fn() }));
vi.mock('./TimedReview', () => ({ default: () => <section aria-label="Routine review" /> }));
vi.mock('../../hooks/useWorkoutCard', () => ({ useWorkoutCard: () => ({ tiles: null, headline: null, stats: {} }) }));
vi.mock('../../hooks/useAccountAccess', () => ({ useAccountAccess: () => ({ canWritePerson: () => true }) }));

const STEPS = [
  { stepId: 1, exerciseId: 21, exerciseName: 'Row', stepMode: 'countdown', durationSeconds: 60, restAfterSeconds: 30, note: 'Easy pace', targets: { 7: { weight: 50, unit: 'lb', reps: 10 }, 8: { weight: 30, unit: 'lb', reps: 10 } } },
  { stepId: 2, exerciseId: 22, exerciseName: 'Plank', stepMode: 'until_done', durationSeconds: null, targets: {} },
];

let play;
const openConfirm = vi.fn();
const endRoutineFor = vi.fn();

function runAt(seg, elapsedMs, overrides = {}) {
  const now = Date.now();
  return {
    v: 1,
    key: 'g',
    routineName: 'Intervals',
    startedAt: now - 100_000,
    steps: STEPS,
    people: [{ personId: 7, runKey: 'k7', from: 0, to: null }],
    seg,
    segStartedAt: now - elapsedMs,
    pausedAt: null,
    extra: 0,
    results: {},
    status: 'playing',
    endedAt: null,
    ...overrides,
  };
}

function setRun(run) {
  play = {
    ready: true,
    run,
    isPlaying: run?.status === 'playing',
    inReview: run?.status === 'review',
    done: vi.fn(),
    skip: vi.fn(),
    back: vi.fn(),
    togglePause: vi.fn(),
    pause: vi.fn(),
    setLocked: vi.fn(),
    resume: vi.fn(),
    addTime: vi.fn(),
    end: vi.fn(),
    clear: vi.fn(),
    addPerson: vi.fn(),
    removePerson: vi.fn(),
    toggleCheck: vi.fn(),
    checkAll: vi.fn(),
    celebrated: vi.fn(),
  };
  useTimedPlay.mockReturnValue(play);
}

function mount() {
  return render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter initialEntries={['/app/log', '/app/play']} initialIndex={1}>
        <Routes>
          <Route path="/app/play" element={<TimedPlayer />} />
          <Route path="/app/log" element={<p>Log page</p>} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  useAuth.mockReturnValue({ people: [{ id: 7, name: 'Nate' }, { id: 8, name: 'Max' }] });
  useAppState.mockReturnValue({ endRoutineFor, startRoutine: vi.fn(), activeRoutinesByPerson: {} });
  useUI.mockReturnValue({ openConfirm });
  useExercises.mockReturnValue({ exercises: [] });
});

describe('TimedPlayer', () => {
  it('opens at its own top, where End is, whatever the page before was scrolled to', () => {
    const scrollTo = vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
    setRun(runAt(1, 18_000));
    mount();

    expect(scrollTo).toHaveBeenCalledWith(0, 0);
    scrollTo.mockRestore();
  });

  it('counts a Countdown down, with its target and note, and what is next', () => {
    setRun(runAt(1, 18_000));
    mount();

    expect(screen.getByRole('heading', { name: 'Row' })).toBeInTheDocument();
    expect(screen.getByRole('timer')).toHaveTextContent('0:42');
    expect(screen.getByText('of 1:00')).toBeInTheDocument();
    expect(screen.getByText('50 lb × 10')).toBeInTheDocument();
    expect(screen.getByText('Easy pace')).toBeInTheDocument();
    expect(screen.getByText('Plank')).toBeInTheDocument();
    // A timed step's next bar skips there (Nate, Dec 7: it says where the tap goes).
    fireEvent.click(screen.getByRole('button', { name: 'Skip to Plank' }));
    expect(play.skip).toHaveBeenCalled();
    expect(play.done).not.toHaveBeenCalled();
  });

  it('counts an Until done step up and waits for Done; +30s has nothing to move there', () => {
    setRun(runAt(3, 65_000));
    mount();

    expect(screen.getByRole('timer')).toHaveTextContent('1:05');
    expect(screen.getByText('Tap Done below when you finish')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Add time, 30 seconds' })).toBeDisabled();
    // The Done names what it finishes: here the last step, so the routine.
    fireEvent.click(screen.getByRole('button', { name: 'Done Finish routine' }));
    expect(play.done).toHaveBeenCalled();
    expect(play.skip).not.toHaveBeenCalled();
  });

  it("an Until done step's Done says where it goes next", () => {
    const steps = [STEPS[1], STEPS[0]];
    setRun(runAt(1, 5_000, { steps }));
    mount();

    // The next step's note rides on its name (the player hand-off).
    fireEvent.click(screen.getByRole('button', { name: 'Done, continue to Row · Easy pace' }));
    expect(play.done).toHaveBeenCalled();
  });

  // The player hand-off (Nate, Dec 10, replacing Dec 7's "no targets on the get-ready"): getting ready
  // and resting, each lane shows the NEXT step's target.
  it('shows the first step\'s targets while getting ready, and starts it from the next bar', () => {
    setRun(runAt(0, 2_000));
    mount();

    expect(screen.getByRole('heading', { name: 'Get ready' })).toBeInTheDocument();
    expect(screen.getByText('Up first: Row')).toBeInTheDocument();
    expect(screen.getByText('50 lb × 10')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Start now Row · Easy pace' }));
    expect(play.skip).toHaveBeenCalled();
  });

  it('lists everyone, with a dash for anyone with no target', () => {
    const people = [{ personId: 7, runKey: 'k7', from: 0, to: null }, { personId: 8, runKey: 'k8', from: 0, to: null }];
    const steps = [{ ...STEPS[0], targets: { 7: { weight: 50, unit: 'lb', reps: 10 } } }, STEPS[1]];
    setRun(runAt(1, 1_000, { people, steps }));
    mount();
    const lanes = screen.getByRole('list', { name: 'Targets' });
    expect(lanes).toHaveTextContent('Nate50lb×10');
    expect(lanes).toHaveTextContent('Max\u2013');
  });

  it('shows the step length in every lane when nobody has a target on a timed step', () => {
    const people = [{ personId: 7, runKey: 'k7', from: 0, to: null }, { personId: 8, runKey: 'k8', from: 0, to: null }];
    setRun(runAt(1, 1_000, { people, steps: [{ ...STEPS[0], targets: {} }, STEPS[1]] }));
    mount();
    expect(screen.getByRole('list', { name: 'Targets' })).toHaveTextContent('NNate1:00MMax1:00');
  });

  it('shows no Target lane on your own when the step has no target (Nate, Dec 11)', () => {
    setRun(runAt(1, 1_000, { steps: [{ ...STEPS[0], targets: {} }, STEPS[1]] }));
    mount();
    expect(screen.queryByRole('list', { name: 'Targets' })).not.toBeInTheDocument();
  });

  it('checks each person in on a family Until done step, and continues once everyone is done', () => {
    const people = [{ personId: 7, runKey: 'k7', from: 0, to: null }, { personId: 8, runKey: 'k8', from: 0, to: null }];
    setRun(runAt(3, 5_000, { people, checks: [7] }));
    const { unmount } = mount();
    expect(screen.getByText('1 of 2 done')).toBeInTheDocument();
    expect(screen.getByText('Tap your check when you finish')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Nate done' })).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(screen.getByRole('button', { name: 'Max done' }));
    expect(play.toggleCheck).toHaveBeenCalledWith(8);
    fireEvent.click(screen.getByRole('button', { name: 'All done' }));
    expect(play.checkAll).toHaveBeenCalled();
    // Not everyone yet: the next bar still moves on, quietly.
    expect(screen.getByRole('button', { name: 'Continue to Finish routine' })).toBeInTheDocument();
    unmount();

    setRun(runAt(3, 5_000, { people, checks: [7, 8] }));
    mount();
    expect(screen.getByText('Everyone\u2019s done')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Everyone\u2019s done, continue to Finish routine' }));
    expect(play.done).toHaveBeenCalled();
  });

  // test-2.6: the small player's checks gave the reps alone, for whichever exercise they had swapped to.
  it('the small player’s checks name what somebody is doing instead', () => {
    const people = [{ personId: 7, runKey: 'k7', from: 0, to: null }, { personId: 8, runKey: 'k8', from: 0, to: null }];
    const steps = [STEPS[0], { ...STEPS[1], doing: { 8: { exerciseId: 23, exerciseName: 'Side Plank' } } }];
    setRun(runAt(3, 5_000, { people, steps }));
    render(<QueryClientProvider client={new QueryClient()}><MemoryRouter><PlayingBar /></MemoryRouter></QueryClientProvider>);
    fireEvent.click(screen.getByRole('button', { name: '0 of 2 done. Show checks' }));
    const [nate, max] = within(screen.getByRole('list', { name: 'Checks' })).getAllByRole('listitem');
    expect(max).toHaveTextContent('Side Plank');
    expect(nate).not.toHaveTextContent('Plank');
  });

  const TWO = [{ personId: 7, runKey: 'k7', from: 0, to: null }, { personId: 8, runKey: 'k8', from: 0, to: null }];

  // Nate, 2026-12-26: the name is that person's sheet, the whole right end their check.
  it('checks a person in from their check, and opens their sheet from their name', () => {
    setRun(runAt(3, 5_000, { people: TWO }));
    mount();
    fireEvent.click(screen.getByRole('button', { name: 'Nate done' }));
    expect(play.toggleCheck).toHaveBeenCalledTimes(1);
    expect(play.toggleCheck).toHaveBeenCalledWith(7);
    expect(screen.getAllByRole('button', { name: /^(Nate|Max) done$/ })).toHaveLength(2);

    fireEvent.click(screen.getByText('Max'));
    expect(play.toggleCheck).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('dialog', { name: /^Max/ })).toBeInTheDocument();
  });

  it('keeps somebody who dropped out in place, to rejoin in one tap', () => {
    setRun(runAt(3, 5_000, { people: [{ ...TWO[0], to: 1 }, TWO[1]] }));
    mount();
    expect(screen.queryByRole('button', { name: 'Nate done' })).toBeNull();
    fireEvent.click(screen.getByText('Tap to rejoin'));
    expect(play.addPerson.mock.calls[0][0]).toMatchObject({ personId: 7 });
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('names the exercise of whoever does another one, on their own tile', () => {
    const chosen = { 8: { exerciseId: 23, exerciseName: 'Side Plank', trackingType: 'duration' } };
    setRun(runAt(3, 5_000, { people: TWO, steps: [STEPS[0], { ...STEPS[1], chosen }] }));
    mount();
    expect(screen.getByRole('heading', { name: 'Plank' })).toBeInTheDocument();
    expect(screen.getByText('Side Plank')).toBeInTheDocument();
  });

  it('a tile checks nobody off on a timed step', () => {
    const people = [{ personId: 7, runKey: 'k7', from: 0, to: null }, { personId: 8, runKey: 'k8', from: 0, to: null }];
    setRun(runAt(1, 5_000, { people }));
    mount();
    fireEvent.click(screen.getByText('Max'));
    expect(play.toggleCheck).not.toHaveBeenCalled();
  });

  it('names the set of a single exercise, waits on the rest between sets for Start, and shows it once with its sets', () => {
    const steps = [
      { ...STEPS[0], section: 'main', round: 1, restAfterSeconds: 0 },
      { ...STEPS[0], section: 'main', round: 2, restAfterSeconds: 0 },
    ];
    // Segments: get-ready, round 1's Row, the rest before round 2 (until ready), round 2's Row.
    setRun(runAt(2, 3_000, { steps, rounds: 2, roundRest: { seconds: null, untilReady: true } }));
    mount();
    expect(screen.getByRole('heading', { name: 'Rest before set 2' })).toBeInTheDocument();
    expect(screen.getByText('Set 2 of 2')).toBeInTheDocument();
    expect(screen.getByText('Tap Start when you\u2019re ready')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Ready? Start Row · Easy pace' }));
    expect(play.skip).toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: /Show the whole routine\.$/ }));
    const sheet = screen.getByRole('dialog', { name: 'Intervals' });
    // One exercise is a plain row, with its sets and the rest between them (Duet, Dec 11: the list left the rest out).
    const workout = within(sheet).getByRole('group', { name: 'Workout' });
    expect(workout.querySelector('.routine-list--repeats')).toBeNull();
    expect(within(workout).getAllByText('Row')).toHaveLength(1);
    expect(workout).toHaveTextContent('2 sets · rest until ready between');
  });

  // One of its two places (Nate, 2026-12-27); the other is App settings (AppSettingsTab.test.jsx).
  it('has the switch that says the next exercise on top of the routine list', () => {
    vi.stubGlobal('speechSynthesis', {});
    setRun(runAt(0, 3_000));
    mount();
    fireEvent.click(screen.getByRole('button', { name: /Show the whole routine\.$/ }));
    const sheet = screen.getByRole('dialog', { name: 'Intervals' });
    const spoken = within(sheet).getByRole('switch', { name: 'Voice cues' });
    expect(spoken).not.toBeChecked();
    expect(within(sheet).getByText('Hear what\u2019s next during timed routines.')).toBeInTheDocument();
    const list = sheet.querySelector('.routine-list');
    expect(spoken.compareDocumentPosition(list) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    vi.unstubAllGlobals();
  });

  // Nate, 2027-01-01: somebody who started a family routine alone can still bring the others in.
  describe('"Add someone" in the routine list', () => {
    const openList = () => fireEvent.click(screen.getByRole('button', { name: /Show the whole routine\.$/ }));
    const addButton = () => screen.queryByRole('button', { name: 'Add someone' });
    const starter = (extra = {}) => Object.assign(play, { role: 'starter' }, extra);

    it('brings somebody in from the step on screen, and the clock keeps running', () => {
      setRun(runAt(1, 18_000, { routineId: 5, people: [{ personId: 7, runKey: 'k7', groupKey: 'g', from: 0, to: null }] }));
      starter();
      mount();
      openList();
      expect(screen.getByText('Just Nate')).toBeInTheDocument();
      fireEvent.click(addButton());
      const sheet = screen.getByRole('dialog', { name: 'Add someone' });
      expect(screen.queryByRole('dialog', { name: 'Intervals' })).toBeNull();
      fireEvent.click(within(sheet).getByRole('button', { name: 'Bring Max in' }));
      expect(play.addPerson).toHaveBeenCalledWith(expect.objectContaining({ personId: 8, groupKey: 'g' }), null, expect.anything());
      expect(screen.queryByRole('dialog')).toBeNull();
      expect(play.pause).not.toHaveBeenCalled();
    });

    it('is not offered with two in it, nobody left, a routine of your own, or a phone that follows', () => {
      const two = [{ personId: 7, runKey: 'k7', from: 0, to: null }, { personId: 8, runKey: 'k8', from: 0, to: null }];
      const one = [two[0]];
      const cases = [
        [two, { role: 'starter' }, [7, 8, 9]],
        // Dropped out: their own tile is the way back.
        [[two[0], { ...two[1], to: 1 }], { role: 'starter' }, [7, 8, 9]],
        [one, { role: 'starter' }, [7]],
        [one, { role: null }, [7, 8]],
        [one, { role: 'follower' }, [7, 8]],
        [one, { role: 'starter', group: { heardAt: Date.now(), view: { members: [{ personId: 8, joinedAt: 'x', followState: 'following' }] } } }, [7, 8]],
      ];
      for (const [people, extra, household] of cases) {
        useAuth.mockReturnValue({ people: household.map((id) => ({ id, name: `P${id}` })) });
        setRun(runAt(1, 18_000, { people }));
        starter(extra);
        const { unmount } = mount();
        openList();
        expect(screen.getByRole('dialog', { name: 'Intervals' })).toBeInTheDocument();
        expect(addButton()).toBeNull();
        unmount();
      }
    });
  });

  it('names the round and the step of a circuit', () => {
    const steps = [1, 2].flatMap((round) => [0, 1].map((i) => ({ ...STEPS[i], baseIndex: i, section: 'main', round, restAfterSeconds: 0 })));
    setRun(runAt(3, 3_000, { steps, rounds: 2, roundRest: { seconds: null, untilReady: true } }));
    mount();
    expect(screen.getByRole('heading', { name: 'Rest before round 2' })).toBeInTheDocument();
    // It may wrap only AFTER the dot: every space but the one following it is unbreakable, so a
    // second line never starts "\u00b7 Step" (Duet, Dec 14).
    expect(screen.getByText('Round 2 of 2 \u00b7 Step 1 of 2').textContent).toBe(
      'Round\u00a02\u00a0of\u00a02\u00a0\u00b7 Step\u00a01\u00a0of\u00a02',
    );
    expect(screen.getByRole('button', { name: 'Ready? Start Round 2: Row · Easy pace' })).toBeInTheDocument();
  });

  it('lists a warm-up and a cool-down in plain boxes beside the circuit', () => {
    const steps = [
      { ...STEPS[1], exerciseName: 'March', section: 'warmup' },
      ...[1, 2].flatMap((round) => [
        { ...STEPS[0], baseIndex: 1, section: 'main', round, restAfterSeconds: 0 },
        { ...STEPS[1], baseIndex: 2, section: 'main', round, restAfterSeconds: 0 },
      ]),
      { ...STEPS[1], baseIndex: 3, exerciseName: 'Stretch', section: 'cooldown' },
    ];
    // Still getting ready for the warm-up, so no round is under way.
    setRun(runAt(0, 3_000, { steps, rounds: 2 }));
    mount();
    fireEvent.click(screen.getByRole('button', { name: /Show the whole routine\.$/ }));
    const sheet = screen.getByRole('dialog', { name: 'Intervals' });
    expect(within(sheet).getAllByRole('group').map((g) => g.getAttribute('aria-label'))).toEqual(['Warm-up', 'Superset', 'Cool-down']);
    expect(sheet.querySelectorAll('.routine-list')).toHaveLength(3);
    expect(sheet.querySelectorAll('.routine-list--repeats')).toHaveLength(1);
    expect(within(sheet).getByRole('group', { name: 'Superset' })).toHaveTextContent('Superset2 rounds');
  });

  it('counts each repeating exercise\u2019s rounds on its picture, and says a skipped step was skipped', () => {
    const [row, plank] = STEPS;
    const main = (step, baseIndex, round) => ({ ...step, baseIndex, section: 'main', round, restAfterSeconds: 0 });
    const steps = [
      { ...plank, exerciseName: 'March', section: 'warmup', baseIndex: 0 },
      main(row, 1, 1), main(plank, 2, 1),
      main(row, 1, 2), main(plank, 2, 2),
      { ...plank, exerciseName: 'Stretch', section: 'cooldown', baseIndex: 3 },
    ];
    const did = { 7: { seconds: 40, skipped: false } };
    const skipped = { 7: { seconds: null, skipped: true } };
    const rowsOf = (seg, results) => {
      setRun(runAt(seg, 3_000, { steps, rounds: 2, results }));
      const { unmount } = mount();
      fireEvent.click(screen.getByRole('button', { name: /Show the whole routine\.$/ }));
      const texts = [...screen.getByRole('dialog', { name: 'Intervals' }).querySelectorAll('.plan-item')].map((li) => [
        li.querySelector('.plan-name').textContent,
        li.querySelector('.plan-thumb').textContent,
        li.querySelector('.sr-only')?.textContent ?? null,
        li.querySelector('.plan-time').textContent,
      ]);
      unmount();
      return texts;
    };

    // Getting ready: nothing done.
    expect(rowsOf(0, {})).toEqual([
      ['March', '', null, 'Until done'],
      ['Row', '\u00d72', '0 of 2 rounds done', '1:00'],
      ['Plank', '\u00d72', '0 of 2 rounds done', 'Until done'],
      ['Stretch', '', null, 'Until done'],
    ]);
    // Round 2, on Plank, whose first round was skipped; the warm-up was skipped too.
    expect(rowsOf(5, { 0: skipped, 1: did, 2: skipped, 3: did })).toEqual([
      ['March', '', null, 'Skipped'],
      ['Row', '', 'Done', '1:00'],
      ['Plank', '\u00d72', '0 of 2 rounds done', '0:03'],
      ['Stretch', '', null, 'Until done'],
    ]);
  });

  it('lists a routine with no sections under Exercises, with no repeat box', () => {
    setRun(runAt(1, 3_000));
    mount();
    fireEvent.click(screen.getByRole('button', { name: /Show the whole routine\.$/ }));
    const sheet = screen.getByRole('dialog', { name: 'Intervals' });
    expect(within(sheet).getByRole('group', { name: 'Workout' })).toBeInTheDocument();
    expect(sheet.querySelector('.routine-list--repeats')).toBeNull();
    expect(sheet.querySelector('[aria-current="step"]')).toHaveTextContent('Row');
  });

  // Nate, 2026-12-30: one page at the end, however it ended. Its numbers are on the page behind it.
  it('ends every run on its finish, with the numbers behind it', () => {
    const results = { 0: { 7: { seconds: 60, skipped: false, endedAt: Date.now(), clockTimed: true } } };
    for (const finished of [true, undefined]) {
      setRun(runAt(4, 0, { status: 'review', endedAt: Date.now(), finished, results }));
      const { unmount } = mount();
      expect(screen.getByRole('region', { name: 'Routine finished' })).toBeInTheDocument();
      expect(screen.getByRole('heading', { name: 'Nice work, Nate' })).toBeInTheDocument();
      // The plank was never done, so nothing says "complete".
      expect(screen.getByText('1 of 2 exercises of Intervals')).toBeInTheDocument();
      unmount();
    }
    setRun(runAt(4, 0, { status: 'review', endedAt: Date.now(), finished: true, celebrated: true, results }));
    mount();
    expect(screen.getByRole('region', { name: 'Routine review' })).toBeInTheDocument();
  });

  it('says only the time left on an exercise on its own, which has no place to say', () => {
    const steps = buildPlaySteps(circuitRoutine(), [7], () => []);
    const run = steps.findIndex((s) => s.exerciseName === 'Run');
    const at = segmentsOf(steps).findIndex((s) => s.kind === 'step' && s.step === run);
    setRun(runAt(at, 0, { steps }));
    mount();
    expect(screen.getByRole('button', { name: /Show the whole routine\.$/ }).getAttribute('aria-label')).toMatch(/^(About|Under) \d+ min left\. Show/);
  });

  // Every step skipped: no check, no ticks, nothing that reads as a success (Duet loop 6).
  it('says nothing was logged, with no check, when every step was skipped', () => {
    const people = [{ personId: 7, runKey: 'k7', from: 0, to: null }, { personId: 8, runKey: 'k8', from: 0, to: null }];
    const skipped = { seconds: null, skipped: true, endedAt: Date.now() };
    const results = { 0: { 7: skipped, 8: skipped }, 1: { 7: skipped, 8: skipped } };
    setRun(runAt(4, 0, { status: 'review', endedAt: Date.now(), finished: true, people, results }));
    const { container, unmount } = mount();
    expect(screen.getByRole('heading', { name: 'Nothing logged this time' })).toBeInTheDocument();
    expect(container.querySelector('.finish-mark')).toBeNull();
    unmount();

    const done = { seconds: 60, skipped: false, endedAt: Date.now(), clockTimed: true };
    setRun(runAt(4, 0, { status: 'review', endedAt: Date.now(), finished: true, people, results: { 0: { 7: done, 8: done } } }));
    const again = mount();
    expect(again.container.querySelector('.finish-mark')).not.toBeNull();
  });

  it('alone, keeps the one full row and the spaced target', () => {
    setRun(runAt(1, 1_000));
    mount();
    expect(screen.getByRole('region', { name: 'Routine player' })).not.toHaveClass('player--crowd');
    expect(screen.getByText('50 lb × 10')).toBeInTheDocument();
  });

  it('from two people, writes each target tight and gives each check its person\u2019s color', () => {
    useAuth.mockReturnValue({
      people: [{ id: 7, name: 'Nate', color: 'plum' }, { id: 8, name: 'Max', color: 'teal' }],
    });
    const people = [7, 8].map((personId) => ({ personId, runKey: `k${personId}`, from: 0, to: null }));
    const steps = [{ ...STEPS[0], stepMode: 'until_done', durationSeconds: null }, STEPS[1]];
    setRun(runAt(1, 1_000, { people, steps }));
    mount();
    expect(screen.getByText('50lb×10')).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Routine player' })).toHaveClass('player--crowd');
    expect(screen.getByRole('button', { name: 'Nate done' }).closest('li').style.getPropertyValue('--lane-color')).toBe('#84477c');
  });

  it("shows each person's own target under their name in a family run", () => {
    setRun(runAt(1, 1_000, { people: [{ personId: 7, runKey: 'k7', from: 0, to: null }, { personId: 8, runKey: 'k8', from: 0, to: null }] }));
    mount();

    expect(screen.getByText('Nate')).toBeInTheDocument();
    expect(screen.getByText('50lb×10')).toBeInTheDocument();
    expect(screen.getByText('Max')).toBeInTheDocument();
    expect(screen.getByText('30lb×10')).toBeInTheDocument();
  });

  it('pauses, skips, goes back and adds time through the run', () => {
    setRun(runAt(1, 1_000));
    mount();

    fireEvent.click(screen.getByRole('button', { name: 'Pause' }));
    fireEvent.click(screen.getByRole('button', { name: 'Skip step' }));
    fireEvent.click(screen.getByRole('button', { name: 'Back' }));
    fireEvent.click(screen.getByRole('button', { name: 'Add time, 30 seconds' }));
    expect(play.togglePause).toHaveBeenCalled();
    expect(play.skip).toHaveBeenCalled();
    expect(play.back).toHaveBeenCalled();
    expect(play.addTime).toHaveBeenCalled();
  });

  // Nate, 2026-12-26: a routine ended before any of it was done opened a review with every line Skipped
  // and "No sets to save". It just ends, and takes the empty workout it opened with it.
  it('ends with no finish when nothing has been done yet', () => {
    setRun(runAt(1, 1_000));
    mount();

    fireEvent.click(screen.getByRole('button', { name: 'End' }));
    const [message, onConfirm, options] = openConfirm.mock.calls[0];
    expect(message).toBe("You haven't done any of it yet, so there's nothing to save.");
    expect(options).toMatchObject({ title: 'End Intervals?', confirmLabel: 'End' });
    onConfirm();
    expect(play.end).not.toHaveBeenCalled();
    expect(endRoutineFor).toHaveBeenCalledWith(7, 'k7');
    expect(play.clear).toHaveBeenCalledWith({ ended: true });
  });

  it('finishes a run with one set in it, even one logged from the Log page', () => {
    setRun(runAt(3, 1_000, { results: { 0: { 7: { seconds: 2, skipped: true, set: { id: 5 } } } } }));
    mount();
    fireEvent.click(screen.getByRole('button', { name: 'End' }));
    expect(openConfirm.mock.calls[0][0]).toBe('You’ll see what you did. Tap Done to keep it, or Discard.');
  });

  it('says what is left the way people do', () => {
    setRun(runAt(1, 18_000));
    mount();
    // 42 seconds of the row and its rest; the plank waits for Done, so it has no time to add.
    expect(document.querySelector('.player-progress-left')).toHaveTextContent(/^About 1 min left$/);
  });

  it('counts the steps left when none of them has a time, getting ready and resting too', () => {
    const untimed = { ...STEPS[1], restAfterSeconds: 45 };
    const steps = [untimed, { ...untimed, stepId: 3 }, { ...untimed, stepId: 4 }];
    const leftAt = (seg) => {
      setRun(runAt(seg, 1_000, { steps }));
      const { unmount } = mount();
      const text = document.querySelector('.player-progress-left').textContent;
      unmount();
      return text;
    };
    // Get ready, the first step, its rest, and the rest before the last.
    expect([0, 1, 2, 4].map(leftAt)).toEqual(['3 steps left', '3 steps left', '2 steps left', 'Last step']);
  });

  // 40 seconds of plank in a list done at your own pace read "Under 1 min left" with most of it to go.
  it('counts the steps left when under a minute is timed and others have no time', () => {
    const untimed = { ...STEPS[1], restAfterSeconds: 0 };
    const plank = { ...STEPS[0], stepId: 9, durationSeconds: 40, restAfterSeconds: 0 };
    const leftAt = (steps, seg) => {
      setRun(runAt(seg, 1_000, { steps }));
      const { unmount } = mount();
      const text = document.querySelector('.player-progress-left').textContent;
      unmount();
      return text;
    };
    expect(leftAt([untimed, { ...untimed, stepId: 3 }, plank], 1)).toBe('3 steps left');
    expect(leftAt([plank], 1)).toBe('Under 1 min left');
  });

  it('asks once before ending', () => {
    setRun(runAt(1, 6_000));
    mount();

    fireEvent.click(screen.getByRole('button', { name: 'End' }));
    expect(play.end).not.toHaveBeenCalled();
    const [, onConfirm, options] = openConfirm.mock.calls[0];
    expect(options).toMatchObject({ title: 'End Intervals?', confirmLabel: 'End' });
    onConfirm();
    expect(play.end).toHaveBeenCalled();
  });

  // Duet, Dec 13: the clock ran on while End asked, so a step ended 2s in came in kept, not skipped.
  it('stops the clock while End asks, and Cancel starts it again', () => {
    setRun(runAt(1, 2_000));
    mount();

    fireEvent.click(screen.getByRole('button', { name: 'End' }));
    expect(play.pause).toHaveBeenCalledTimes(1);
    const [, , options] = openConfirm.mock.calls[0];
    options.onCancel();
    expect(play.resume).toHaveBeenCalledTimes(1);
  });

  // Nate, 2027-01-01: the clock ran on while you picked, and only a tap sets it going again.
  it('stops the clock while somebody on their own swaps, and leaves it stopped', () => {
    const steps = [{ ...STEPS[0], alternatives: [{ exerciseId: 23, exerciseName: 'Bike' }] }, STEPS[1]];
    setRun(runAt(1, 2_000, { steps }));
    mount();
    fireEvent.click(screen.getByRole('button', { name: 'Swap' }));
    expect(play.pause).toHaveBeenCalledTimes(1);
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Close' }));
    expect(play.resume).not.toHaveBeenCalled();
  });

  // 2.7's end user test, TMR-F12: it stopped theirs too.
  it('runs on while somebody swaps with another along on their own phone', () => {
    const steps = [{ ...STEPS[0], alternatives: [{ exerciseId: 23, exerciseName: 'Bike' }] }, STEPS[1]];
    const along = (followState) => {
      setRun(runAt(1, 2_000, { steps }));
      Object.assign(play, { role: 'starter', group: { heardAt: Date.now(), view: { members: [{ personId: 9, joinedAt: 'x', followState }] } } });
      const { unmount } = mount();
      fireEvent.click(screen.getByRole('button', { name: 'Swap' }));
      unmount();
      return play.pause.mock.calls.length;
    };
    expect(along('following')).toBe(0);
    expect(along('left')).toBe(1);
  });

  it('leaves a run that was already paused paused when End is cancelled', () => {
    setRun(runAt(1, 2_000, { pausedAt: Date.now() - 500 }));
    mount();

    fireEvent.click(screen.getByRole('button', { name: 'End' }));
    expect(play.pause).not.toHaveBeenCalled();
    expect(openConfirm.mock.calls[0][2].onCancel).toBeUndefined();
  });

  // On the run, not the page: Back and a reload opened the player unlocked.
  it('locks to one control that has to be held', () => {
    vi.useFakeTimers();
    setRun(runAt(1, 1_000));
    const opened = mount();

    fireEvent.click(screen.getByRole('button', { name: 'Lock controls' }));
    expect(play.setLocked).toHaveBeenCalledWith(true);
    opened.unmount();
    setRun(runAt(1, 1_000, { locked: true }));
    mount();
    expect(screen.queryByRole('button', { name: 'Skip step' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'End' })).toBeNull();

    const unlock = screen.getByRole('button', { name: 'Hold to unlock' });
    fireEvent.pointerDown(unlock);
    act(() => vi.advanceTimersByTime(300));
    fireEvent.pointerUp(unlock);
    act(() => vi.advanceTimersByTime(1000));
    expect(play.setLocked).not.toHaveBeenCalled();

    fireEvent.pointerDown(unlock);
    act(() => vi.advanceTimersByTime(900));
    expect(play.setLocked).toHaveBeenCalledWith(false);
    vi.useRealTimers();
  });

  it('minimizes back to where it was opened from, leaving the run playing', () => {
    setRun(runAt(1, 1_000));
    mount();

    fireEvent.click(screen.getByRole('button', { name: 'Minimize player' }));
    expect(screen.getByText('Log page')).toBeInTheDocument();
    expect(play.end).not.toHaveBeenCalled();
  });

  it('goes to the Log page when nothing is playing', () => {
    setRun(null);
    mount();
    expect(screen.getByText('Log page')).toBeInTheDocument();
  });

});

describe('following a family routine on your own phone (phase 6)', () => {
  function follow(run, group = {}) {
    setRun(run);
    play.following = true;
    play.role = 'follower';
    play.leave = vi.fn();
    play.continueOnOwn = vi.fn();
    play.group = { key: 'g', view: { serverNow: new Date().toISOString(), starterSeenAt: new Date().toISOString() }, heardAt: Date.now(), ...group };
  }
  const followerRun = (seg, elapsed, overrides) =>
    runAt(seg, elapsed, { people: [{ personId: 8, runKey: 'k8', from: 0, to: null }], group: { key: 'g', role: 'follower', personId: 8, starterName: 'Dad', followedAt: Date.now() }, ...overrides });

  it('has one control, Leave, and says who controls the routine', () => {
    follow(followerRun(1, 18_000));
    mount();
    expect(screen.getByText('Dad controls this routine')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'End' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Pause' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Skip step' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Lock controls' })).toBeNull();
    // The Next bar only says what is next: it is the starter's to move.
    expect(screen.queryByRole('button', { name: /Plank/ })).toBeNull();
    expect(screen.getByText('Up next')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Leave' }));
    expect(openConfirm).toHaveBeenCalledWith(expect.any(String), play.leave, expect.objectContaining({ title: 'Leave Intervals?' }));
  });

  it('says who paused it, and what it waits for', () => {
    follow(followerRun(1, 18_000, { pausedAt: Date.now() - 1000 }));
    const { unmount } = mount();
    expect(screen.getByText('Paused by Dad')).toBeInTheDocument();
    unmount();
    follow(followerRun(3, 5_000)); // the Plank, an Until done step
    mount();
    expect(screen.getByText('Waiting for Dad to tap Done')).toBeInTheDocument();
    // No Done here, so no "Tap Done below" either (Duet, Dec 16).
    expect(screen.queryByText('Tap Done below when you finish')).toBeNull();
    expect(screen.getByText('so far')).toBeInTheDocument();
  });

  it('says it can\'t reach the starter\'s phone after a few quiet seconds, and keeps time (Duet, Dec 16)', () => {
    follow(followerRun(1, 18_000), { heardAt: Date.now() - 15_000 });
    mount();
    expect(screen.getByText("Can’t reach Dad’s phone right now. Your timer is still going.")).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Continue on your own' })).toBeNull();
  });

  it('a phone that went its own way gets its controls back and never lists itself (Duet, Dec 16)', () => {
    const now = new Date().toISOString();
    follow(followerRun(1, 18_000, { group: { key: 'g', role: 'follower', personId: 8, starterName: 'Dad', own: true } }), {
      view: { serverNow: now, members: [{ personId: 8, followState: 'own', seg: 1, lastSeenAt: now, joinedAt: now }] },
    });
    play.following = false;
    mount();
    expect(screen.getByRole('button', { name: 'Pause' })).toBeInTheDocument();
    expect(screen.queryByText("On Max's phone", { exact: false })).toBeNull();
    expect(screen.queryByText(/On their own/)).toBeNull();
  });

  it('offers to continue on its own once the starter has been quiet for a minute', () => {
    follow(followerRun(1, 18_000), { heardAt: Date.now() - 61_000 });
    mount();
    fireEvent.click(screen.getByRole('button', { name: 'Continue on your own' }));
    expect(play.continueOnOwn).toHaveBeenCalled();
  });

  it('the starter\'s phone shows who joined on their own phone, and keeps its own controls', () => {
    const now = new Date().toISOString();
    setRun(runAt(1, 18_000, { people: [{ personId: 7, runKey: 'k7', from: 0, to: null }, { personId: 8, runKey: 'k8', from: 0, to: null, away: true }] }));
    play.role = 'starter';
    play.group = {
      key: 'g',
      heardAt: Date.now(),
      view: { serverNow: now, members: [{ personId: 8, followState: 'following', seg: 1, lastSeenAt: now, joinedAt: now }] },
    };
    mount();
    const row = screen.getByText("On Max's phone · Step 1 of 2");
    // After the names and before the Next bar, in the order it is read out too (Duet loop 6).
    expect(document.querySelector('.player-stage').compareDocumentPosition(row) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(document.querySelector('.player-dock').compareDocumentPosition(row) & Node.DOCUMENT_POSITION_PRECEDING).toBeTruthy();
    expect(screen.queryByText(/running this for/)).toBeNull();
    expect(screen.getByRole('button', { name: 'End' })).toBeInTheDocument();
  });
});

