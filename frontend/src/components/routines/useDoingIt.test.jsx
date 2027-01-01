import { renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { useDoingIt } from './useDoingIt';

let activeRoutinesByPerson = {};
let playing = null;
let selfPersonId = null;
vi.mock('../../context/AppStateContext', () => ({ useAppState: () => ({ activeRoutinesByPerson }) }));
vi.mock('../../context/AuthContext', () => ({
  useAuth: () => ({ people: [{ id: 1, name: 'Nate', isPrimary: true }, { id: 2, name: 'Ana', isPrimary: false }] }),
}));
vi.mock('../../hooks/useAccountAccess', () => ({ useAccountAccess: () => ({ selfPersonId }) }));
vi.mock('../../context/TimedPlayContext', () => ({ useTimedPlay: () => ({ run: playing }) }));

const ask = (ids = [7]) => renderHook(() => useDoingIt()).result.current(ids, 'change it');

// Nate, 2026-12-31: a routine isn't changed while somebody is doing it.
describe('useDoingIt', () => {
  it('names who is doing it, and the routine', () => {
    activeRoutinesByPerson = { 2: { routineId: 7, routineName: 'Push Day' } };
    expect(ask()).toBe('Ana is doing Push Day now. You can change it once Ana has finished.');
    selfPersonId = 2;
    expect(ask()).toBe('You’re doing Push Day now. You can change it once you’ve finished.');
    selfPersonId = null;
  });

  it('says nothing about a routine nobody is doing', () => {
    expect(ask([8])).toBeNull();
    activeRoutinesByPerson = {};
    expect(ask()).toBeNull();
  });

  it('knows the one in the timed player', () => {
    playing = { routineId: '7', routineName: 'Core', people: [{ personId: 1 }] };
    expect(ask()).toBe('You’re doing Core now. You can change it once you’ve finished.');
    playing = null;
  });
});
