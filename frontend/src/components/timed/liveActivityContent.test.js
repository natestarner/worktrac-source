import { describe, expect, it } from 'vitest';
import { IDLE_END_MS, catchUp, createRun, done, end, pause, resume, skip } from '../../utils/timedPlay';
import { CARD_TIME, MAX_RESTING, STALE_GRACE_MS, namesText, restContent, routineCards, routineCardsAhead, routineContent, workoutUntil } from './liveActivityContent';

const T0 = Date.UTC(2026, 11, 23, 17, 0, 0);
const NAMES = { 1: 'Nate', 2: 'Max', 3: 'Lily' };
const nameOf = (id) => NAMES[id];
const step = (name, seconds, extra = {}) => ({
  exerciseId: name,
  exerciseName: name,
  stepMode: seconds ? 'countdown' : 'done',
  durationSeconds: seconds ?? null,
  round: 1,
  targets: {},
  ...extra,
});
const PLANK = step('Plank', 45);
const PUSH_UP = step('Push-up', null, { targets: { 1: { weight: null, reps: 12 } } });
const run = (steps, people = [1], extra = {}) =>
  createRun({ key: 'k', routineId: 9, routineName: 'Circuit', steps, people: people.map((personId) => ({ personId })), now: T0, ...extra });
// Past the get-ready, onto the first step, which starts at `at`.
const begun = (r, at = T0 + 4000) => skip(r, at);

describe('the routine card', () => {
  it('counts a Countdown down, by when it starts and ends', () => {
    const at = T0 + 4000;
    const card = routineContent(begun(run([PLANK, PUSH_UP])), { nameOf });
    expect(card).toMatchObject({
      kind: 'routine',
      path: '/app/play',
      title: 'Plank · 0:45',
      detail: 'Next: Push-up',
      startAt: at,
      endAt: at + 45_000,
      staleAt: at + 45_000 + STALE_GRACE_MS,
      after: 'Next: Push-up · Open Huddle to carry on',
    });
    expect(card.paused).toBeUndefined();
  });

  it('counts an Until done step up, with nothing to run out but the idle limit', () => {
    const at = T0 + 10_000;
    const waiting = skip(begun(run([PLANK, PUSH_UP])), at);
    const card = routineContent(waiting, { nameOf });
    expect(card).toMatchObject({ title: 'Push-up · 12 reps', detail: 'Until done · Next: Finish', startAt: at });
    expect(card.endAt).toBeUndefined();
    expect(card.staleAt).toBe(at + IDLE_END_MS);
  });

  it('stops the clock while paused', () => {
    const card = routineContent(pause(begun(run([PLANK, PUSH_UP])), T0 + 4000 + 21_000), { nameOf });
    expect(card).toMatchObject({ paused: '0:24', detail: 'Paused · Next: Push-up' });
    expect(card.progress).toBeCloseTo(21 / 45);
  });

  it('says who is doing a family routine, and whose it is on a phone following', () => {
    const family = begun(run([PLANK, PUSH_UP], [1, 2, 3]));
    expect(routineContent(family, { nameOf }).detail).toBe('Nate, Max and Lily · Next: Push-up');
    const followed = { ...family, group: { starterName: 'Nate' } };
    expect(routineContent(followed, { nameOf, following: true }).detail).toBe('Nate’s routine · Next: Push-up');
  });

  it('says the round, and marks which parts are over', () => {
    const steps = [PLANK, PUSH_UP, { ...PLANK, round: 2 }, { ...PUSH_UP, round: 2 }];
    let r = begun(run(steps, [1], { rounds: 2 }));
    r = done(skip(r, T0 + 10_000), T0 + 20_000);
    const card = routineContent(r, { nameOf });
    expect(card.detail).toBe('Round 2 of 2 · Next: Push-up');
    expect(card.parts).toEqual([[3, 3, 0], [2, 0, 1]]);
  });

  it('waits for the review once it ends', () => {
    const card = routineContent(end(begun(run([PLANK])), T0 + 30_000), { nameOf });
    expect(card).toMatchObject({ kind: 'review', title: 'Circuit', path: '/app/play' });
    expect(card.detail).toMatch(/^Ended .* · not saved yet$/);
  });

  it('is nothing without a run', () => {
    expect(routineContent(null)).toBeNull();
  });

  it('stays well under the 4 KB iOS allows, however long the names', () => {
    const long = 'x'.repeat(5000);
    const steps = Array.from({ length: 20 }, (_, i) => step(long, 45, { round: i + 1, note: long }));
    const card = routineContent(begun(run(steps, [1], { rounds: 20 })), { nameOf });
    expect(JSON.stringify(card).length).toBeLessThan(2500);
  });
});

describe('the rest card', () => {
  const personOf = (id) => ({ name: NAMES[id] ?? 'Someone', initial: 'N', color: '#e8734a' });
  const timer = (ago, extra = {}) => ({ startedAt: T0 - ago * 1000, targetSeconds: 90, capped: false, ...extra });
  const card = (timers, options = {}) => restContent(timers, { personOf, now: T0, path: '/app/log/exercise/5', ...options });

  it('says who rests, what is next and the target', () => {
    const c = card({ 1: timer(72, { next: 'Bench Press 135 lb × 8' }) });
    expect(c).toMatchObject({
      kind: 'rest',
      path: '/app/log/exercise/5',
      title: 'Rest · Nate',
      detail: 'Next: Bench Press 135 lb × 8 · Target 1:30',
      staleAt: T0 + 18_000,
    });
    expect(c.people[0]).toMatchObject({ startAt: T0 - 72_000, targetAt: T0 + 18_000, stopAt: T0 + 528_000 });
  });

  it('needs no name in a household of one, and no next set it does not know', () => {
    expect(card({ 1: timer(5) }, { restingAlone: true })).toMatchObject({ title: 'Rest', detail: 'Target 1:30' });
  });

  it('lists everyone resting, longest first, and changes at the next target', () => {
    const c = card({ 1: timer(10), 2: timer(105) });
    expect(c.people.map((p) => p.name)).toEqual(['Max', 'Nate']);
    expect(c).toMatchObject({ title: 'Resting', detail: '2 people', staleAt: T0 + 80_000 });
  });

  it('past every target, next changes when the timer stops at its ceiling', () => {
    expect(card({ 1: timer(200) }).staleAt).toBe(T0 + 400_000);
  });

  it('leaves out a timer that is off or has reached the ceiling, and is nothing when none is left', () => {
    expect(card({ 1: timer(700), 2: timer(5, { capped: true }) })).toBeNull();
    expect(card({ 1: timer(5) }, { enabled: () => false })).toBeNull();
    expect(card({})).toBeNull();
  });

  it('is the same object a second later, so nothing is sent for the clock alone', () => {
    const timers = { 1: timer(10), 2: timer(20) };
    expect(card(timers, { now: T0 + 1000 })).toEqual(card(timers));
  });

  it('fits the card: four people at most, still counting everyone', () => {
    const c = card({ 1: timer(1), 2: timer(2), 3: timer(3), 4: timer(4), 5: timer(5) });
    expect(c.people).toHaveLength(MAX_RESTING);
    expect(c.detail).toBe('5 people');
  });
});

it('joins names the way a sentence does', () => {
  expect([[], ['A'], ['A', 'B'], ['A', 'B', 'C']].map(namesText)).toEqual(['', 'A', 'A and B', 'A, B and C']);
});

describe('the coming steps, for the native side', () => {
  it('goes on to each step as the clock would, up to one that waits for Done', () => {
    const at = T0 + 4000;
    const ahead = routineCardsAhead(begun(run([PLANK, step('Squat', 30), PUSH_UP, PLANK])), { nameOf });
    expect(ahead.map((a) => [a.at, a.content.title])).toEqual([
      [at + 45_000, 'Squat · 0:30'],
      [at + 75_000, 'Push-up · 12 reps'],
    ]);
    expect(ahead[0].content).toMatchObject({ startAt: at + 45_000, endAt: at + 75_000 });
  });

  it('ends with the review, and has nothing for a paused, waiting or finished run', () => {
    const playing = begun(run([PLANK]));
    expect(routineCardsAhead(playing).map((a) => a.content.kind)).toEqual(['review']);
    expect(routineCardsAhead(pause(playing, T0 + 5000))).toEqual([]);
    expect(routineCardsAhead(begun(run([PUSH_UP])))).toEqual([]);
    expect(routineCardsAhead(end(playing, T0 + 20_000))).toEqual([]);
    expect(routineCardsAhead(null)).toEqual([]);
  });
});

describe('how long the workout behind a locked phone runs', () => {
  const minutes = (n) => n * 60_000;

  it('just past the end of a routine that finishes by itself', () => {
    const at = T0 + 4000;
    expect(workoutUntil(begun(run([PLANK, step('Squat', 30)])))).toBe(at + 75_000 + 3000);
  });

  it('ten minutes into a step that waits for a tap, or a pause', () => {
    const at = T0 + 4000;
    expect(workoutUntil(begun(run([PLANK, PUSH_UP])))).toBe(at + 45_000 + minutes(10));
    expect(workoutUntil(pause(begun(run([PLANK])), at + 1000))).toBe(at + 1000 + minutes(10));
  });

  it('not at all with nothing playing', () => {
    expect(workoutUntil(null)).toBeNull();
    expect(workoutUntil(end(begun(run([PLANK])), T0 + 9000))).toBeNull();
  });

  it('is the same moment as the steps go by, so nothing is sent for the clock alone', () => {
    const playing = begun(run([PLANK, step('Squat', 30)]));
    expect(workoutUntil(catchUp(playing, T0 + 60_000))).toBe(workoutUntil(playing));
  });
});

// For a tap on the Apple Watch while this page is frozen: the native side sets the tap's times on the card of
// that part (ios/App/App/WatchCard.swift, held to this file's cards by scripts/watch-sim.sh). What is held here is
// that a part's card needs nothing but those times to be the card of the run after any tap.
describe('the cards for a tap on the Watch', () => {
  const circuit = () => begun(run([PLANK, PUSH_UP, step('Wall Sit', 30)]));
  // As WatchCard.swift does it: the part's card, moved from `base` to when the part began.
  const moved = (cards, r) => {
    const { run: card } = cards.parts[r.seg];
    const length = card.endAt == null ? null : card.endAt - cards.base + (r.extra ?? 0) * 1000;
    const stale = card.staleAt - (card.endAt ?? cards.base);
    return {
      ...card,
      startAt: r.segStartedAt,
      ...(length == null ? {} : { endAt: r.segStartedAt + length }),
      staleAt: length == null ? Math.max(r.segStartedAt, r.lastActionAt) + stale : r.segStartedAt + length + stale,
    };
  };

  it('holds a card for every part, each the card of the run after a tap that led there', () => {
    const start = circuit();
    const cards = routineCards(start);
    expect(cards).toMatchObject({ runKey: start.people[0].runKey, actedAt: start.lastActionAt, base: start.startedAt });
    let current = start;
    for (const tap of [skip, done, skip, skip]) {
      if (current.status !== 'playing') break;
      current = tap(current, current.segStartedAt + 7000);
      if (current.status === 'playing') expect(moved(cards, current)).toEqual(routineContent(current));
    }
    expect(cards.parts).toHaveLength(current.seg + 1);
  });

  it('holds each part paused too, in the page’s own words, and the finish without its time', () => {
    const start = circuit();
    const cards = routineCards(start);
    const paused = routineContent(pause(start, start.segStartedAt + 9000));
    expect(cards.parts[start.seg].paused).toMatchObject({ title: paused.title, detail: paused.detail, after: paused.after, parts: paused.parts });
    expect(cards.finished).toMatchObject({ kind: 'review', detail: `Finished ${CARD_TIME} · not saved yet` });
    expect(cards.ended).toMatchObject({ kind: 'review', detail: `Ended ${CARD_TIME} · not saved yet` });
    // The same cards whatever has been tapped since, but for the time of this phone's own last tap.
    const later = resume(pause(start, start.segStartedAt + 9000), start.segStartedAt + 12_000);
    expect({ ...routineCards(later), actedAt: 0 }).toEqual({ ...cards, actedAt: 0 });
  });

  it('are for the one person whose Watch can move the routine, and never for its review', () => {
    expect(routineCards(run([PLANK], [1, 2]))).toBeNull();
    expect(routineCards(run([PLANK]), { following: true })).toBeNull();
    expect(routineCards(end(run([PLANK]), T0 + 5000))).toBeNull();
    expect(routineCards(null)).toBeNull();
  });
});
