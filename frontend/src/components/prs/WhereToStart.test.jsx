import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import WhereToStart from './WhereToStart';
import { useExercises } from '../../hooks/useExercises';
import { FIRST_PR_NAMES } from '../log/starterExercises';

vi.mock('../../hooks/useExercises', () => ({ useExercises: vi.fn() }));
vi.mock('../../context/AppStateContext', () => ({ useAppState: () => ({ setLastLogPath: vi.fn() }) }));

function Where() {
  const { pathname, state } = useLocation();
  return <output>{`${pathname} ${JSON.stringify(state)}`}</output>;
}
const open = (name = null, trained = false) => render(<MemoryRouter initialEntries={['/app/prs']}><WhereToStart name={name} trained={trained} /><Where /></MemoryRouter>);
const where = () => screen.getByRole('status').textContent;

// Nate, 2026-12-30: "C. Pick your first one".
describe('WhereToStart', () => {
  beforeEach(() => {
    useExercises.mockReturnValue({ exercises: [...FIRST_PR_NAMES].reverse().map((name, i) => ({ id: i + 1, name })) });
  });

  it('asks one question with six exercises, and a tap opens that one to log', () => {
    open();
    expect(screen.getByRole('heading', { name: 'Where will you start?' })).toBeInTheDocument();
    expect(screen.getAllByRole('listitem').map((li) => li.textContent)).toEqual(FIRST_PR_NAMES);
    fireEvent.click(screen.getByRole('button', { name: 'Push-up' }));
    expect(where()).toMatch(/^\/app\/log\/exercise\/6 /);
  });

  it('leads to the search with every exercise in it', () => {
    open();
    fireEvent.click(screen.getByRole('button', { name: 'Or search all exercises' }));
    expect(where()).toBe('/app/log/search {"searchTerm":"","scrollY":0}');
  });

  it('names the person when there are several', () => {
    open('Theo');
    expect(screen.getByRole('heading', { name: 'Where will Theo start?' })).toBeInTheDocument();
  });

  it('never calls it a start for somebody who has worked out', () => {
    open(null, true);
    expect(screen.getByRole('heading', { name: 'Set your first PR' })).toBeInTheDocument();
    expect(screen.queryByText(/first set|start/)).toBeNull();
  });

  it('has one button to Log while this device holds no exercises', () => {
    useExercises.mockReturnValue({ exercises: [] });
    open();
    expect(screen.queryByRole('list')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Log a set' }));
    expect(where()).toMatch(/^\/app\/log /);
  });
});
