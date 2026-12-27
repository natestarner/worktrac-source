import { QueryClient } from '@tanstack/react-query';
import { beforeEach, expect, it } from 'vitest';
import { queryKeys } from '../api/queryKeys';
import { markCreatesEnded } from './endedSessions';
import { isQueuedSetOf } from './queuedSetOf';

const client = new QueryClient();
const live = { mode: 'live', sessionId: null, exerciseId: 1, tempId: 't-live' };
const past = { mode: 'session', sessionId: 50, exerciseId: 1, tempId: 't-past' };
const inWorkout = (vars, where) => isQueuedSetOf(client, vars, { personId: 7, ...where });

beforeEach(() => {
  localStorage.clear();
  client.clear();
});

it('keeps a set logged today out of a past workout being edited, and a past one out of today', () => {
  expect(inWorkout(live, { sessionId: 50, liveSessionId: 90 })).toBe(false);
  expect(inWorkout(live, { sessionId: 50 })).toBe(false);
  expect(inWorkout(live, { liveSessionId: 90 })).toBe(true);
  expect(inWorkout(past, { sessionId: 50, liveSessionId: 90 })).toBe(true);
  expect(inWorkout(past, { sessionId: 51 })).toBe(false);
  expect(inWorkout(past, { liveSessionId: 90 })).toBe(false);
});

it('shows both kinds when the workout being edited is the one in progress', () => {
  expect(inWorkout(live, { sessionId: 90, liveSessionId: 90 })).toBe(true);
  expect(inWorkout({ ...past, sessionId: 90 }, { sessionId: 90, liveSessionId: 90 })).toBe(true);
  expect(inWorkout({ ...past, sessionId: 90 }, { liveSessionId: 90 })).toBe(true);
});

it('keeps a set still queued with the ended workout it was logged in', () => {
  markCreatesEnded(7, ['t-live']);
  client.setQueryData(queryKeys.sessionSets(90, 1), [{ id: 't-live', optimistic: true }]);
  expect(inWorkout(live, {})).toBe(false);
  expect(inWorkout(live, { sessionId: 90 })).toBe(true);
  expect(inWorkout(live, { sessionId: 50 })).toBe(false);
});
