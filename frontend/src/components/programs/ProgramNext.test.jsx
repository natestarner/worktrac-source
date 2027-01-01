import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import ProgramNext from './ProgramNext';

const actions = { repeat: vi.fn(), startOver: vi.fn(), stop: vi.fn() };
vi.mock('./useProgramActions', () => ({ useProgramActions: () => actions }));
vi.mock('../routines/JoinRow', () => ({ default: ({ group }) => <p>{`${group.starterName} is doing this now`}</p> }));
vi.mock('../routines/RoutineCard', () => ({
  default: ({ routine, last, note, quietStart, onStart, children }) => (
    <>
      <button onClick={onStart} data-quiet={quietStart} title={note}>{`${routine.name}: ${last.text}`}</button>
      {children}
    </>
  ),
}));

const DAY = 86_400_000;
const today = 1 << ((new Date().getDay() + 6) % 7);
const done = (id, daysAgo, lap = 1) => ({ key: `${lap}:${id}`, kind: 'DONE', lap, workoutId: id, happenedAt: new Date(Date.now() - daysAgo * DAY).toISOString() });
const routines = [{ id: 1, name: 'Legs' }, { id: 2, name: 'Push' }];
const onStart = vi.fn();

function show(entries, trainingDays = null, held = routines, unsavedRoutineId = null, joinableGroups = undefined) {
  const program = {
    id: 3, name: 'Strong at Home', timesAround: 1, people: [7, 8],
    workouts: [{ id: 11, week: 1, routineId: 1, name: 'Legs' }, { id: 12, week: 1, routineId: 2, name: 'Push' }],
    mine: { trainingDays, entries },
  };
  return render(<ProgramNext program={program} routines={held} personId={7} onOpen={vi.fn()} onOpenRoutine={vi.fn()} onStart={onStart} unsavedRoutineId={unsavedRoutineId} joinableGroups={joinableGroups} />);
}

beforeEach(() => vi.clearAllMocks());

it('is the next workout, started as its place in the program', () => {
  show([done(11, 1)]);
  const card = screen.getByRole('button', { name: 'Push: Week\u00a01, workout\u00a02' });
  expect(card).toHaveAttribute('data-quiet', 'false');
  fireEvent.click(card);
  expect(onStart).toHaveBeenCalledWith(routines[1], { slot: { programId: 3, lap: 1, week: 1, weekNumber: 1, workoutId: 12 }, people: [7, 8] });
});

// Nate, 2026-12-30: under the program's name alone, Start read as starting the program over.
it('says it is the next one in the program, and only while there is one', () => {
  const { unmount } = show([]);
  expect(screen.getByText('Next in Strong at Home')).toBeInTheDocument();
  unmount();
  show([done(11, 2), done(12, 1)]);
  expect(screen.getByText('Strong at Home')).toBeInTheDocument();
  expect(screen.queryByText(/^Next in/)).toBeNull();
});

it('says the day it falls on, and goes quiet once today’s is done', () => {
  show([], today);
  expect(screen.getByText('Legs: Week 1, workout 1 · Today')).toHaveAttribute('data-quiet', 'false');
  show([done(11, 0)], today);
  expect(screen.getByText(/^Push: Week 1, workout 2 · /)).toHaveAttribute('data-quiet', 'true');
});

it('says its routine has edits that aren’t saved: no other card on Log can', () => {
  show([], null, routines, 1);
  expect(screen.getByRole('button', { name: /^Legs/ })).toHaveAttribute('title', 'Unsaved edits');
});

it('offers the week again after two weeks away', () => {
  show([done(11, 13)]);
  expect(screen.queryByRole('button', { name: /^Repeat/ })).toBeNull();
  show([done(11, 15)]);
  expect(screen.getByText('It’s been two weeks.')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Repeat week 1' }));
  expect(actions.repeat).toHaveBeenCalledWith(expect.objectContaining({ lap: 1, week: 1, number: 1 }));
});

it('offers the week they were in, not the one they haven’t begun', () => {
  const workouts = [1, 2, 3].map((week) => ({ id: week, week, routineId: 1, name: 'Legs' }));
  const at = (...entries) => render(
    <ProgramNext program={{ id: 3, name: 'Strong at Home', timesAround: 1, people: [7], workouts, mine: { trainingDays: null, entries } }} routines={routines} personId={7} onOpen={vi.fn()} onOpenRoutine={vi.fn()} onStart={onStart} />,
  );
  at(done(1, 22), done(2, 15));
  expect(screen.getByRole('button', { name: /^Repeat/ })).toHaveTextContent('Repeat week 2');
  fireEvent.click(screen.getByRole('button', { name: /^Repeat/ }));
  expect(actions.repeat).toHaveBeenCalledWith(expect.objectContaining({ week: 2, number: 2 }));
});

it('says it is finished until it is done again or closed', () => {
  show([done(11, 2), done(12, 1)]);
  expect(screen.getByText('Program finished')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Do it again' }));
  fireEvent.click(screen.getByRole('button', { name: 'Close' }));
  expect([actions.startOver, actions.stop].map((f) => f.mock.calls.length)).toEqual([1, 1]);
});

it('shows nothing while its routine isn’t on this device', () => {
  const { container } = show([], null, []);
  expect(container).toBeEmptyDOMElement();
});

// Duet, 2026-12-31: started from a program, nobody was offered Join, and Start on both phones saved it twice.
it('offers to join somebody already doing that workout, with Start quiet beside it', () => {
  const joinable = new Map([['1', { groupKey: 'g', starterName: 'Max' }]]);
  const { unmount } = show([], null, routines, null, joinable);
  expect(screen.getByText('Max is doing this now')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: /^Legs/ })).toHaveAttribute('data-quiet', 'true');
  unmount();
  show([done(11, 1)], null, routines, null, joinable);
  expect(screen.queryByText('Max is doing this now')).toBeNull();
});
