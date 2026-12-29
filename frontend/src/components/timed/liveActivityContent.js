// What the iPhone's Lock Screen and Dynamic Island say about a moment of the workout (the Live
// Activity): one plain object, built from the run or the rest timers, that ios/App/HuddleWidgets draws.
// Pure, so every state is a unit test; hooks/useLiveActivity.js hands it to the device.
//
// The routine card says what the mini player says and the rest card what the workout bar says, through
// the same words (playText.js), so the Lock Screen never names a step differently from the app.
//
// ⚠️ Nothing here ticks. iOS freezes this page while the phone is locked, so the card is given WHEN
// things start and end and iOS counts for itself. The same moment must always build the same object:
// it is re-sent whenever it differs, and a value that moved with the clock would be sent every second.
//
// `staleAt` is when the card stops being true by itself. iOS then redraws it once, with no page
// running: the step is over (it shows `after`), or a rest has reached its target.

import { REST_CEILING_SECONDS } from '../../utils/restTarget';
import { formatRestTime } from '../../utils/datetime';
import { REVIEW, SEGMENT, catchUp, currentPeople, idleSince, IDLE_END_MS, partsOf, viewOf } from '../../utils/timedPlay';
import { formatTime } from '../../utils/datetime';
import { PLAY_PATH } from './playRoutes';
import { clockText, nowTitle, placeShort, stepLengthText, stepLine, targetText } from './playText';

// The page moves the run on up to a quarter second after a step ends, and the card hears of it a moment
// later. Going stale at the exact end would flash "Open Huddle" on every step change on an awake phone.
export const STALE_GRACE_MS = 2000;

// More people than this don't fit the card's height (iOS cuts it at 160 points).
export const MAX_RESTING = 4;

// iOS refuses content over 4 KB. Names and notes are typed by people, so they are cut long before it.
const MAX_TEXT = 90;
const MAX_PARTS = 24;
const cut = (text) => (text.length > MAX_TEXT ? `${text.slice(0, MAX_TEXT - 1)}\u2026` : text);
const line = (...parts) => cut(parts.filter(Boolean).join(' \u00b7 '));

/** "Nate", "Nate and Max", "Nate, Max and Lily". */
export function namesText(names) {
  if (names.length < 2) return names[0] ?? '';
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

// Each part of the routine as [how many segments, how many are over, whether the run is in it]. The one
// under way is filled by iOS, from its start and end.
function partsBar(run) {
  const parts = partsOf(run);
  if (parts.length > MAX_PARTS) return [];
  return parts.map((part) => [
    part.segments.length,
    part.segments.filter((i) => i < run.seg).length,
    part.segments.includes(run.seg) ? 1 : 0,
  ]);
}

function reviewContent(run, time = formatTime(new Date(run.endedAt).toISOString())) {
  return {
    key: `run-${run.key}`,
    kind: 'review',
    path: PLAY_PATH,
    title: cut(run.routineName ?? 'Routine'),
    detail: `${run.finished ? 'Finished' : 'Ended'} ${time} \u00b7 not saved yet`,
  };
}

/** The card for a routine playing on this device, or waiting for its review. */
export function routineContent(run, { nameOf = () => null, following = false } = {}) {
  if (!run) return null;
  if (run.status === REVIEW) return reviewContent(run);
  // Any time does: everything read below depends on the run alone, except the clock of a paused run,
  // which stands still. Its own start is one that never moves.
  const view = viewOf(run, run.pausedAt ?? run.segStartedAt);
  const onStep = view.kind === SEGMENT.STEP;
  const together = view.people.length > 1;
  const nextName = view.nextStep?.exerciseName;
  const next = nextName ? `Next: ${nextName}` : 'Next: Finish';

  let title = onStep ? stepLine(view.step) : nowTitle(view);
  if (onStep) {
    const target = view.waits
      ? !together && targetText(view.step?.targets?.[view.people[0]])
      : stepLengthText(view.step);
    title = line(title, target);
  }

  let lead = null;
  if (view.paused) lead = 'Paused';
  else if (view.waits) lead = onStep ? 'Until done' : 'Start when you\u2019re ready';
  const starter = following ? run.group?.starterName : null;
  const who = starter
    ? `${starter}\u2019s routine`
    : together
      ? namesText(view.people.map((id) => nameOf(id)).filter(Boolean))
      : null;

  const startAt = run.segStartedAt;
  const endAt = view.totalMs == null ? null : startAt + view.totalMs;
  const idle = idleSince(run);
  return {
    key: `run-${run.key}`,
    kind: 'routine',
    path: PLAY_PATH,
    title: cut(title),
    detail: line(lead, who || placeShort(view), next),
    parts: partsBar(run),
    startAt,
    ...(endAt == null ? {} : { endAt }),
    ...(view.paused ? { paused: clockText(view), progress: view.progress ?? 0 } : {}),
    staleAt: endAt != null && !view.paused ? endAt + STALE_GRACE_MS : (idle ?? startAt) + IDLE_END_MS,
    after: view.paused || view.waits
      ? 'Open Huddle to carry on'
      : line(nextName ? next : 'Last step done', nextName ? 'Open Huddle to carry on' : 'Open Huddle to save it'),
  };
}

/**
 * What the card should say at each step change still to come, as [{ at, content }], until a step that
 * waits for a tap or the end of the routine. The native side applies these by itself whenever the phone
 * keeps Huddle running with this page frozen. The same walk the player makes when it is looked at again.
 */
export function routineCardsAhead(run, options) {
  const ahead = [];
  let current = run;
  for (let at = nextChangeAt(current); at != null; at = nextChangeAt(current)) {
    current = catchUp(current, at);
    ahead.push({ at, content: routineContent(current, options) });
  }
  return ahead;
}

// Where the native side writes the time of day a routine ended (routineCards).
export const CARD_TIME = '{time}';

/**
 * This file's card for every part of the routine, for a tap that comes from the Apple Watch while this page is
 * frozen. The tap says which part, when it began and whether it is paused; the native side sets those times on
 * that part's card (ios/App/App/WatchCard.swift) and walks on from there, as routineCardsAhead does here. So the
 * Lock Screen says after a tap on the Watch what it says after the same tap on this phone, in the same words.
 * `base` is the moment every card here is written for.
 *
 * Null when the Watch can't move the run (utils/watchTimed.js#isTheirsAlone): several people, a phone following
 * someone else's, or its review.
 */
export function routineCards(run, { following = false } = {}) {
  if (!run || run.status === REVIEW || following || run.people.length !== 1 || currentPeople(run).length !== 1) return null;
  const base = run.startedAt;
  const card = (seg, more) => routineContent({ ...run, seg, segStartedAt: base, lastActionAt: base, extra: 0, pausedAt: null, ...more });
  return {
    runKey: run.people[0].runKey,
    // A tap from before this one is not news (isOlder).
    actedAt: run.lastActionAt ?? run.startedAt,
    base,
    parts: Array.from({ length: viewOf(run, base).segmentCount }, (_, seg) => ({ run: card(seg), paused: card(seg, { pausedAt: base }) })),
    finished: reviewContent({ ...run, finished: true }, CARD_TIME),
    ended: reviewContent({ ...run, finished: false }, CARD_TIME),
  };
}

// How long a workout outlives the last thing it was needed for. After the routine's end, long enough to
// put "Finished" on the card; on a pause or a step that waits for a tap, long enough that an ordinary one
// doesn't end it, without running the battery down for someone who has wandered off.
const FINISH_GRACE_MS = 3000;
const WAIT_GRACE_MS = 10 * 60 * 1000;

/**
 * When the workout that keeps the card moving on a locked phone can end (lib/native/workoutSession.js), or
 * null with no routine playing. The phone is told now, because the page is frozen when the time comes.
 */
export function workoutUntil(run) {
  if (!run || run.status === REVIEW) return null;
  let current = run;
  for (let at = nextChangeAt(current); at != null; at = nextChangeAt(current)) current = catchUp(current, at);
  return current.status === REVIEW ? current.endedAt + FINISH_GRACE_MS : idleSince(current) + WAIT_GRACE_MS;
}

// When the step or rest under way ends by itself, or null: paused, over, or waiting for a tap.
function nextChangeAt(run) {
  if (!run || run.status === REVIEW || run.pausedAt != null) return null;
  const { totalMs } = viewOf(run, run.segStartedAt);
  return totalMs == null ? null : run.segStartedAt + totalMs;
}

/**
 * The card for everyone resting between sets, or null. `personOf` is usePlayPeople's; `restingAlone`
 * is a household of one, whose card needs no name. `path` is the Log screen a tap goes back to.
 */
export function restContent(restTimers, { personOf, now, path, enabled = () => true, restingAlone = false }) {
  const resting = Object.entries(restTimers ?? {})
    .filter(([id, timer]) => timer && !timer.capped && now - timer.startedAt < REST_CEILING_SECONDS * 1000 && enabled(id))
    // Whoever has rested longest is ready first.
    .sort(([, a], [, b]) => a.startedAt - b.startedAt);
  if (resting.length === 0) return null;
  const latest = Math.max(...resting.map(([, timer]) => timer.startedAt));
  const people = resting.slice(0, MAX_RESTING).map(([id, timer]) => {
    const person = personOf(id);
    return {
      name: cut(person.name),
      initial: person.initial,
      color: person.color,
      next: timer.next ? cut(`Next: ${timer.next}`) : '',
      startAt: timer.startedAt,
      targetAt: timer.startedAt + timer.targetSeconds * 1000,
      stopAt: timer.startedAt + REST_CEILING_SECONDS * 1000,
    };
  });
  const alone = people.length === 1 ? people[0] : null;
  const targets = people.map((p) => p.targetAt).filter((at) => at > now);
  const stops = people.map((p) => p.stopAt);
  return {
    // A new rest is a new card, so one swiped off the Lock Screen comes back with the next set.
    key: `rest-${latest}`,
    kind: 'rest',
    path,
    title: alone && !restingAlone ? line('Rest', alone.name) : alone ? 'Rest' : 'Resting',
    detail: alone
      ? line(alone.next, `Target ${formatRestTime(Math.round((alone.targetAt - alone.startAt) / 1000))}`)
      : `${resting.length} people`,
    people,
    // The next moment the card changes by itself: someone reaches their target, else the last timer stops.
    staleAt: targets.length > 0 ? Math.min(...targets) : Math.max(...stops),
  };
}
