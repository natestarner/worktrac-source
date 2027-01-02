import { renderHook } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { useCanJoin } from './useJoinRun';

let play;
vi.mock('../../context/TimedPlayContext', () => ({ useTimedPlay: () => play }));
vi.mock('../../context/AppStateContext', () => ({ useAppState: () => ({ activeRoutinesByPerson: { 10: { routineId: 3 } } }) }));
vi.mock('../../context/AuthContext', () => ({ useAuth: () => ({ people: [7, 8, 9, 10, 11].map((id) => ({ id, name: `P${id}` })) }) }));
vi.mock('../../hooks/useAccountAccess', () => ({ useAccountAccess: () => ({ canWritePerson: (id) => id !== 11 }) }));

// Duet, 2027-01-02, D15: Lily had joined on her own phone and left, and Join beside her did nothing.
it('offers whoever is free, and nobody who joined on their own phone', () => {
  const members = (followState) => ({ key: 'g', view: { members: [{ personId: 8, followState }] } });
  const ids = () => renderHook(() => useCanJoin()).result.current.map((p) => p.id);
  play = { run: { people: [{ personId: 7 }] }, group: { key: null, view: null } };
  expect(ids()).toEqual([8, 9]);
  for (const state of ['following', 'own', 'left']) {
    play = { ...play, group: members(state) };
    expect(ids()).toEqual([9]);
  }
  play = { ...play, group: members(null) }; // asked along, and never there
  expect(ids()).toEqual([8, 9]);
});
