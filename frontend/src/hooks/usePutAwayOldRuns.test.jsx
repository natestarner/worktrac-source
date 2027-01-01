import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderHook } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { queryKeys } from '../api/queryKeys';
import { usePutAwayOldRuns } from './usePutAwayOldRuns';

const app = vi.hoisted(() => ({ routinePlacesByPerson: {}, stampRoutineRunEnded: vi.fn(), endRoutineFor: vi.fn() }));
const play = vi.hoisted(() => ({ ready: true, run: null }));
vi.mock('../context/AppStateContext', () => ({ useAppState: () => app }));
vi.mock('../context/TimedPlayContext', () => ({ useTimedPlay: () => play }));

const ago = (hours) => new Date(Date.now() - hours * 3600e3).toISOString();
let client;
const mount = () => renderHook(() => usePutAwayOldRuns(), { wrapper: ({ children }) => <QueryClientProvider client={client}>{children}</QueryClientProvider> });
const place = (run, movedAt = null) => ({ 7: { run: { key: 'k', ...run }, movedAt } });

beforeEach(() => {
  vi.clearAllMocks();
  client = new QueryClient();
  play.run = null;
});

// 2.7's end user test, SAV-F7: "Push Day, 2 of 3" the next morning, and the row logged there wasn't Push Day's.
it('puts a routine away eight hours after the last thing done, as of then', () => {
  client.setQueryData(queryKeys.liveSession(7), { id: 1, lastActivityAt: ago(9) });
  app.routinePlacesByPerson = place({ startedAt: ago(10) });
  mount();
  expect(app.stampRoutineRunEnded).toHaveBeenCalledWith('7', 'k', expect.stringContaining(ago(9).slice(0, 15)));
  expect(app.endRoutineFor).not.toHaveBeenCalled();
  app.routinePlacesByPerson = place({ startedAt: ago(10), endedAt: ago(9) });
  mount();
  expect(app.endRoutineFor).toHaveBeenCalledWith('7', 'k');
});

it.each([
  ['started under eight hours ago', { startedAt: ago(5) }, null, null],
  ['something logged since', { startedAt: ago(10) }, null, { id: 1, lastActivityAt: ago(2) }],
  ['a step moved to since', { startedAt: ago(10) }, Date.now() - 3600e3, null],
])('leaves it: %s', (_, run, movedAt, live) => {
  client.setQueryData(queryKeys.liveSession(7), live);
  app.routinePlacesByPerson = place(run, movedAt);
  mount();
  expect(app.stampRoutineRunEnded).not.toHaveBeenCalled();
});

it('leaves one in the player, whose review waits', () => {
  play.run = { people: [{ personId: 7, runKey: 'k' }] };
  app.routinePlacesByPerson = place({ startedAt: ago(30), endedAt: ago(29) });
  mount();
  expect(app.endRoutineFor).not.toHaveBeenCalled();
});
