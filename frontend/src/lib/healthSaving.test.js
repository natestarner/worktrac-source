import { beforeEach, expect, it } from 'vitest';
import { chooseHealthPerson, noteInHealth, readHealthSaving, workoutsForHealth } from './healthSaving';

const NOW = Date.parse('2027-01-10T12:00:00Z');
const MIN = 60_000;
const DAY = 24 * 60 * MIN;
const LOGIN = '1:2';
const session = (id, startMin, endMin, over) => ({
  id, manual: false, startedAt: new Date(NOW + startMin * MIN).toISOString(),
  endedAt: endMin == null ? null : new Date(NOW + endMin * MIN).toISOString(), ...over,
});
const due = (history, now = NOW + 60 * MIN) => workoutsForHealth(readHealthSaving(LOGIN), history, now).map((w) => w.sessionId);

beforeEach(() => {
  localStorage.clear();
  chooseHealthPerson(LOGIN, 7, NOW);
});

it('saves workouts that end after it was turned on, oldest first', () => {
  expect(due([session(3, 20, 50), session(2, -30, 10), session(1, -90, -30)])).toEqual([2, 3]);
});

it('leaves out one still going, one added by hand, one under a minute and an old one', () => {
  expect(due([session(1, 1, null), session(2, 1, 30, { manual: true }), session(3, 1, 1.5)])).toEqual([]);
  expect(due([session(4, 1, 30)], NOW + 40 * DAY)).toEqual([]);
});

it('saves each once, and again only when its time changes', () => {
  const [workout] = workoutsForHealth(readHealthSaving(LOGIN), [session(1, 1, 30)], NOW + 60 * MIN);
  noteInHealth(LOGIN, workout, 'saved', NOW);
  expect(due([session(1, 1, 30)])).toEqual([]);
  expect(due([session(1, 1, 45)])).toEqual([1]);
  // Moved to before it was turned on: still the same workout in Health.
  expect(due([session(1, -90, -60)])).toEqual([1]);
});

it("never saves one the Watch has, whatever happens to its time", () => {
  const [workout] = workoutsForHealth(readHealthSaving(LOGIN), [session(1, 1, 30)], NOW + 60 * MIN);
  noteInHealth(LOGIN, workout, 'onWatch', NOW);
  expect(due([session(1, 1, 45)])).toEqual([]);
});

it('is kept per sign-in, remembers what it saved when turned off and on, and forgets old ones', () => {
  noteInHealth(LOGIN, { sessionId: 1, from: NOW, to: NOW + MIN }, 'saved', NOW);
  chooseHealthPerson(LOGIN, null, NOW);
  expect(readHealthSaving(LOGIN)).toMatchObject({ personId: null, done: { 1: {} } });
  expect(readHealthSaving('1:3').personId).toBeNull();
  noteInHealth(LOGIN, { sessionId: 2, from: NOW, to: NOW + 70 * DAY }, 'saved', NOW + 70 * DAY);
  expect(Object.keys(readHealthSaving(LOGIN).done)).toEqual(['2']);
});

it('reads as off when what is stored is unreadable', () => {
  localStorage.setItem('worktrac-health:1:2', '{');
  expect(readHealthSaving(LOGIN).personId).toBeNull();
});
