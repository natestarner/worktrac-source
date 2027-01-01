import { renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { queryKeys } from '../../api/queryKeys';
import { queryClient } from '../../lib/queryClient';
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

const push = (hoursAgo = 1, logged = true) => ({ routineId: 7, routineName: 'Push Day', startedAt: new Date(Date.now() - hoursAgo * 3600e3).toISOString(), logged });
const ask = (ids = [7]) => renderHook(() => useDoingIt()).result.current(ids, 'change it');

// Nate, 2026-12-31: a routine isn't changed while somebody is doing it.
describe('useDoingIt', () => {
  it('names who is doing it, and the routine', () => {
    activeRoutinesByPerson = { 2: push() };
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

  // Left behind on this device, it kept the routine from ever being edited again (2.7's review, 2027-01-01).
  it('lets go of one that nobody ended, that was ended elsewhere, or that has nothing in it', () => {
    activeRoutinesByPerson = { 2: push(9) };
    expect(ask()).toBeNull();
    activeRoutinesByPerson = { 2: push(1, false) };
    expect(ask()).toBeNull();
    activeRoutinesByPerson = { 2: push() };
    queryClient.setQueryData(queryKeys.liveSession('2'), null);
    expect(ask()).toBeNull();
    queryClient.clear();
    expect(ask()).not.toBeNull();
    activeRoutinesByPerson = {};
  });

  it('knows the one in the timed player', () => {
    playing = { routineId: '7', routineName: 'Core', people: [{ personId: 1 }] };
    expect(ask()).toBe('You’re doing Core now. You can change it once you’ve finished.');
    playing = null;
  });
});
