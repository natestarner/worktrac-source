// How phones following one family routine hear each other (phase 6). The ONE place that decides the
// transport: today it polls; swapping in server-sent events or a WebSocket means rewriting the two
// functions below and nothing else (Nate, Dec 14: polling, "as long as you build it in a way that it
// can be easily swapped out").
//
//   publishRun(key, nextBody, onView)  -- the starter's phone: sends its run, hears who follows
//   watchRun(key, nextBody, onView)    -- a following phone: says where it is, hears the run
//
// Each returns a stop function. `nextBody()` is asked at send time, so every exchange carries the run
// as it is then (null skips one). `onView(view, offsetMs)` gets the group and this device's clock
// offset from the server (server time minus device time), so times can travel in server time.
//
// Polling only while a run is open: TimedPlayContext starts these when a grouped run plays and stops
// them when it ends. Every request goes through api/client.js, so a failure counts toward lie-fi like
// any other, and the next poll simply tries again: nothing is queued, because each exchange replaces
// the one before. What a phone shows while none get through is its own clock (the run is wall-clock,
// utils/timedPlay.js), which is the whole degradation story.

import { checkInRoutineGroup, publishRoutineGroup } from '../api/routineGroups';

export const SYNC_INTERVAL_MS = 2000;

// Server time minus device time, measured at the middle of the round trip.
export function clockOffset(view, sentAt, receivedAt) {
  const server = Date.parse(view?.serverNow ?? '');
  if (!Number.isFinite(server)) return 0;
  return Math.round(server - (sentAt + receivedAt) / 2);
}

function poll(exchange, nextBody, onView, { intervalMs = SYNC_INTERVAL_MS, onError } = {}) {
  let stopped = false;
  let timer = null;
  const round = async () => {
    if (stopped) return;
    const body = nextBody();
    if (body != null) {
      const sentAt = Date.now();
      try {
        const view = await exchange(body);
        const receivedAt = Date.now();
        if (!stopped) onView(view, clockOffset(view, sentAt, receivedAt));
      } catch (error) {
        if (!stopped) onError?.(error);
      }
    }
    if (!stopped) timer = setTimeout(round, intervalMs);
  };
  round();
  return () => {
    stopped = true;
    clearTimeout(timer);
  };
}

export function publishRun(groupKey, nextBody, onView, options) {
  return poll((body) => publishRoutineGroup(groupKey, body), nextBody, onView, options);
}

export function watchRun(groupKey, nextBody, onView, options) {
  return poll((body) => checkInRoutineGroup(groupKey, body), nextBody, onView, options);
}
