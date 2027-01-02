import { QueryClient, QueryClientProvider, onlineManager } from '@tanstack/react-query';
import { renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useJoinableGroups } from './useJoinableGroups';
import { listLiveRoutineGroups } from '../../api/routineGroups';
import { useTimedPlay } from '../../context/TimedPlayContext';

vi.mock('../../api/routineGroups', () => ({ listLiveRoutineGroups: vi.fn() }));
vi.mock('../../context/TimedPlayContext', () => ({ useTimedPlay: vi.fn() }));

const GROUPS = [
  { groupKey: 'a', routineId: 5, starterName: 'Nate', startedByYou: false },
  { groupKey: 'b', routineId: 6, starterName: 'You', startedByYou: true },
  { groupKey: 'c', routineId: 7, starterName: 'Jess', startedByYou: false },
];

function renderJoinable(props) {
  const client = new QueryClient();
  const wrapper = ({ children }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  return renderHook(() => useJoinableGroups(props), { wrapper });
}

describe('useJoinableGroups', () => {
  beforeEach(() => {
    onlineManager.setOnline(true);
    listLiveRoutineGroups.mockResolvedValue(GROUPS);
    useTimedPlay.mockReturnValue({ run: null, includes: () => false });
  });
  afterEach(() => {
    vi.clearAllMocks();
    onlineManager.setOnline(true);
  });

  it("lists groups someone else started, by routine id, never this login's own", async () => {
    const { result } = renderJoinable({ enabled: true, personId: 9 });
    await waitFor(() => expect(result.current.size).toBe(2));
    expect([...result.current.keys()]).toEqual(['5', '7']);
  });

  it("leaves out the routine already in this phone's player for the person on screen", async () => {
    useTimedPlay.mockReturnValue({ run: { routineId: 7 }, includes: (id) => id === 9 });
    const { result } = renderJoinable({ enabled: true, personId: 9 });
    await waitFor(() => expect(result.current.size).toBe(1));
    expect(result.current.has('7')).toBe(false);
  });

  // The server lists the newest first. An older run of the same routine can be a phone that was closed mid-routine,
  // which stays listed for up to an hour: Max was offered only that one while the routine they were in was running.
  it('offers the newest run of a routine two phones have open', async () => {
    listLiveRoutineGroups.mockResolvedValue([
      { groupKey: 'new', routineId: 5, starterName: 'Nate', startedByYou: false },
      { groupKey: 'closed', routineId: 5, starterName: 'Lily', startedByYou: false },
    ]);
    const { result } = renderJoinable({ enabled: true, personId: 9 });
    await waitFor(() => expect(result.current.size).toBe(1));
    expect(result.current.get('5').groupKey).toBe('new');
  });

  // Duet, 2027-01-02, D4: Lily left and saved, was offered Join again, and what she had just saved was saved twice.
  it('offers nothing of a routine they left, an older run of it included, and still offers it to anybody else', async () => {
    listLiveRoutineGroups.mockResolvedValue([
      { groupKey: 'new', routineId: 5, starterName: 'Nate', startedByYou: false, leftPersonIds: [9] },
      { groupKey: 'closed', routineId: 5, starterName: 'Lily', startedByYou: false, leftPersonIds: [] },
      { groupKey: 'c', routineId: 7, starterName: 'Jess', startedByYou: false },
    ]);
    const { result } = renderJoinable({ enabled: true, personId: 9 });
    await waitFor(() => expect([...result.current.keys()]).toEqual(['7']));
    const other = renderJoinable({ enabled: true, personId: 8 });
    await waitFor(() => expect(other.result.current.get('5')?.groupKey).toBe('new'));
  });

  it('asks nothing and offers nothing when not enabled', async () => {
    const { result } = renderJoinable({ enabled: false, personId: 9 });
    await new Promise((r) => setTimeout(r, 20));
    expect(listLiveRoutineGroups).not.toHaveBeenCalled();
    expect(result.current.size).toBe(0);
  });

  it('offers nothing while the list cannot answer', async () => {
    listLiveRoutineGroups.mockRejectedValue(Object.assign(new Error('down'), { status: 503 }));
    const { result } = renderJoinable({ enabled: true, personId: 9 });
    await waitFor(() => expect(listLiveRoutineGroups).toHaveBeenCalled());
    await new Promise((r) => setTimeout(r, 20));
    expect(result.current.size).toBe(0);
  });
});
