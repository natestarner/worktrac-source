// The iPhone and the Apple Watch together, without either: see world.js and harness.js.
// Skipped unless WATCH_SIM names the compiled Swift half (scripts/watch-sim.sh builds it and runs this).
//
// "faults found" below are the review of 2026-12-29: each is a fault in the code as it stood then, written as what
// should happen, so each fails until its fix is in. The random sessions check that neither device goes back a step
// or a tap without the other having done something later, and that both end in the same place.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PERSON, SIM, rng } from './world';
import { INTERVALS, SELF_PACED, Sim, T0, TIMED, page } from './harness';

import { CARD_TIME, routineCards, routineCardsAhead, routineContent } from '../components/timed/liveActivityContent';
import { withWatchState } from '../utils/watchTimed';
import { editRows } from '../utils/timedReview';

const hooks = vi.hoisted(() => {
  const listeners = new Set();
  const h = {
    sim: null,
    native: { onChange: null },
    entries: () => [],
    session: () => null,
    subscribe: (fn) => (listeners.add(fn), () => listeners.delete(fn)),
    entriesChanged: () => listeners.forEach((fn) => fn()),
    ended: [],
    writes: [],
    alerts: { step: null, cancelled: 0 },
    auth: {
      status: 'authenticated',
      account: { id: 1, defaultUnit: 'lb', earlyAccess: ['timed_routines', 'family_routines'] },
      user: { id: 2 },
      people: [{ id: 7, name: 'Sam' }],
    },
  };
  return h;
});

vi.mock('../context/AuthContext', () => ({ useAuth: () => hooks.auth }));
vi.mock('../context/UIContext', () => {
  const ui = { startRestTimer: () => {}, clearRestTimer: () => {}, restTimers: {}, endSheet: null, setEndSheet: (sheet) => hooks.sim?.onCard(sheet) };
  return { useUI: () => ui };
});
vi.mock('../lib/native', async (real) => ({
  ...(await real()),
  listenForWatch: (fn) => {
    hooks.native.onChange = fn;
    return () => {};
  },
  publishToWatch: ({ plan }) => hooks.sim?.onPublish({ plan: JSON.parse(JSON.stringify(plan)) }),
  forgetWatchSets: (keys) => (keys.length ? hooks.sim?.onForget(keys) : undefined),
  openOnWatch: () => hooks.sim?.onOpen(),
  scheduleStepAlerts: (alerts) => {
    hooks.alerts.step = alerts;
  },
  cancelStepAlerts: () => {
    hooks.alerts.step = null;
    hooks.alerts.cancelled += 1;
  },
  ensureRestNotificationPermission: () => {},
  syncPushRegistration: () => {},
}));
vi.mock('../lib/watchSets', async (real) => ({
  ...(await real()),
  takeWatchSets: (client, sets) => hooks.sim.takeSets(sets),
  takeWatchEdits: () => [],
}));
vi.mock('../lib/outboxPersistence', async (real) => ({ ...(await real()), outboxRestored: () => Promise.resolve() }));
vi.mock('../lib/endWorkout', () => ({
  endWorkoutNow: (personId, { endedAt }) => {
    hooks.ended.push({ personId, endedAt });
    hooks.sim.entries = [];
    hooks.entriesChanged();
  },
}));
vi.mock('../lib/queryClient', async (real) => ({
  ...(await real()),
  dispatchDurableWrite: (client, key, variables) => {
    hooks.writes.push({ key, variables });
    return Promise.resolve(null);
  },
  enqueueOutboxWrite: (key, variables) => {
    hooks.writes.push({ key, variables });
  },
}));
vi.mock('../lib/groupRunSync', () => ({ publishRun: () => Object.assign(() => {}, { now: () => {} }), closeRun: () => () => {}, watchRun: () => () => {} }));
vi.mock('../lib/cues', async (real) => ({ ...(await real()), playCue: () => {}, primeCues: () => {} }));
vi.mock('../lib/haptics', () => ({ tryHaptic: () => {} }));
vi.mock('../hooks/useAccountAccess', () => ({ useAccountAccess: () => ({ canWritePerson: () => true }) }));
vi.mock('../hooks/useRoutines', async () => {
  const { ROUTINES } = await import('./world');
  const { routinesAnswer } = await import('../test/mockRoutines');
  const value = routinesAnswer({ routines: ROUTINES });
  return { useRoutines: () => value };
});
vi.mock('../hooks/useExercises', async () => {
  const { EXERCISES } = await import('./world');
  const value = { exercises: EXERCISES };
  return { useExercises: () => value };
});
vi.mock('../hooks/usePersonExercises', () => {
  const value = { exercises: [] };
  return { usePersonExercises: () => value };
});
vi.mock('../hooks/useHistory', () => {
  const value = { history: [], updatedAt: 0 };
  return { useHistory: () => value };
});
vi.mock('../hooks/useOutboxCount', async (real) => ({ ...(await real()), useOutboxPending: () => false }));
vi.mock('../hooks/useLiveSession', async () => {
  const { useSyncExternalStore } = await import('react');
  let last = null;
  const read = () => {
    const next = hooks.session();
    if (JSON.stringify(next) !== JSON.stringify(last)) last = next;
    return last;
  };
  return { useLiveSession: () => ({ session: useSyncExternalStore(hooks.subscribe, read) }) };
});
vi.mock('../hooks/useSessionEntries', async () => {
  const { useSyncExternalStore } = await import('react');
  return { useSessionEntries: () => useSyncExternalStore(hooks.subscribe, () => hooks.entries()) };
});

vi.setConfig({ testTimeout: 60_000 });

let sim = null;
async function world(seed, options) {
  hooks.ended = [];
  hooks.writes = [];
  hooks.alerts = { step: null, cancelled: 0 };
  sim = new Sim(seed, hooks, options);
  await sim.mount();
  return sim;
}
afterEach(() => {
  sim?.unmount();
  sim = null;
});

const report = (s) => `seed ${s.seed}\n${s.problems.join('\n')}\n--- what happened ---\n${s.trace.join('\n')}`;
const clean = (s) => {
  if (process.env.WATCH_SIM_TRACE) console.log(report(s));
  expect(s.problems, report(s)).toEqual([]);
};

// What either device can do in a self-paced routine, and what can happen around them.
async function selfPacedStep(s) {
  const r = s.rand;
  const watch = s.watchView();
  const place = s.pageView().place;
  const what = r.pick(['w-log', 'w-log', 'w-next', 'w-next', 'w-undo', 'w-go', 'w-swap', 'p-log', 'p-next', 'p-go', 'p-swap', 'lock', 'unlock', 'freeze', 'wake', 'away', 'back', 'wait', 'wait']);
  if (what === 'w-log') await s.watchTap('log');
  if (what === 'w-next' && watch.next != null) await s.watchTap('next');
  if (what === 'w-undo') await s.watchTap('undo');
  if (what === 'w-go') await s.watchTap('go', { index: r.int(SELF_PACED.exercises.length) });
  if (what === 'w-swap') await s.watchTap('swap', { exercise: r.pick([5, 6]) });
  if (what === 'p-log') await s.phoneLogs();
  if (what === 'p-next' && place && place.index + 1 < SELF_PACED.exercises.length) await s.phoneTap('next', (app) => app.nextExerciseInRoutine(place.index + 1));
  if (what === 'p-go' && place) await s.phoneTap('go', (app) => app.jumpToRoutineIndex(r.int(SELF_PACED.exercises.length)));
  if (what === 'p-swap' && place) {
    const exerciseId = r.pick([5, 6]);
    await s.phoneTap('swap', (app) => app.swapRoutineStep(place.index, { exerciseId, exerciseName: exerciseId === 5 ? 'Push-up' : 'Lat Pulldown', trackingType: 'strength' }));
  }
  await around(s, what);
}

async function timedStep(s) {
  const r = s.rand;
  const what = r.pick(['w-pause', 'w-main', 'w-main', 'w-jump', 'p-pause', 'p-skip', 'p-done', 'p-back', 'p-add', 'lock', 'unlock', 'freeze', 'wake', 'away', 'back', 'wait', 'wait']);
  if (what === 'w-pause') await s.watchTap('pause');
  if (what === 'w-main') await s.watchTap('main');
  if (what === 'w-jump') await s.watchTap('jump', { index: r.int(8) });
  const playing = page.play?.run?.status === 'playing';
  if (what === 'p-pause' && playing) await s.phoneTap('pause', (app, play) => play.togglePause());
  if (what === 'p-skip' && playing) await s.phoneTap('skip', (app, play) => play.skip());
  if (what === 'p-done' && playing) await s.phoneTap('done', (app, play) => play.done());
  if (what === 'p-back' && playing) await s.phoneTap('back', (app, play) => play.back());
  if (what === 'p-add' && playing) await s.phoneTap('+30', (app, play) => play.addTime());
  await around(s, what);
}

async function around(s, what) {
  const r = s.rand;
  if (what === 'lock') await s.lock();
  if (what === 'unlock') await s.unlock();
  if (what === 'freeze') s.freeze();
  if (what === 'wake') await s.wake();
  if (what === 'away') s.setReachable(false);
  if (what === 'back') s.setReachable(true);
  // Mostly a few seconds between things, sometimes a quick second tap, sometimes a long while.
  const gap = r.chance(0.25) ? 150 + r.int(900) : r.chance(0.15) ? 20_000 + r.int(60_000) : 1000 + r.int(8000);
  await s.advance(gap);
}

const SEEDS = Number(process.env.WATCH_SIM_SEEDS ?? 40);
const FIRST = Number(process.env.WATCH_SIM_FIRST ?? 1);
const STEPS = Number(process.env.WATCH_SIM_STEPS ?? 30);
const seeds = Array.from({ length: SEEDS }, (_, i) => FIRST + i);

describe.skipIf(!SIM)('the iPhone and the Watch, with the link between them as bad as it gets', () => {
  it('starts and settles', async () => {
    const s = await world(1);
    await s.startSelfPacedOnPhone();
    await s.checkSettled();
    expect(s.watchView()).toMatchObject({ training: true, index: 0 });
    clean(s);
  });

  describe('a self-paced routine started on the iPhone', () => {
    it.each(seeds)('seed %i', async (seed) => {
      const s = await world(seed);
      await s.startSelfPacedOnPhone();
      await s.advance(4000);
      for (let i = 0; i < STEPS; i += 1) await selfPacedStep(s);
      await s.checkSettled();
      clean(s);
    });
  });

  describe('a self-paced routine started on the Watch', () => {
    it.each(seeds)('seed %i', async (seed) => {
      const s = await world(seed);
      await s.advance(4000);
      expect(await s.watchTap('start', { routine: SELF_PACED.id }), report(s)).toBe(true);
      for (let i = 0; i < STEPS; i += 1) await selfPacedStep(s);
      await s.checkSettled();
      clean(s);
    });
  });

  describe('a timed routine started on the iPhone', () => {
    it.each(seeds)('seed %i', async (seed) => {
      const s = await world(seed);
      await s.startTimedOnPhone();
      await s.advance(4000);
      for (let i = 0; i < STEPS; i += 1) await timedStep(s);
      await s.checkSettled();
      clean(s);
    });
  });

  describe('a timed routine started on the Watch', () => {
    it.each(seeds)('seed %i', async (seed) => {
      const s = await world(seed);
      await s.advance(4000);
      expect(await s.watchTap('start', { routine: TIMED.id }), report(s)).toBe(true);
      for (let i = 0; i < STEPS; i += 1) await timedStep(s);
      await s.checkSettled();
      clean(s);
    });
  });
});

// Each fault the random sessions found, as the shortest way to it. The link here is a good one: a third of a
// second each way, nothing twice, nothing out of order unless the test says so.
const GOOD = { delay: [300, 301], duplicate: 0 };

//
// `it.fails` marks the ones left open on purpose, so this file says so and turns red the day one is fixed:
// - an older version of a set arriving late. Refusing a lower version on the iPhone is not safe while the Watch
//   starts a routine's versions again from 1 (a plan without the run and then with it, another sign-in and back):
//   those taps would be answered and dropped. First the versions must never start again. (An older MOVE arriving
//   late is refused by the page since 2026-12-29, by when the Watch says it moved: context/AppStateContext.jsx.)
// - a second touch on Start. The guard is screen code that only a device can judge.
describe.skipIf(!SIM)('faults found, each by its shortest way', () => {
  it('Log set and then Next within a second on the Watch, iPhone open: the Watch stays on the next exercise', async () => {
    const s = await world(1, GOOD);
    await s.startSelfPacedOnPhone();
    await s.advance(3000);
    await s.watchTap('log');
    await s.advance(600);
    await s.watchTap('next');
    const seen = [];
    for (let i = 0; i < 30; i += 1) {
      await s.advance(100);
      seen.push(s.watchView().index);
    }
    expect(seen.filter((index) => index !== 1), report(s)).toEqual([]);
  });

  it('Start on the Watch just as the iPhone is put down and locks: the Watch keeps its routine', async () => {
    const s = await world(1, GOOD);
    await s.advance(3000);
    await s.watchTap('start', { routine: TIMED.id });
    await s.advance(100);
    await s.lock(); // the page says where it is as it goes, and it hasn't heard of the routine yet
    const seen = [];
    for (let i = 0; i < 30; i += 1) {
      await s.advance(100);
      seen.push(s.watchView().training);
    }
    expect(seen.filter((training) => !training), report(s)).toEqual([]);
  });

  it('taps made out of reach, delivered after a newer one: neither device goes back', async () => {
    const s = await world(1, GOOD);
    await s.startSelfPacedOnPhone();
    await s.advance(3000);
    s.setReachable(false);
    await s.watchTap('next'); // each waits in watchOS's own queue, which can't be taken back
    await s.advance(60_000);
    await s.watchTap('next');
    await s.advance(60_000);
    // Back in reach. The next tap goes at once, ahead of what was queued (Apple: sendMessage "has a higher priority").
    s.reachable = true;
    await s.watchTap('next');
    expect(s.watchView().index, report(s)).toBe(3);
    await s.advance(2000);
    for (const message of s.wire) if (message.at === Infinity) message.at = s.now + 200 * (1 + s.wire.indexOf(message));
    if (s.context?.at === Infinity) s.context.at = s.now + 100;
    await s.checkSettled();
    expect([s.watchView().index, s.pageView().place.index], report(s)).toEqual([3, 3]);
    clean(s);
  });

  it.fails('a set taken back out of reach, its first sending delivered last: it stays taken back', async () => {
    const s = await world(1, GOOD);
    await s.startSelfPacedOnPhone();
    await s.advance(3000);
    s.setReachable(false);
    await s.watchTap('log');
    await s.advance(3000);
    s.reachable = true;
    expect(await s.watchTap('undo'), report(s)).toBe(true);
    await s.advance(4000); // the page has it, taken back, and native has forgotten it
    for (const message of s.wire) if (message.at === Infinity) message.at = s.now + 200;
    if (s.context?.at === Infinity) s.context.at = s.now + 100;
    await s.checkSettled();
    clean(s);
  });

  // The Watch goes back to the rest of the set before. The iPhone showed none, or, where the sets reached it late,
  // went on counting from the one that was taken back.
  it.each([
    ['beside the iPhone', async () => {}, async () => {}],
    ['out of reach', async (s) => s.setReachable(false), async (s) => s.setReachable(true)],
    ['out of reach with the iPhone locked', async (s) => { await s.lock(); s.setReachable(false); }, async (s) => { s.setReachable(true); await s.advance(5000); await s.unlock(); }],
  ])('a second set taken back on the Watch, %s: both rest from the first again', async (name, before, after) => {
    const s = await world(1, GOOD);
    await s.startSelfPacedOnPhone();
    await s.advance(3000);
    await before(s);
    await s.watchTap('log');
    const first = s.now;
    await s.advance(20_000);
    await s.watchTap('log');
    await s.advance(3000);
    expect(await s.watchTap('undo'), report(s)).toBe(true);
    await s.advance(500);
    await after(s);
    await s.checkSettled();
    expect([s.pageView().rest?.startedAt, s.watchView().rest?.startedAt], report(s)).toEqual([first, first]);
    clean(s);
  });

  // The iPhone's swap is the later one, so it wins, and it changes nothing the plan says: the step already had that
  // exercise. No plan was sent, and the Watch kept the exercise it had swapped to.
  it('a step swapped on the Watch, then on the iPhone to what the iPhone already had: both have the iPhone’s', async () => {
    const s = await world(1, GOOD);
    await s.watchTap('start', { routine: SELF_PACED.id });
    await s.advance(5000);
    await s.watchTap('swap', { exercise: 6 });
    await s.advance(8000);
    await s.watchTap('swap', { exercise: 5 });
    await s.advance(250); // the Watch's swap hasn't reached the iPhone yet
    await s.phoneTap('swap', (app) => app.swapRoutineStep(0, { exerciseId: 6, exerciseName: 'Lat Pulldown', trackingType: 'strength' }));
    await s.checkSettled();
    clean(s);
  });

  // Nate, 2026-12-29: a routine started on the iPhone showed on the Watch, went back to the list of routines, and came
  // back a few seconds later. The Watch was opened at the tap and the plan that holds the routine went 0.4 s after.
  it.each([
    ['self-paced', (s) => s.startSelfPacedOnPhone()],
    ['timed', (s) => s.startTimedOnPhone()],
  ])('a %s routine started on the iPhone: the Watch is opened once, after the plan that holds the routine has gone', async (_, start) => {
    const s = await world(1, GOOD);
    await start(s);
    await s.advance(3000);
    expect(s.opened).toEqual([true]); // each opening: whether the plan sent before it held the workout
    expect(s.watchView().runKey).toBeTruthy();
    await s.checkSettled();
    expect(s.problems, report(s)).toEqual([]);
  });

  it('a routine started on the Watch: Next on the iPhone holds against a set logged on the Watch just before', async () => {
    const s = await world(1, GOOD);
    await s.advance(3000);
    await s.watchTap('start', { routine: SELF_PACED.id });
    await s.advance(5000);
    expect(s.pageView().place?.index, report(s)).toBe(0);
    await s.watchTap('log');
    await s.advance(100);
    await s.phoneTap('next', (app) => app.nextExerciseInRoutine(1));
    await s.checkSettled();
    expect([s.watchView().index, s.pageView().place.index], report(s)).toEqual([1, 1]);
  });

  it('paused on the Watch for longer than the routine had left, iPhone locked: the iPhone goes back to it and keeps no end time', async () => {
    const s = await world(1, { ...GOOD, timersFirst: true }); // on waking, the page's own clock runs before it reads the Watch's news
    await s.startTimedOnPhone(INTERVALS);
    await s.advance(8000);
    await s.lock();
    await s.advance(1000);
    s.freeze();
    await s.watchTap('pause');
    await s.advance(5 * 60_000);
    await s.unlock();
    await s.advance(2000);
    // Its own clock says finished for the moment before the Watch's pause is read. Only what stays is held here:
    // the end time, which the server would keep.
    expect(page.play.run, report(s)).toMatchObject({ status: 'playing', pausedAt: expect.any(Number) });
    expect(s.pageView().place.run.endedAt, report(s)).toBeUndefined();
  });

  // Nate, 2026-12-29: the Watch saved the plan's numbers, and the review's went with the run.
  it('numbers changed in the iPhone’s review, then Save on the Watch: what is saved is what the review shows', async () => {
    const s = await world(1, GOOD);
    await s.startTimedOnPhone();
    await s.advance(40_000); // the warm-up ran out at 30, and the push-ups wait
    await s.watchTap('main');
    await s.advance(1000);
    await s.watchTap('finish');
    await s.advance(1500);
    expect(page.play.run, report(s)).toMatchObject({ status: 'review' });
    const key = s.pageView().place.run.key;
    await s.phoneTap('change the review', (app, play) => play.replace((run) => editRows(editRows(run, PERSON, [1], { weight: 25, reps: 12 }), PERSON, [0], { ticked: false })));
    await s.advance(1500);
    expect(await s.watchTap('save'), report(s)).toBe(true);
    await s.advance(3000);
    expect(s.taken.get(`review-${key}-1`), report(s)).toMatchObject({ weight: 25, reps: 12 });
    expect(s.taken.has(`review-${key}-0`), report(s)).toBe(false);
    expect(page.play.run, report(s)).toBeNull();
  });

  // Nate, 2026-12-29: the iPhone shows the workout's card after a finish on the Watch, "or when Huddle is next
  // opened". The card is read before the workout is ended here, so the End waits a moment, and native keeps the
  // finish until then (WatchFinish.jsx). The card's own numbers are in WatchFinish.test.jsx: this page's sets are
  // stood in for here.
  it('finished on the Watch with the iPhone locked: the workout ends on the iPhone once, with the Watch’s time, when Huddle is next opened', async () => {
    const s = await world(1, GOOD);
    await s.advance(3000);
    await s.lock();
    s.freeze();
    await s.watchTap('start', { routine: SELF_PACED.id });
    await s.advance(5000);
    await s.watchTap('log');
    await s.advance(60_000);
    const at = s.now;
    await s.watchTap('finish');
    await s.advance(20_000);
    expect(hooks.ended, report(s)).toEqual([]);
    const held = () => s.swift.one({ op: 'show', login: '1:2' }).finished.length;
    expect(held(), report(s)).toBe(1);

    await s.unlock();
    await s.advance(5000);
    expect(hooks.ended.map((e) => Date.parse(e.endedAt)), report(s)).toEqual([at]);
    expect(held(), report(s)).toBe(0);
    await s.lock();
    await s.unlock(); // read again: nothing ends twice
    await s.advance(5000);
    expect(hooks.ended, report(s)).toHaveLength(1);
    await s.checkSettled();
    expect(s.problems, report(s)).toEqual([]);
  });

  it.fails('two touches on Start at a rest that waits, a fifth of a second apart: the step after it is still to do', async () => {
    const s = await world(1, GOOD);
    await s.startTimedOnPhone();
    await s.advance(6000);
    const until = async (kind) => {
      for (let i = 0; i < 400 && s.watchView().timed.kind !== kind; i += 1) await s.advance(250);
    };
    await until('step');
    await s.watchTap('jump', { index: 3 }); // the last step of round one: the rest after it waits for Start
    await until('rest');
    expect(s.watchView().timed, report(s)).toMatchObject({ kind: 'rest', waits: true });
    const before = s.watchView().timed.stepsDone;
    await s.watchTap('main');
    await s.advance(200);
    await s.watchTap('main');
    expect(s.watchView().timed.now.results?.['4'], report(s)).toBeUndefined();
    expect(s.watchView().timed.stepsDone, report(s)).toBe(before);
  });

  it('a tap on the step that is playing, in the Watch’s list, out of reach: the iPhone’s later tap still reaches it', async () => {
    const s = await world(1, GOOD);
    await s.startTimedOnPhone();
    await s.advance(4000);
    s.setReachable(false);
    await s.phoneTap('pause', (app, play) => play.togglePause());
    await s.advance(3000);
    await s.watchTap('jump', { index: 0 }); // "Now": nothing changes
    await s.advance(3000);
    await s.checkSettled();
    clean(s);
  });
});

export { hooks, PERSON, T0 };

// The Lock Screen card after a tap on the Watch, with the page frozen: the iPhone's native code sets the tap's
// times on the card the page left for that part of the routine (WatchCard.swift). Held here to the card the page
// itself writes once it has taken the same tap, and to every change it would make after it by the clock.
describe.skipIf(!SIM)('the Lock Screen card after a tap on the Watch, the iPhone locked', () => {
  const asPage = (run, state) => {
    const taken = withWatchState(run, PERSON, state);
    const time = (card) => (card.kind === 'review' ? { ...card, detail: `${taken.status === 'review' ? 'Ended' : 'Finished'} ${CARD_TIME} \u00b7 not saved yet` } : card);
    return [time(routineContent(taken)), ...routineCardsAhead(taken).map(({ at, content }) => ({ ...time(content), at }))];
  };
  let checked = 0;
  const rounded = (cards) => cards?.map((card) => (card.progress == null ? card : { ...card, progress: Math.round(card.progress * 1e6) / 1e6 }));

  it.each(seeds)('seed %i: it says what the page says once it has taken the same tap', async (seed) => {
    const s = await world(seed, GOOD);
    const r = rng(seed * 7919);
    const routine = seed % 2 ? INTERVALS : TIMED;
    await s.startTimedOnPhone(routine);
    await s.advance(2000 + r.int(20_000));
    if (r.chance(0.3)) await s.phoneTap('pause', (app, play) => play.togglePause());
    if (r.chance(0.3)) await s.phoneTap('+30', (app, play) => play.addTime());
    await s.advance(1500);
    await s.lock();
    await s.advance(1000);
    s.freeze();
    const run = page.play.run;
    const cards = JSON.stringify(routineCards(run));
    for (let i = 0; i < 12; i += 1) {
      const tap = r.pick(['pause', 'pause', 'main', 'main', 'jump', i > 8 ? 'finish' : 'main']);
      const did = await s.watchTap(tap, tap === 'jump' ? { index: r.int(routine.exercises.length) } : {});
      await s.advance(r.chance(0.3) ? 200 + r.int(800) : 2000 + r.int(40_000));
      const state = s.watchView().timed?.stored;
      // A tap that changed nothing is not sent (WatchWorkout.play), so the iPhone never hears of it.
      if (!did || !state || state.lastActionAt <= run.lastActionAt) continue;
      checked += 1;
      const said = s.swift.one({ op: 'card', cards, state });
      expect(rounded(said), `${report(s)}\nafter ${tap}: ${JSON.stringify(state)}`).toEqual(rounded(JSON.parse(JSON.stringify(asPage(run, state)))));
    }
    clean(s);
  });

  it('checked a card after most of those taps', () => {
    expect(checked).toBeGreaterThan(seeds.length * 4);
  });

  it('a tap from before the iPhone’s own last one, or for a part it never named, changes nothing', async () => {
    const s = await world(1, GOOD);
    await s.startTimedOnPhone(INTERVALS);
    await s.advance(3000);
    const run = page.play.run;
    const cards = JSON.stringify(routineCards(run));
    const state = { seg: run.seg, segStartedAt: run.segStartedAt, extra: 0, startedAt: run.startedAt, pausedMs: 0, over: false, results: {}, undone: {} };
    expect(s.swift.one({ op: 'card', cards, state: { ...state, lastActionAt: run.lastActionAt - 1, pausedAt: run.lastActionAt - 1 } })).toBeNull();
    expect(s.swift.one({ op: 'card', cards, state: { ...state, lastActionAt: run.lastActionAt + 1000, seg: 99 } })).toBeNull();
    expect(s.swift.one({ op: 'card', cards: '', state: { ...state, lastActionAt: run.lastActionAt + 1000 } })).toBeNull();
    expect(s.swift.one({ op: 'card', cards, state: { ...state, lastActionAt: run.lastActionAt + 1000, pausedAt: run.lastActionAt + 1000 } })).toHaveLength(1);
    clean(s);
  });

  it('nobody but the one person whose Watch can move the routine gets these cards', () => {
    const run = { status: 'playing', people: [{ personId: 7, runKey: 'a', to: null }, { personId: 8, runKey: 'b', to: null }] };
    expect(routineCards(run)).toBeNull();
    expect(routineCards({ ...run, people: run.people.slice(0, 1) }, { following: true })).toBeNull();
    expect(routineCards(null)).toBeNull();
  });
});
