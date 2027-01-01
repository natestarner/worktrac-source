import { useState } from 'react';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { weekdayOf } from '../../utils/programPlan';
import ProgramsList from './ProgramsList';

vi.mock('../routines/JoinRow', () => ({ default: ({ group, routineName }) => <p>{`${group.starterName} is doing ${routineName} now`}</p> }));
const open = vi.fn();
vi.mock('./programRoutes', () => ({ useOpenProgram: () => open }));
vi.mock('../../context/AppStateContext', () => ({
  useAppState: () => {
    const [programSort, setProgramSort] = useState('doing');
    return { programSort, setProgramSort };
  },
}));

const program = (id, name, more) => ({
  id, name, timesAround: 1, people: [7], mine: null, workouts: [{ id: id * 10, week: 1, routineId: 1, name: 'Legs' }], ...more,
});
const started = { trainingDays: null, entries: [], startedAt: '2026-12-20T10:00:00Z', endedAt: null };
const legs = {
  id: 1,
  name: 'Legs',
  exercises: [{ exerciseId: 8, exerciseName: 'March', section: 'warmup' }, { exerciseId: 9, exerciseName: 'Squat', section: 'main' }],
};
const doing = program(3, 'Strong at Home', { mine: started });
const others = [program(5, 'Newest'), program(4, 'Dumbbells', { sourceName: 'Huddle' })];
const onStart = vi.fn();
const onOpenPlayer = vi.fn();

function list(props) {
  const active = props?.active === undefined ? doing : props.active;
  return render(
    <ProgramsList
      programs={[...others, active].filter(Boolean)}
      everyRoutine={[legs]}
      exerciseById={new Map()}
      playing={() => false}
      joinableGroups={new Map()}
      personId={7}
      onStart={onStart}
      onOpenPlayer={onOpenPlayer}
      newButton={<button>New program</button>}
      {...props}
      active={active}
    />,
  );
}
const names = () => screen.getAllByRole('heading', { level: 3 }).map((h) => h.textContent);
const button = (name) => screen.getByRole('button', { name });

beforeEach(() => vi.clearAllMocks());

// Nate, 2026-12-30: a program's card has a button named for where it goes; the one being done has its Start too.
it('starts the next workout of the one being done, and opens any of them', () => {
  list();
  expect(names()).toEqual(['Strong at Home', 'Newest', 'Dumbbells']);
  expect(screen.getAllByRole('button', { name: /^Start/ })).toHaveLength(1);
  expect(button('Start Legs')).not.toHaveClass('routine-card-start--quiet');
  fireEvent.click(button('Start Legs'));
  expect(onStart).toHaveBeenCalledWith(legs, { slot: expect.objectContaining({ programId: 3 }), people: [7] });
  fireEvent.click(button('See program: Dumbbells'));
  expect(open).toHaveBeenCalledWith(4);
});

it('Start is quiet, and says which day, on a day that is not a training day', () => {
  const tomorrow = new Date();
  tomorrow.setDate(tomorrow.getDate() + 1);
  const days = weekdayOf(tomorrow).bit;
  list({ active: { ...doing, mine: { ...started, trainingDays: days } } });
  expect(button('Start Legs')).toHaveClass('routine-card-start--quiet');
  expect(screen.getByText('Next: Legs · Tomorrow')).toBeInTheDocument();
});

it('has no Start for somebody who may only look, and Open while it is in the player', () => {
  const view = list({ onStart: null });
  expect(screen.queryByRole('button', { name: /^Start/ })).toBeNull();
  expect(button('See program: Strong at Home')).toBeInTheDocument();
  view.unmount();
  list({ playing: (r) => r.id === 1 });
  expect(screen.queryByRole('button', { name: /^Start/ })).toBeNull();
  fireEvent.click(button('Open Legs in the player'));
  expect(onOpenPlayer).toHaveBeenCalled();
});

it('is searched and sorted like the routines', () => {
  list();
  fireEvent.click(button('Sort: In progress first'));
  fireEvent.click(within(screen.getByRole('group', { name: 'Sort programs' })).getByRole('button', { name: 'Name A–Z' }));
  expect(names()).toEqual(['Dumbbells', 'Newest', 'Strong at Home']);
  fireEvent.change(screen.getByRole('searchbox', { name: 'Search programs' }), { target: { value: 'huddle' } });
  expect(names()).toEqual(['Dumbbells']);
  expect(screen.getByText('1 of 3')).toBeInTheDocument();
  fireEvent.change(screen.getByRole('searchbox', { name: 'Search programs' }), { target: { value: 'zzz' } });
  expect(screen.getByText('No programs match.')).toBeInTheDocument();
});

// Nate, 2026-12-30: its cover here too, small and set apart from the exercises, and Huddle's logo beside its name.
it('pictures each by its exercises, after its cover photo when it has one', () => {
  const cover = { small: 'https://photos.test/a-600.jpg', large: 'https://photos.test/a.jpg', width: 1600, height: 900, framings: {} };
  const { container } = list({ active: { ...doing, cover, sourceName: 'Huddle' } });
  const cards = [...container.querySelectorAll('.program-card')];
  expect(cards.map((c) => c.querySelectorAll('[data-testid="cover-photo"]').length)).toEqual([1, 0, 0]);
  expect(screen.getAllByRole('img', { name: '2 exercises: Squat, March' })).toHaveLength(3);
  expect(cards.map((c) => c.querySelectorAll('.type-line-mark').length)).toEqual([1, 0, 1]);

  // A photo that can't be had (offline, never shown here) takes its line with it: a card like the others.
  fireEvent.error(cards[0].querySelector('.card-cover img'));
  cards[0].querySelectorAll('.card-cover img').forEach((img) => fireEvent.error(img));
  expect(cards[0].querySelector('.card-cover')).toBeNull();
  expect(within(cards[0]).getByRole('img', { name: '2 exercises: Squat, March' })).toBeInTheDocument();
});

it('offers to join somebody already doing the next workout, with Start quiet beside it', () => {
  list({ joinableGroups: new Map([['1', { groupKey: 'g', starterName: 'Max' }]]) });
  expect(screen.getAllByText('Max is doing Legs now')).toHaveLength(1);
  expect(button('Start Legs')).toHaveClass('routine-card-start--quiet');
});

// 2.7's end user test, PRG-F4: Start began it a second time.
it('goes back to the workout already under way', () => {
  const onResume = vi.fn();
  list({ isUnderWay: (routine, from) => routine.id === 1 && from.slot.programId === 3, onResume });
  expect(screen.getByText('Next: Legs · You’re doing this now')).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: /^Start/ })).toBeNull();
  fireEvent.click(button('Open Legs'));
  expect(onResume).toHaveBeenCalledWith(legs, { slot: expect.objectContaining({ programId: 3 }), people: [7] });
});
