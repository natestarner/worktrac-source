import { useState } from 'react';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { weekdayOf } from '../../utils/programPlan';
import ProgramsList from './ProgramsList';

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
const legs = { id: 1, name: 'Legs', exercises: [] };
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
      playing={() => false}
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
