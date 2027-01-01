import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import ProgramFinish from './ProgramFinish';
import { barbellUp, wayIn, weeksLand } from './programFinishMotion';
import { readRoutinesViews } from '../../lib/routinesView';

// The page after the last workout of a program (Nate, 2027-01-01).

let mockPrograms;
let mockGallery;
let mockSomebodyElse;
const startOver = vi.fn((then) => then());
vi.mock('../../context/AppStateContext', () => ({ useAppState: () => ({ activePersonId: 7 }) }));
vi.mock('../../hooks/usePrograms', () => ({ usePrograms: () => ({ programs: mockPrograms }) }));
vi.mock('../../hooks/useGallery', () => ({ useGallery: () => mockGallery }));
vi.mock('../../hooks/useSomebodyElse', () => ({ useSomebodyElse: () => mockSomebodyElse }));
vi.mock('./useProgramActions', () => ({ useProgramActions: () => ({ startOver }) }));

const RESULT = {
  programId: 1, name: 'Strong Base', finished: true, workouts: 12, weeks: 4, seconds: 33_600, barbell: true, piles: [{ from: 1, to: 1, pictures: [] }],
  lifts: [{ exerciseId: 3, name: 'Dumbbell Row', from: 25, to: 40, unit: 'lb' }],
};
const finisher = (personId, personName, program = {}) => ({ personId, personName, date: 'Fri, Jan 1', program: { ...RESULT, ...program } });
const onClose = vi.fn();
const Where = () => <span data-testid="where">{useLocation().pathname}</span>;
const show = (finishers = [finisher(7, 'Sam')]) =>
  render(
    <MemoryRouter initialEntries={['/app/log']}>
      <Where />
      <ProgramFinish finishers={finishers} onClose={onClose} />
    </MemoryRouter>,
  );
const tap = (name) => fireEvent.click(screen.getByRole('button', { name }));

beforeEach(() => {
  vi.clearAllMocks();
  sessionStorage.clear();
  mockPrograms = [{ id: 1 }];
  mockGallery = { programs: [{}] };
  mockSomebodyElse = null;
});

it('says what it came to, and Done leaves', () => {
  show();
  const page = screen.getByRole('dialog', { name: 'Program finished' });
  expect(screen.getByRole('heading', { name: 'You finished Strong Base' })).toBeInTheDocument();
  expect(page).toHaveTextContent(/12workouts4weeks9h 20mtotal time/);
  expect(screen.getByRole('listitem')).toHaveTextContent(/Dumbbell Row25 .*40 lb/);
  tap('Done');
  expect(onClose).toHaveBeenCalledTimes(1);
});

it('shows no time and no lifts that History can’t vouch for', () => {
  show([finisher(7, 'Sam', { seconds: null, lifts: [] })]);
  expect(screen.queryByText('total time')).not.toBeInTheDocument();
  expect(screen.queryByText('Weight, first workout to last')).not.toBeInTheDocument();
});

it('offers to do it again, and another one from Explore', () => {
  show();
  tap(/^Do it again/);
  expect(startOver).toHaveBeenCalledTimes(1);
  expect(onClose).toHaveBeenCalledTimes(1);
  tap(/^Find another program/);
  expect(readRoutinesViews()).toEqual({ 7: 'explore' });
  expect(screen.getByTestId('where')).toHaveTextContent('/app/routines');
});

it('offers only what there is', () => {
  mockPrograms = [];
  mockGallery = { programs: [] };
  show();
  expect(screen.queryByText('What next?')).not.toBeInTheDocument();
});

it('names somebody else, and gives everyone who finished together a page', () => {
  mockSomebodyElse = 'Ana';
  const view = show([finisher(8, 'Ana')]);
  expect(screen.getByRole('heading', { name: 'Ana finished Strong Base' })).toBeInTheDocument();
  view.unmount();

  mockSomebodyElse = null;
  show([finisher(7, 'Sam'), finisher(8, 'Ana')]);
  expect(screen.getByRole('heading', { name: 'Sam finished Strong Base' })).toBeInTheDocument();
  tap('Next: Ana');
  expect(onClose).not.toHaveBeenCalled();
  expect(screen.getByRole('heading', { name: 'Ana finished Strong Base' })).toBeInTheDocument();
  tap('Done');
  expect(onClose).toHaveBeenCalledTimes(1);
});

// Nate liked both: the barbell only for a program that had one in it.
describe('the way in', () => {
  it('is either with a barbell, and always the weeks without', () => {
    expect([wayIn({ barbell: true }, () => 0.2), wayIn({ barbell: true }, () => 0.8), wayIn({ barbell: false }, () => 0.2)]).toEqual([barbellUp, weeksLand, weeksLand]);
  });
});
