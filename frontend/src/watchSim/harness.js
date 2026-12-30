// The real page (SimPage.jsx: AppState, the timed player, WatchSync) wired to the real Watch rules (world.js),
// with the link between them simulated. See world.js for what is real and what isn't.
import { createElement } from 'react';
import { act, render } from '@testing-library/react';
import { vi } from 'vitest';
import SimPage from './SimPage';
import { queryClient } from '../lib/queryClient';
import { queryKeys } from '../api/queryKeys';
import { buildPlaySteps } from '../components/timed/playSteps';
import { catchUp } from '../utils/timedPlay';
import { EXERCISES, INTERVALS, LOGIN, PERSON, ROUTINES, SELF_PACED, Swift, T0, TIMED, rng } from './world';

export { EXERCISES, INTERVALS, ROUTINES, SELF_PACED, T0, TIMED };

const exerciseOf = (id) => EXERCISES.find((e) => String(e.id) === String(id));

// What the page's own screens would have done to it, kept where a test can reach it.
export const page = { app: null, play: null };
const SLICE_MS = 50;

// A workout ended after this set takes it off the page's list of today's.
const endedSince = (sim, at) => sim.hooks.ended.some((e) => Date.parse(e.endedAt) >= at);

/** One simulated session. `hooks` are the mocks the test file set up (vi.mock has to live there). */
export class Sim {
  constructor(seed, hooks, options = {}) {
    this.seed = seed;
    this.rand = rng(seed);
    this.hooks = hooks;
    this.options = { delay: [40, 2500], duplicate: 0.15, ...options };
    this.swift = new Swift();
    this.now = T0;
    this.trace = [];
    this.problems = [];
    this.wire = []; // Watch to iPhone: { at, item, receipt, reply }
    this.replies = []; // iPhone to Watch: { at, receipt }
    this.context = null; // iPhone to Watch, the latest only: { at, context }
    this.plan = null;
    this.visible = true;
    this.awake = true;
    this.reachable = true;
    this.pending = false; // native has something the frozen page hasn't read
    this.queuedTransfers = new Set();
    this.entries = []; // the page's list of today's sets
    this.taken = new Map(); // sets the page took from the Watch, by key
    this.own = { watch: { at: 0 }, phone: { at: 0 } }; // each side's last own move in a self-paced routine
    this.swapped = { watch: {}, phone: {} }; // and its last swap at each step: { at, exerciseId }
    this.watchSets = new Map(); // every set logged on the Watch, by key: whether it was taken back
    this.taps = { watch: 0, phone: 0 }; // each side's last tap in a timed one
    this.seen = { watch: null, phone: null };
    this.cards = []; // each card the iPhone showed after a finish on the Watch
    this.opened = []; // each time the iPhone opened Huddle on the Watch: whether the plan it had sent held the workout
  }

  note(text) {
    this.trace.push(`${String(this.now - T0).padStart(7)}  ${text}`);
  }

  problem(text) {
    this.problems.push(`${this.now - T0}: ${text}`);
    this.note(`!! ${text}`);
  }

  // MARK: Starting

  async mount() {
    vi.useFakeTimers({ now: T0 });
    localStorage.clear();
    queryClient.clear();
    queryClient.setQueryData(queryKeys.routines(PERSON), ROUTINES);
    queryClient.setQueryData(queryKeys.exercises(), EXERCISES);
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => (this.visible ? 'visible' : 'hidden') });
    const { hooks } = this;
    hooks.sim = this;
    hooks.entries = () => this.entries;
    hooks.session = () => (this.entries.length ? { id: null, startedAt: new Date(T0).toISOString() } : null);
    this.view = render(createElement(SimPage, { into: page }));
    await act(async () => {});
    await act(async () => page.app.selectPerson(PERSON));
    await this.pageReads(); // as listenForWatch does at once
    await this.advance(1000);
    await this.settle();
  }

  unmount() {
    this.view?.unmount();
    vi.useRealTimers();
  }

  // MARK: Time, and what arrives with it

  // In slices, so that whatever the page does on a timer happens at its own time, not at the end of a wait.
  async to(time) {
    while (this.now < time) {
      const by = Math.min(SLICE_MS, time - this.now);
      if (this.awake) await act(async () => vi.advanceTimersByTime(by));
      else vi.setSystemTime(this.now + by);
      this.now += by;
    }
  }

  /** Moves on, delivering each thing at its own moment. */
  async advance(ms) {
    const end = this.now + ms;
    while (this.now < end) {
      await this.to(Math.min(end, this.now + SLICE_MS));
      if (this.due()) await this.deliver();
    }
    this.check('time');
  }

  due() {
    return this.wire.some((m) => m.at <= this.now) || this.replies.some((r) => r.at <= this.now) || (this.context && this.context.at <= this.now);
  }

  delay() {
    const [least, most] = this.options.delay;
    return least + this.rand.int(most - least);
  }

  async deliver() {
    for (const reply of this.replies.filter((r) => r.at <= this.now)) {
      this.replies = this.replies.filter((r) => r !== reply);
      this.swift.one({ op: 'confirm', receipts: [reply.receipt] });
    }
    const arrived = this.wire.filter((m) => m.at <= this.now).sort((a, b) => a.at - b.at);
    this.wire = this.wire.filter((m) => m.at > this.now);
    for (const message of arrived) {
      const fresh = this.swift.one({ op: 'receive', item: message.item });
      this.note(`iPhone has ${message.receipt}${fresh ? '' : ' (again)'}${message.reply ? '' : ' by transfer'}`);
      if (message.reply) this.replies.push({ at: this.now + this.delay(), receipt: message.receipt });
      if (!fresh) continue;
      this.hooks.onItem?.(message.item, this);
      this.tellWatch();
      await this.changed();
    }
    if (this.context && this.context.at <= this.now) {
      const { context } = this.context;
      this.context = null;
      const before = this.watchView();
      this.swift.one({ op: 'take', plan: context.plan, login: context.login, held: context.held, unsaved: context.unsaved, have: context.have, now: this.now });
      this.note(`Watch has the plan of ${context.plan ? context.plan.at - T0 : 'nobody'} (held ${context.held.length})`);
      this.checkWatchFollowed(before, context);
      this.watchSends();
    }
    this.check('delivery');
  }

  /** WatchLink.tellWatch: the latest of everything, replacing what was on its way. */
  tellWatch() {
    const said = this.swift.one({ op: 'context', login: LOGIN });
    const context = { ...said, plan: this.plan, login: this.plan ? LOGIN : null };
    if (!this.plan) Object.assign(context, { held: [], unsaved: [] });
    this.context = { at: this.reachable ? this.now + this.delay() : Infinity, context };
  }

  /** PhoneLink.sendWaiting: everything not confirmed, again. */
  watchSends() {
    for (const { receipt, item } of this.swift.one({ op: 'outbox' })) {
      if (this.reachable) {
        const copies = this.rand.chance(this.options.duplicate) ? 2 : 1;
        for (let i = 0; i < copies; i += 1) this.wire.push({ at: this.now + this.delay(), item, receipt, reply: true });
      } else if (!this.queuedTransfers.has(receipt)) {
        this.queuedTransfers.add(receipt);
        this.wire.push({ at: Infinity, item, receipt, reply: false });
      }
    }
  }

  setReachable(on) {
    if (this.reachable === on) return;
    this.reachable = on;
    this.note(on ? 'Watch back in reach' : 'Watch out of reach');
    if (!on) return;
    // What iOS and watchOS kept for later comes now, each in its own time.
    for (const message of this.wire) if (message.at === Infinity) message.at = this.now + this.delay();
    if (this.context?.at === Infinity) this.context.at = this.now + this.delay();
    this.watchSends();
  }

  // MARK: The page

  /** Native says something changed. A frozen page hears of it when it next runs. */
  async changed() {
    if (this.awake) await this.pageReads();
    else this.pending = true;
  }

  async pageReads() {
    this.pending = false;
    const held = { ...this.swift.one({ op: 'show', login: LOGIN }), login: LOGIN, installed: true };
    const before = this.pageView();
    await act(async () => this.hooks.native.onChange(held));
    this.checkPageFollowed(before, held);
  }

  onPublish({ plan }) {
    this.plan = plan;
    this.note(`page publishes (index ${plan.people[0]?.active?.index ?? '-'}, timed ${plan.people[0]?.active?.timed?.state.lastActionAt - T0 || '-'})`);
    this.tellWatch();
  }

  /** The iPhone opens Huddle on the Watch for a workout started there. The plan that says which must have gone first. */
  onOpen() {
    const person = this.plan?.people[0];
    const held = !!(person?.active || person?.workout);
    this.opened.push(held);
    this.note(`iPhone opens Huddle on the Watch (${held ? 'the plan sent holds the workout' : 'NO workout in the plan sent'})`);
    if (!held) this.problem('the iPhone opened Huddle on the Watch before it sent the plan that holds the workout: the Watch shows its list of routines');
  }

  /** The card the iPhone shows after a workout that was finished on the Watch. */
  onCard(sheet) {
    this.cards.push(sheet);
    this.note(`iPhone shows the workout's card (${sheet?.done?.tiles?.map((t) => `${t.value} ${t.label}`).join(', ')})`);
  }

  onForget(keys) {
    this.swift.one({ op: 'forget', keys });
    this.tellWatch();
  }

  async lock() {
    if (!this.visible) return;
    this.visible = false;
    this.note('iPhone locked');
    await act(async () => document.dispatchEvent(new Event('visibilitychange')));
  }

  freeze() {
    if (!this.awake || this.visible) return;
    this.awake = false;
    this.note('page frozen');
  }

  /** The page runs again. Its timers and the news from native come in either order. */
  async wake() {
    if (this.awake) return;
    this.awake = true;
    this.note('page runs');
    const timersFirst = this.options.timersFirst ?? this.rand.chance(0.5);
    if (timersFirst) await this.to(this.now + 300);
    if (this.pending) await this.pageReads();
    if (!timersFirst) await this.to(this.now + 300);
  }

  async unlock() {
    if (this.visible) return;
    await this.wake();
    this.visible = true;
    this.note('iPhone unlocked');
    await act(async () => document.dispatchEvent(new Event('visibilitychange')));
    await this.pageReads(); // didBecomeActive
  }

  // MARK: Taps

  watchView() {
    return this.swift.one({ op: 'view', person: PERSON, now: this.now });
  }

  pageView() {
    const place = page.app?.routinePlacesByPerson?.[PERSON] ?? null;
    const run = page.play?.run ?? null;
    return { place, run, rest: page.app?.restTimersByPerson?.[PERSON] ?? null };
  }

  async watchTap(what, more = {}) {
    const before = this.watchView();
    const said = this.swift.one({ op: 'tap', what, person: PERSON, now: this.now, ...more });
    if (said !== 'ok' && said !== 'finished') return false;
    const after = this.watchView();
    this.note(`WATCH ${what}${more.index != null ? ` ${more.index}` : ''}${more.exercise != null ? ` to ${more.exercise}` : ''}: index ${before.index ?? '-'} > ${after.index ?? '-'}${after.timed ? `, seg ${after.timed.now.seg}${after.timed.now.pausedAt != null ? ' paused' : ''}` : ''}`);
    if (after.runKey !== before.runKey || after.index !== before.index) this.own.watch = { at: this.now, index: after.index, runKey: after.runKey };
    if (after.runKey !== before.runKey) this.swapped = { watch: {}, phone: {} };
    if (what === 'swap' && after.step?.exerciseId !== before.step?.exerciseId) this.swapped.watch[after.index] = { at: this.now, exerciseId: after.step.exerciseId };
    for (const set of this.swift.one({ op: 'sets' })) this.watchSets.set(set.key, { undone: set.undone === true, at: set.loggedAt });
    if (after.timed) this.taps.watch = after.timed.stored.lastActionAt;
    this.watchSends();
    this.check('watch tap');
    return true;
  }

  /** A tap on the iPhone, which has to be unlocked for it. */
  async phoneTap(what, act_) {
    if (!this.visible || !this.awake) return false;
    const before = this.pageView();
    await act(async () => act_(page.app, page.play));
    const after = this.pageView();
    this.note(`PHONE ${what}: index ${before.place?.index ?? '-'} > ${after.place?.index ?? '-'}${after.run ? `, seg ${after.run.seg}${after.run.pausedAt != null ? ' paused' : ''}` : ''}`);
    if (after.place?.run?.key !== before.place?.run?.key || after.place?.index !== before.place?.index) {
      this.own.phone = { at: this.now, index: after.place?.index, runKey: after.place?.run?.key };
    }
    if (after.place?.run?.key !== before.place?.run?.key) this.swapped = { watch: {}, phone: {} };
    for (const [index, swap] of Object.entries(after.place?.swaps ?? {})) {
      if (swap.at !== before.place?.swaps?.[index]?.at) this.swapped.phone[index] = { at: swap.at, exerciseId: swap.exerciseId };
    }
    if (after.run && after.run.lastActionAt !== before.run?.lastActionAt) this.taps.phone = after.run.lastActionAt;
    this.check('phone tap');
    return true;
  }

  phoneLogs() {
    return this.phoneTap('log set', (app) => {
      const place = app.routinePlacesByPerson?.[PERSON];
      if (!place) return;
      const routine = ROUTINES.find((r) => r.id === place.run.routineId);
      const step = routine.exercises[place.index];
      const exerciseId = place.swaps?.[place.index]?.exerciseId ?? step.exerciseId;
      const id = `optimistic-phone-${this.now}`;
      app.recordRoutineStepLogged(place.index, { id, stepId: step.id, exerciseId });
      this.addEntry(exerciseId, { id, weight: 50, reps: 8, durationSeconds: null, loggedAt: new Date(this.now).toISOString(), optimistic: true });
      app.setRestTimer({ personId: PERSON, startedAt: this.now, targetSeconds: 90 });
    });
  }

  addEntry(exerciseId, set) {
    const entry = this.entries.find((e) => e.exerciseId === exerciseId);
    this.entries = entry
      ? this.entries.map((e) => (e === entry ? { ...e, sets: [...e.sets, set] } : e))
      : [...this.entries, { exerciseId, sets: [set] }];
    this.hooks.entriesChanged?.();
  }

  removeEntry(id) {
    this.entries = this.entries.map((e) => ({ ...e, sets: e.sets.filter((s) => s.id !== id) })).filter((e) => e.sets.length);
    this.hooks.entriesChanged?.();
  }

  /** takeWatchSets, as far as this page's own list goes: the queue and the server are not simulated. */
  takeSets(sets) {
    for (const set of sets) {
      const id = `optimistic-${set.key}`;
      const had = this.taken.get(set.key);
      this.taken.set(set.key, { ...set, times: (had?.times ?? 0) + (had && had.undone === set.undone ? 0 : 1) });
      const listed = this.entries.some((e) => e.sets.some((s) => s.id === id));
      if (set.undone && listed) this.removeEntry(id);
      if (!set.undone && !listed) {
        this.addEntry(set.exerciseId, { id, weight: set.weight, reps: set.reps, durationSeconds: set.durationSeconds ?? null, loggedAt: new Date(set.loggedAt).toISOString(), optimistic: true });
      }
    }
    return sets.map((s) => s.key);
  }

  startTimedOnPhone(routine = TIMED) {
    return this.phoneTap('start timed', (app, play) => {
      play.start({ routine, steps: buildPlaySteps(routine, [PERSON], () => [routine], exerciseOf), people: [{ personId: PERSON, freshWorkout: true }], activePersonId: PERSON });
    });
  }

  startSelfPacedOnPhone() {
    return this.phoneTap('start routine', (app) => app.startRoutine(SELF_PACED.id, { routineName: SELF_PACED.name, freshWorkout: true }));
  }

  // MARK: What must hold

  /** After the Watch took a plan: it may only have gone where the iPhone went after its own last move. */
  checkWatchFollowed(before, context) {
    const after = this.watchView();
    if (before.timed && after.timed && before.runKey === after.runKey && after.timed.stored.lastActionAt < before.timed.stored.lastActionAt) {
      this.problem(`the Watch's timed routine went back to a tap of ${after.timed.stored.lastActionAt - T0} from one of ${before.timed.stored.lastActionAt - T0}`);
    }
    if (before.runKey && before.runKey === after.runKey && !after.timed) {
      const moved = before.index !== after.index, swapped = JSON.stringify(before.swaps) !== JSON.stringify(after.swaps);
      const phoneSince = this.own.phone.runKey === after.runKey && this.own.phone.at > this.own.watch.at;
      if (moved && !phoneSince) this.problem(`the Watch went from step ${before.index} to ${after.index} on a plan, with nothing done on the iPhone since its own move at ${this.own.watch.at - T0} (plan of ${context.plan?.at - T0})`);
      const shown = (v) => v.step?.exerciseId;
      const swapSince = (this.swapped.phone[after.index]?.at ?? 0) > (this.swapped.watch[after.index]?.at ?? 0);
      if (!moved && swapped && shown(before) !== shown(after) && !swapSince) this.problem(`the Watch's exercise at step ${after.index} changed from ${shown(before)} to ${shown(after)} on a plan, with no swap on the iPhone since its own`);
    }
    if (before.training && !after.training && this.hooks.endedOnPhone?.() !== true && !this.endedBy) {
      this.problem('the Watch dropped a workout nobody ended');
    }
  }

  /** After the page took what the Watch said: the same, the other way round. */
  checkPageFollowed(before) {
    const after = this.pageView();
    if (before.run && after.run && before.run.key === after.run.key && after.run.lastActionAt < before.run.lastActionAt) {
      this.problem(`the iPhone's timed routine went back to a tap of ${after.run.lastActionAt - T0} from one of ${before.run.lastActionAt - T0}`);
    }
    if (before.place && after.place && before.place.run.key === after.place.run.key && !after.run) {
      const watchSince = this.own.watch.runKey === after.place.run.key && this.own.watch.at > this.own.phone.at;
      if (before.place.index !== after.place.index && !watchSince) {
        this.problem(`the iPhone went from step ${before.place.index} to ${after.place.index} on the Watch's word, with nothing done on the Watch since its own move at ${this.own.phone.at - T0}`);
      }
    }
  }

  check(when) {
    const run = page.play?.run;
    if (run && this.seen.phone?.key === run.key && run.lastActionAt < this.seen.phone.lastActionAt) {
      this.problem(`the iPhone's timed routine went back in time (${when})`);
    }
    this.seen.phone = run ? { key: run.key, lastActionAt: run.lastActionAt } : null;
  }

  /** Everything delivered, the iPhone open, and time for both to say all they have to. */
  async settle() {
    this.setReachable(true);
    await this.unlock();
    for (let i = 0; i < 12; i += 1) {
      await this.advance(2500);
      if (!this.wire.length && !this.replies.length && !this.context && this.swift.one({ op: 'outbox' }).length === 0) break;
    }
    await this.advance(3000);
  }

  /** Every set logged on the Watch is on the iPhone once, and none that was taken back. */
  checkSets() {
    for (const [key, set] of this.watchSets) {
      const listed = this.entries.some((e) => e.sets.some((s) => s.id === `optimistic-${key}`));
      if (endedSince(this, set.at)) continue;
      if (set.undone && listed) this.problem(`a set taken back on the Watch is on the iPhone (${key.slice(0, 8)})`);
      if (!set.undone && !listed) this.problem(`a set logged on the Watch is not on the iPhone (${key.slice(0, 8)})`);
    }
  }

  /** Both sides in the same place, and that place the one of the last tap. */
  async checkSettled() {
    await this.settle();
    this.checkSets();
    const watch = this.watchView();
    const { place, run } = this.pageView();
    this.note(`settled: Watch ${JSON.stringify({ index: watch.index, logged: watch.logged, swaps: watch.swaps, training: watch.training })} iPhone ${JSON.stringify(place && { index: place.index, logged: place.loggedSteps, swaps: place.swaps })}`);
    if (this.swift.one({ op: 'outbox' }).length) this.problem('the Watch still has something the iPhone never confirmed');
    if (!!place !== !!watch.runKey) return this.problem(`a routine is running on ${place ? 'the iPhone' : 'the Watch'} only`);
    if (!place) return undefined;
    if (place.run.key !== watch.runKey) return this.problem('the two are in different runs');
    const playsHere = run?.status === 'playing', playsThere = !!watch.timed && watch.timed.kind !== 'over';
    if (run && playsHere !== playsThere) {
      this.problem(`the timed routine is ${run.status} on the iPhone and ${watch.timed?.kind ?? 'not there'} on the Watch`);
    }
    if (run && watch.timed) {
      const mine = catchUp(run, this.now), theirs = watch.timed.now;
      const a = { seg: mine.seg, segStartedAt: mine.segStartedAt, pausedAt: mine.pausedAt ?? null, over: mine.status !== 'playing' };
      const b = { seg: theirs.seg, segStartedAt: theirs.segStartedAt, pausedAt: theirs.pausedAt ?? null, over: theirs.over };
      if (!a.over && JSON.stringify(a) !== JSON.stringify(b)) this.problem(`timed routine differs: iPhone ${JSON.stringify(a)} Watch ${JSON.stringify(b)}`);
      const last = Math.max(this.taps.watch, this.taps.phone);
      if (mine.lastActionAt !== last) this.problem(`the last tap was at ${last - T0}, but both hold one of ${mine.lastActionAt - T0}`);
      return undefined;
    }
    if (place.index !== watch.index) this.problem(`step differs: iPhone ${place.index}, Watch ${watch.index}`);
    const last = this.own.watch.at >= this.own.phone.at ? this.own.watch : this.own.phone;
    if (last.runKey === place.run.key && last.index != null && place.index !== last.index) {
      this.problem(`the last move, at ${last.at - T0}, went to step ${last.index}, but the iPhone is at ${place.index}`);
    }
    const logged = [...place.loggedSteps].sort();
    if (JSON.stringify(logged) !== JSON.stringify(watch.logged)) this.problem(`steps done differ: iPhone ${JSON.stringify(logged)}, Watch ${JSON.stringify(watch.logged)}`);
    const routine = ROUTINES.find((r) => r.id === place.run.routineId);
    const doing = routine.exercises.map((step, i) => place.swaps?.[i]?.exerciseId ?? step.exerciseId);
    routine.exercises.forEach((step, i) => {
      const mine = this.swapped.phone[i], theirs = this.swapped.watch[i];
      const last = (theirs?.at ?? 0) > (mine?.at ?? 0) ? theirs : mine;
      if (last && doing[i] !== last.exerciseId) this.problem(`the last swap at step ${i}, at ${last.at - T0}, was to exercise ${last.exerciseId}, but the iPhone has ${doing[i]}`);
    });
    const watchDoing = watch.rows.filter((r) => r.index != null).map((r) => r.exerciseId);
    if (JSON.stringify(doing) !== JSON.stringify(watchDoing)) this.problem(`exercises differ: iPhone ${JSON.stringify(doing)}, Watch ${JSON.stringify(watchDoing)}`);
    // Sets at each step, where a step says how many it wants.
    routine.exercises.forEach((step, i) => {
      if (!step.targetSetCount) return;
      const here = (place.sets ?? []).filter((s) => s.stepId === step.id).length;
      const there = watch.rows.find((r) => r.index === i)?.sets;
      if (here !== there) this.problem(`sets at step ${i} differ: iPhone ${here}, Watch ${there}`);
    });
    const rest = this.pageView().rest?.startedAt ?? null;
    if ((watch.rest?.startedAt ?? null) !== rest && !(rest && this.now - rest >= 600_000)) {
      this.problem(`rest differs: iPhone since ${rest && rest - T0}, Watch since ${watch.rest && watch.rest.startedAt - T0}`);
    }
    return undefined;
  }
}
