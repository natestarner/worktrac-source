import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import WhoIsDoingThisSheet, { busyHint, startLabel } from './WhoIsDoingThisSheet';

const PEOPLE = [
  { id: 7, name: 'Nate' },
  { id: 8, name: 'Max' },
  { id: 9, name: 'Lily' },
];
const ROUTINE = { id: 4, name: 'Family Night', family: true, exercises: [] };

function renderSheet(props = {}) {
  const onStart = vi.fn();
  const onClose = vi.fn();
  render(
    <WhoIsDoingThisSheet
      routine={ROUTINE}
      people={PEOPLE}
      initial={[7]}
      busyWith={{}}
      activePersonId={7}
      onStart={onStart}
      onClose={onClose}
      {...props}
    />,
  );
  return { onStart, onClose };
}

describe('WhoIsDoingThisSheet', () => {
  it('lists everyone with last time ticked, and starts for them', () => {
    const { onStart } = renderSheet({ initial: [7, 9] });

    expect(screen.getByRole('dialog', { name: "Who's doing this?" })).toBeTruthy();
    expect(screen.getByRole('checkbox', { name: 'Nate' }).checked).toBe(true);
    expect(screen.getByRole('checkbox', { name: 'Max' }).checked).toBe(false);
    expect(screen.getByRole('checkbox', { name: 'Lily' }).checked).toBe(true);

    fireEvent.click(screen.getByRole('button', { name: 'Start for 2' }));
    expect(onStart).toHaveBeenCalledWith([7, 9]);
  });

  it('starts in household order, however the boxes were ticked', () => {
    const { onStart } = renderSheet({ initial: [] });

    fireEvent.click(screen.getByRole('checkbox', { name: 'Lily' }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'Max' }));
    fireEvent.click(screen.getByRole('button', { name: 'Start for 2' }));

    expect(onStart).toHaveBeenCalledWith([8, 9]);
  });

  it('cannot start with nobody ticked', () => {
    const { onStart } = renderSheet();

    fireEvent.click(screen.getByRole('checkbox', { name: 'Nate' }));
    const start = screen.getByRole('button', { name: 'Start' });
    fireEvent.click(start);

    expect(onStart).not.toHaveBeenCalled();
  });

  it('closing starts nothing', () => {
    const { onStart, onClose } = renderSheet();

    fireEvent.click(screen.getByRole('button', { name: 'Close' }));

    expect(onClose).toHaveBeenCalled();
    expect(onStart).not.toHaveBeenCalled();
  });

  it('says under a name when starting ends a routine they are in', () => {
    renderSheet({ busyWith: { 8: { routineId: 2, routineName: 'Legs' }, 9: { routineId: 4, routineName: 'Family Night' } } });

    expect(screen.getByRole('checkbox', { name: 'Max' }).getAttribute('aria-describedby')).toBeTruthy();
    expect(screen.getByText('In Legs now. Starting ends it.')).toBeTruthy();
    expect(screen.getByText('Partway through this one. Starting begins it again.')).toBeTruthy();
    expect(screen.getByRole('checkbox', { name: 'Nate' }).getAttribute('aria-describedby')).toBeNull();
  });
});

describe('startLabel', () => {
  it('names who it starts for', () => {
    expect(startLabel([], 7)).toBe('Start');
    expect(startLabel([PEOPLE[0]], 7)).toBe('Start');
    expect(startLabel([PEOPLE[1]], 7)).toBe('Start for Max');
    expect(startLabel(PEOPLE, 7)).toBe('Start for 3');
  });
});

describe('busyHint', () => {
  it('is nothing for someone not in a routine', () => {
    expect(busyHint(undefined, ROUTINE)).toBeNull();
  });

  it('names the routine being ended, or says a routine when the name is unknown', () => {
    expect(busyHint({ routineId: 2, routineName: 'Legs' }, ROUTINE)).toBe('In Legs now. Starting ends it.');
    expect(busyHint({ routineId: 2, routineName: null }, ROUTINE)).toBe('In a routine now. Starting ends it.');
    expect(busyHint({ routineId: '4', routineName: 'Family Night' }, ROUTINE)).toBe(
      'Partway through this one. Starting begins it again.',
    );
  });
});
