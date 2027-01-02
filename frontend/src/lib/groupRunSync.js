// How phones following one family routine hear each other (phase 6). The ONE place that decides the
// transport: today it polls; swapping in server-sent events or a WebSocket means rewriting the two
// functions below and nothing else (Nate, Dec 14: polling, "as long as you build it in a way that it
// can be easily swapped out").
//
//   publishRun(key, nextBody, onView)  -- the starter's phone: sends its run, hears who follows
//   watchRun(key, nextBody, onView)    -- a following phone: says where it is, hears the run
//
// Each returns a stop function, which also carries `stop.now()`: send at once rather than at the next
// interval (the starter's phone calls it on every tap, so a pause reaches the others without waiting
// out a heartbeat). `nextBody()` is asked at send time, so every exchange carries the run as it is
// then (null skips one). `onView(view, offsetMs)` gets the group and this device's clock offset from
// the server (server time minus device time), so times can travel in server time.
//
// How fast a tap reaches a following phone (Duet, Dec 17: up to 5s against a 1-2s target): the
// starter sends it at once, and a following phone asks every FOLLOW_INTERVAL_MS, so the worst case is
// one interval plus two round trips. Asking every second costs little because the answer leaves the
// run out when the phone already holds its newest version (`have`; the server answers with
// `state: null`), and watchRun puts back the copy it holds, so the caller always sees the whole view.
// The starter's heartbeat stays at SYNC_INTERVAL_MS: between taps it only says it is still there.
//
// Polling only while a run is open: TimedPlayContext starts these when a grouped run plays and stops
// them when it ends. Every request goes through api/client.js, so a failure counts toward lie-fi like
// any other, and the next poll simply tries again: nothing is queued, because each exchange replaces
// the one before. What a phone shows while none get through is its own clock (the run is wall-clock,
// utils/timedPlay.js), which is the whole degradation story.

import { onlineManager } from '@tanstack/react-query';
import { checkInRoutineGroup, getRoutineGroup, publishRoutineGroup } from '../api/routineGroups';
import { parseSnapshot, snapshotPerson } from '../utils/groupRun';

// The starter's heartbeat.
export const SYNC_INTERVAL_MS = 2000;
// How often a following phone asks.
export const FOLLOW_INTERVAL_MS = 1000;

// Server time minus device time, measured at the middle of the round trip.
export function clockOffset(view, sentAt, receivedAt) {
  const server = Date.parse(view?.serverNow ?? '');
  if (!Number.isFinite(server)) return 0;
  return Math.round(server - (sentAt + receivedAt) / 2);
}

function poll(exchange, nextBody, onView, { intervalMs = SYNC_INTERVAL_MS, onError } = {}) {
  let stopped = false;
  let timer = null;
  let inFlight = false;
  let again = false;
  const round = async () => {
    if (stopped) return;
    clearTimeout(timer);
    timer = null;
    again = false;
    // Offline (no network, or the person's own Offline mode) nothing is sent: a phone in Offline mode
    // stops following exactly as one that lost its signal does, and keeps its own clock (Duet, Dec 17:
    // with Offline mode on, Max still heard Nate's Resume in 0.6s). The connection's state, not a read's,
    // because Offline mode leaves the network working; on resilience.md's register.
    const body = onlineManager.isOnline() ? nextBody() : null;
    if (body != null) {
      inFlight = true;
      const sentAt = Date.now();
      try {
        const view = await exchange(body);
        const receivedAt = Date.now();
        if (!stopped) onView(view, clockOffset(view, sentAt, receivedAt));
      } catch (error) {
        if (!stopped) onError?.(error);
      } finally {
        inFlight = false;
      }
    }
    if (stopped) return;
    // Asked to send while this one was out: the run has moved on since its body was taken.
    if (again) round();
    else timer = setTimeout(round, intervalMs);
  };
  round();
  const stop = () => {
    stopped = true;
    clearTimeout(timer);
  };
  // One exchange in flight at a time: a send asked for meanwhile goes the moment it lands (so a burst
  // of taps is at most one more request, never a pile of them).
  stop.now = () => {
    if (stopped) return;
    if (inFlight) again = true;
    else round();
  };
  return stop;
}

export function publishRun(groupKey, nextBody, onView, options) {
  return poll((body) => publishRoutineGroup(groupKey, body), nextBody, onView, options);
}

// The run's last word, `body` (at its review), sent until the group has it. For a starter that discards
// or saves before its review was published: publishRun stops with the run, so the group stayed live on
// the server and everyone else was offered "Nate is doing this now · Join" for up to an hour, for a
// routine that was over. In memory only, like every exchange here: closing the app still leaves the
// group to the server's own limit. A definitive answer (the group is gone, or not ours) ends it too.
export function closeRun(groupKey, body, options) {
  const stop = publishRun(
    groupKey,
    () => body,
    (view) => {
      if (view?.status === 'review') stop();
    },
    {
      ...options,
      onError: (error) => {
        if (error?.status >= 400 && error.status < 500) stop();
      },
    },
  );
  return stop;
}

// These people started one of their own here instead of joining ("Start mine"). Whoever the starter had ticked is being
// counted on the starter's phone too, so it is told they have left it, as their own phone would say (Duet, 2027-01-02,
// D5). Somebody it doesn't count is left unsaid: they would show there as having left. Once, and best effort: with no
// answer it is as it was before.
export async function startedTheirOwn(groupKey, personIds) {
  try {
    const snapshot = parseSnapshot((await getRoutineGroup(groupKey))?.state);
    const counted = personIds.filter((id) => snapshotPerson(snapshot, id)?.away === false);
    await Promise.all(counted.map((personId) => checkInRoutineGroup(groupKey, { personId, state: 'left' })));
  } catch {
    // Said above.
  }
}

export function watchRun(groupKey, nextBody, onView, options) {
  // The newest run this phone has been sent, so it can say so and be spared it next time.
  let held = null;
  const exchange = async (body) => {
    const view = await checkInRoutineGroup(groupKey, held ? { ...body, have: held.version } : body);
    if (view?.state != null) {
      held = { version: view.version, state: view.state };
      return view;
    }
    // Left out because this phone has it (an older server never leaves it out).
    if (view && held && view.version === held.version) return { ...view, state: held.state };
    return view;
  };
  return poll(exchange, nextBody, onView, { intervalMs: FOLLOW_INTERVAL_MS, ...options });
}
