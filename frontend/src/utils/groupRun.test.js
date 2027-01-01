import { describe, expect, it } from 'vitest';
import { PLAYING, REVIEW, back, catchUp, createRun, currentPeople, done, end, pause, presentAt, removePerson, skip, viewOf } from './timedPlay';
import { metaText } from '../components/timed/playText';
import {
  applySnapshot,
  followerRunFrom,
  goOwnWay,
  groupKeyOf,
  isFollowing,
  isStarterRun,
  leaveGroup,
  markAway,
  followerLines,
  followerStatusText,
  namesText,
  parseSnapshot,
  rejoinGroup,
  starterGoneNote,
  starterQuietText,
  starterSilenceMs,
  NOT_CONNECTED_MS,
  STARTER_SILENT_MS,
  snapshotOf,
  stepLogOf,
  stepNumberAt,
} from './groupRun';

const T0 = 1_000_000;
const steps = [
  { stepId: 1, exerciseId: 10, exerciseName: 'Plank', stepMode: 'countdown', durationSeconds: 30, restAfterSeconds: 0 },
  { stepId: 2, exerciseId: 11, exerciseName: 'Push-up', stepMode: 'until_done', durationSeconds: null, restAfterSeconds: 0 },
  { stepId: 3, exerciseId: 12, exerciseName: 'Squat', stepMode: 'until_done', durationSeconds: null, restAfterSeconds: 0 },
];

function starterRun() {
  return createRun({
    key: 'g1',
    routineId: 5,
    routineName: 'Circuit',
    steps,
    people: [
      { personId: 1, runKey: 'r1', groupKey: 'g1' },
      { personId: 2, runKey: 'r2', groupKey: 'g1' },
    ],
    now: T0,
  });
}

// The starter's phone is 5s ahead of the server; the follower's is 3s behind it.
const STARTER_OFFSET = -5000;
const FOLLOWER_OFFSET = 3000;
const followerNow = (starterTime) => starterTime + STARTER_OFFSET - FOLLOWER_OFFSET;

function follow(run, starterTime) {
  return followerRunFrom({
    snapshot: snapshotOf(run, STARTER_OFFSET),
    offsetMs: FOLLOWER_OFFSET,
    groupKey: 'g1',
    personId: 2,
    runKey: 'r2',
    starterName: 'Nate',
    now: followerNow(starterTime),
  });
}

describe('which phone runs the group', () => {
  it('a family run with a group key is the starter run; one built from a snapshot follows', () => {
    const run = starterRun();
    expect(groupKeyOf(run)).toBe('g1');
    expect(isStarterRun(run)).toBe(true);
    const f = follow(run, T0 + 1000);
    expect(isStarterRun(f)).toBe(false);
    expect(isFollowing(f)).toBe(true);
    expect(isFollowing(goOwnWay(f))).toBe(false);
    expect(isFollowing(leaveGroup(f))).toBe(false);
  });

  it('a solo run with no group key is neither', () => {
    const run = createRun({ key: 'r', routineId: 1, steps, people: [{ personId: 1, runKey: 'r' }], now: T0 });
    expect(groupKeyOf(run)).toBeNull();
    expect(isStarterRun(run)).toBe(false);
  });
});

describe('the follower runs the same clock as the starter', () => {
  it('sits at the same place in the routine at the same real moment, across clock skew', () => {
    const run = starterRun();
    const at = T0 + 15_000; // 5s into the 30s plank
    const f = follow(run, at);
    const starterView = viewOf(catchUp(run, at), at);
    const followerView = viewOf(f, followerNow(at));
    expect(followerView.kind).toBe(starterView.kind);
    expect(followerView.stepIndex).toBe(starterView.stepIndex);
    expect(followerView.remainingMs).toBe(starterView.remainingMs);
  });

  it('keeps going with no snapshot at all: the countdown runs out and it moves on by itself', () => {
    const run = starterRun();
    const f = follow(run, T0 + 1000);
    // 10s get-ready + 30s plank later, on the follower's own clock alone.
    const later = applySnapshot(f, snapshotOf(run, STARTER_OFFSET), FOLLOWER_OFFSET, followerNow(T0 + 41_000));
    expect(viewOf(later, followerNow(T0 + 41_000)).stepIndex).toBe(1);
    expect(later.results[0][2]).toMatchObject({ seconds: 30, skipped: false, clockTimed: true });
  });

  it('takes the starter\'s pause, and its Done, with the step\'s exact time', () => {
    let run = starterRun();
    run = pause(run, T0 + 20_000);
    let f = follow(run, T0 + 21_000);
    expect(viewOf(f, followerNow(T0 + 60_000)).paused).toBe(true);
    // Skip the plank and Done the push-ups 12s in.
    run = skip({ ...run, pausedAt: null }, T0 + 22_000);
    run = done(run, T0 + 34_000);
    f = applySnapshot(f, snapshotOf(run, STARTER_OFFSET), FOLLOWER_OFFSET, followerNow(T0 + 35_000));
    expect(f.results[0][2].skipped).toBe(true);
    expect(f.results[1][2]).toMatchObject({ seconds: 12, skipped: false });
    expect(f.results[1][2].endedAt).toBe(followerNow(T0 + 34_000));
  });

  it('goes to its review when the starter\'s run does', () => {
    let run = starterRun();
    run = end(run, T0 + 20_000);
    const f = follow(run, T0 + 21_000);
    expect(f.status).toBe(REVIEW);
    expect(f.endedAt).toBe(followerNow(T0 + 20_000));
  });

  it('stops taking snapshots once it went its own way, left, or is in its review', () => {
    const run = starterRun();
    const f = follow(run, T0 + 1000);
    const paused = snapshotOf(pause(run, T0 + 2000), STARTER_OFFSET);
    expect(applySnapshot(goOwnWay(f), paused, FOLLOWER_OFFSET, followerNow(T0 + 3000)).pausedAt).toBeNull();
    const left = leaveGroup(end(f, followerNow(T0 + 2000)));
    expect(applySnapshot(left, paused, FOLLOWER_OFFSET, followerNow(T0 + 3000))).toBe(left);
  });
});

describe('who the follower is in the run', () => {
  it('someone the starter picked keeps their run key and is there from the start', () => {
    const f = follow(starterRun(), T0 + 1000);
    expect(f.people).toHaveLength(1);
    expect(f.people[0]).toMatchObject({ personId: 2, runKey: 'r2', from: 0 });
  });

  it('someone not picked is there from the step on screen, so earlier steps are not theirs', () => {
    let run = starterRun();
    run = done(skip(run, T0 + 11_000), T0 + 20_000); // on step 3 (Squat)
    const f = followerRunFrom({
      snapshot: snapshotOf(run, 0),
      offsetMs: 0,
      groupKey: 'g1',
      personId: 9,
      runKey: 'r9',
      now: T0 + 21_000,
    });
    expect(f.people[0].from).toBe(run.seg);
    expect(f.results).toEqual({});
  });

  // The end card said 2 minutes, History 1 (TMR-F4).
  it('begins the workout of somebody added partway when they were added, and of one who joins when they do', () => {
    const run = starterRun();
    const added = { ...run, people: run.people.map((p) => (p.personId === 2 ? { ...p, startedAt: new Date(T0 + 49_000).toISOString() } : { ...p, startedAt: new Date(T0).toISOString() })) };
    const began = (r, person) => followerRunFrom({
      snapshot: snapshotOf(r, STARTER_OFFSET), offsetMs: FOLLOWER_OFFSET, groupKey: 'g1', personId: person, runKey: 'r', now: followerNow(T0 + 60_000),
    }).people[0].startedAt;
    expect(began(added, 2)).toBe(new Date(followerNow(T0 + 49_000)).toISOString());
    expect(began(run, 2)).toBe(new Date(followerNow(T0)).toISOString());
    expect(began(run, 9)).toBe(new Date(followerNow(T0 + 60_000)).toISOString());
  });

  it('keeps a set already saved from the Log page for a step', () => {
    const run = starterRun();
    let f = follow(run, T0 + 1000);
    f = { ...f, results: { 1: { 2: { set: { tempId: 't1' } } } } };
    f = applySnapshot(f, snapshotOf(run, STARTER_OFFSET), FOLLOWER_OFFSET, followerNow(T0 + 2000));
    expect(f.results[1][2].set).toEqual({ tempId: 't1' });
  });
});

describe('leaving and coming back', () => {
  it('steps missed while away count as skipped (unticked), not as done', () => {
    let run = starterRun();
    run = skip(run, T0 + 5_000); // past the get-ready: the plank, until T0+35s
    let f = follow(run, T0 + 6_000);
    // The follower leaves on the plank, 2s in: a skip.
    f = leaveGroup(end(f, followerNow(T0 + 7_000)));
    // Meanwhile the starter's plank runs out and they do the push-ups.
    run = done(run, T0 + 45_000);
    f = rejoinGroup(f);
    f = applySnapshot(f, snapshotOf(run, STARTER_OFFSET), FOLLOWER_OFFSET, followerNow(T0 + 46_000));
    expect(f.status).toBe(PLAYING);
    expect(f.results[0][2].skipped).toBe(true); // its own leave, kept
    expect(f.results[1]).toBeUndefined(); // the push-ups it missed
    expect(viewOf(f, followerNow(T0 + 46_000)).stepIndex).toBe(2);
  });
});

describe('the starter goes Back to a step the follower already did (Duet, Dec 17)', () => {
  // The plank runs out at +35s, the push-ups are done at +60s (25s), then the starter taps Back.
  function starterBackOnPushUps() {
    let run = skip(starterRun(), T0 + 5_000);
    run = done(run, T0 + 60_000);
    return back(run, T0 + 61_000);
  }

  it('the follower that leaves during the redo keeps the push-ups it did, not "skipped"', () => {
    let f = follow(skip(starterRun(), T0 + 5_000), T0 + 6_000);
    const run = starterBackOnPushUps();
    f = applySnapshot(f, snapshotOf(run, STARTER_OFFSET), FOLLOWER_OFFSET, followerNow(T0 + 61_500));
    expect(viewOf(f, followerNow(T0 + 61_500)).stepIndex).toBe(1);
    expect(f.results[1]).toBeUndefined();
    f = leaveGroup(end(f, followerNow(T0 + 62_000)));
    expect(f.results[1][2]).toMatchObject({ seconds: 25, skipped: false });
  });

  it('carries what Back set aside in the snapshot, in server time', () => {
    const snap = snapshotOf(starterBackOnPushUps(), STARTER_OFFSET);
    expect(snap.log[1]).toBeUndefined();
    expect(snap.undone[1]).toMatchObject({ seconds: 25, skipped: false, endedAt: T0 + 60_000 + STARTER_OFFSET });
  });

  it('a follower that joined after the step never gets it', () => {
    const run = starterBackOnPushUps();
    const f = followerRunFrom({
      snapshot: snapshotOf(run, STARTER_OFFSET),
      offsetMs: FOLLOWER_OFFSET,
      groupKey: 'g1',
      personId: 9,
      runKey: 'r9',
      now: followerNow(T0 + 61_500),
    });
    // Joined on the push-ups (the step on screen), so they are there for the redo only.
    const left = end(leaveGroup(f), followerNow(T0 + 62_000));
    expect(left.results[1]?.[9]).toMatchObject({ skipped: true });
  });
});

describe('the starter\'s phone and people on their own phones', () => {
  it('away people stay present (the log stays whole) but leave the lanes', () => {
    const run = markAway(starterRun(), [2]);
    expect(currentPeople(run)).toEqual([1]);
    expect(presentAt(run, 1)).toEqual([1, 2]);
    expect(markAway(run, [2])).toBe(run);
  });

  it('keeps the log even when everyone is on their own phone', () => {
    let run = markAway(starterRun(), [1, 2]);
    run = skip(run, T0 + 11_000); // the plank is skipped
    run = done(run, T0 + 30_000); // the push-ups took 19s
    expect(currentPeople(run)).toEqual([]);
    expect(stepLogOf(run)[0]).toMatchObject({ skipped: true });
    expect(stepLogOf(run)[1]).toMatchObject({ seconds: 19, skipped: false });
  });

  it('numbers steps for "Step 3", and the get-ready has none', () => {
    const run = starterRun();
    expect(stepNumberAt(run, 0)).toBeNull();
    expect(stepNumberAt(run, 1)).toBe(1);
    expect(stepNumberAt(run, 3)).toBe(3);
  });
});

describe('parseSnapshot', () => {
  it('reads a snapshot string and refuses anything else', () => {
    const snap = snapshotOf(starterRun(), 0);
    expect(parseSnapshot(JSON.stringify(snap))).toEqual(snap);
    expect(parseSnapshot('{}')).toBeNull();
    expect(parseSnapshot('not json')).toBeNull();
    expect(parseSnapshot(JSON.stringify({ ...snap, v: 99 }))).toBeNull();
  });
});

describe('what each phone says about the others', () => {
  const at = (ms) => new Date(ms).toISOString();
  const nameOf = (id) => ({ 2: 'Sam', 3: 'Alex', 4: 'Lily', 5: 'Max' })[id];
  const view = {
    serverNow: at(100_000),
    starterSeenAt: at(99_000),
    members: [
      { personId: 2, followState: 'following', seg: 3, lastSeenAt: at(99_000), joinedAt: at(1) },
      { personId: 3, followState: 'following', seg: 2, lastSeenAt: at(80_000), joinedAt: at(1) },
      { personId: 4, followState: 'left', seg: 2, lastSeenAt: at(50_000), joinedAt: at(1) },
      { personId: 5, followState: null, seg: null, lastSeenAt: null, joinedAt: null, invitedAt: at(1) },
    ],
  };

  it('names where each person is, and who was invited but has not joined (Duet, Dec 16)', () => {
    const lines = followerLines(view, { ...starterRun(), seg: 3 }, { heardAt: 5000, now: 5000, nameOf });
    expect(lines.map((l) => l.text)).toEqual([
      'On Sam\'s phone · Step 3 of 3',
      'Not connected',
      'Left · Step 2 of 3',
      'Invited, not here yet',
    ]);
    expect(lines[3].state).toBe('invited');
  });

  it('waits for nobody who dropped out here before they came', () => {
    const invited = { ...view, members: [{ personId: 2, invitedAt: at(1) }] };
    const lines = (run) => followerLines(invited, run, { heardAt: 5000, now: 5000, nameOf }).map((l) => l.text);
    const run = starterRun();
    expect(lines(run)).toEqual(['Invited, not here yet']);
    expect(lines(removePerson(run, 2, T0 + 1000))).toEqual([]);
  });

  // Duet, 2026-12-18 (F3): both phones on step 2, the starter's still said "Step 1" for seconds,
  // because it read the follower's last report. A following phone plays the starter's step.
  it("gives someone following this phone's step, not their last report", () => {
    const behind = { ...view, members: [{ personId: 2, followState: 'following', seg: 1, lastSeenAt: at(99_000), joinedAt: at(1) }] };
    const run = { ...starterRun(), seg: 2 };
    expect(followerLines(behind, run, { heardAt: 5000, now: 5000, nameOf }).map((l) => l.text)).toEqual([
      `On Sam's phone · Step ${stepNumberAt(run, 2)} of 3`,
    ]);
    // Someone on their own is wherever THEY said they were.
    const own = { ...behind, members: [{ ...behind.members[0], followState: 'own' }] };
    expect(followerLines(own, run, { heardAt: 5000, now: 5000, nameOf })[0].text).toBe(`On their own · Step ${stepNumberAt(run, 1)} of 3`);
  });

  it('ends without a dangling dot on an exercise on its own, which has no place to say', () => {
    const steps = starterRun().steps.map((s) => ({ ...s, circuit: { index: 0, count: 2, name: null, single: true, sets: true, rounds: 1 } }));
    const left = { ...view, members: [{ personId: 4, followState: 'left', seg: 2, lastSeenAt: at(50_000), joinedAt: at(1) }] };
    expect(followerLines(left, { ...starterRun(), steps }, { heardAt: 5000, now: 5000, nameOf })[0].text).toBe('Left');
  });

  // The player says "Round 2 of 2 · Step 1 of 3" on its header; the line under the names said "Step 4".
  it("counts rounds the way the player's header does", () => {
    const base = createRun({
      key: 'g1', routineId: 5, routineName: 'Circuit', rounds: 2, steps: [1, 2].flatMap((round) => steps.map((s) => ({ ...s, section: 'main', round }))),
      people: [{ personId: 1, runKey: 'r1', groupKey: 'g1' }], now: T0,
    });
    const run = { ...base, seg: 4 };
    const sam = { ...view, members: [{ personId: 2, followState: 'following', seg: 4, lastSeenAt: at(99_000), joinedAt: at(1) }] };
    expect(followerLines(sam, run, { heardAt: 5000, now: 5000, nameOf })[0].text).toBe(`On Sam's phone · ${metaText(viewOf(run, 5000))}`);
    expect(metaText(viewOf(run, 5000))).toBe('Round 2 of 2 · Step 1 of 3');
  });

  it('leaves out someone the group only saw check in with a state it does not know', () => {
    const odd = { ...view, members: [{ personId: 2, followState: 'dancing', seg: 1, lastSeenAt: at(99_000), joinedAt: at(1) }] };
    expect(followerLines(odd, starterRun(), { heardAt: 0, now: 0, nameOf })).toEqual([]);
  });

  it('says "On their own" for someone who went their own way, never "On Sam\'s phone" (Duet, Dec 16)', () => {
    const own = { ...view, members: [{ personId: 2, followState: 'own', seg: 3, lastSeenAt: at(99_000), joinedAt: at(1) }] };
    const [line] = followerLines(own, starterRun(), { heardAt: 0, now: 0, nameOf });
    expect(line.text).toBe('On their own · Step 3 of 3');
  });

  it('says "Finished on their own" for someone who left having reached the end alone (V151)', () => {
    const done = {
      ...view,
      members: [{ personId: 2, followState: 'left', seg: 3, lastSeenAt: at(50_000), joinedAt: at(1), finishedAt: at(50_000) }],
    };
    expect(followerLines(done, starterRun(), { heardAt: 0, now: 0, nameOf })[0].text).toBe('Finished on their own');
  });

  it('turns everyone "Not connected" when the starter hears nothing for a while', () => {
    const lines = followerLines(view, starterRun(), { heardAt: 5000, now: 5000 + 10_000, nameOf });
    expect(lines[0].text).toBe('Not connected');
  });

  it('joins names into a sentence', () => {
    expect(namesText(['A'])).toBe('A');
    expect(namesText(['A', 'B', 'C'])).toBe('A, B and C');
  });

  it('shows someone invited from Start, before they join (Duet, Dec 17)', () => {
    const invited = { ...view, members: [{ personId: 2, followState: null, invitedAt: at(1) }] };
    const lines = followerLines(invited, starterRun(), { heardAt: 0, now: 0, nameOf });
    expect(lines[0].text).toBe('Invited, not here yet');
  });

  it('measures the starter\'s silence from the server, plus time since this phone heard it', () => {
    expect(starterSilenceMs(view, { heardAt: 1000, now: 1000, since: 0 })).toBe(1000);
    expect(starterSilenceMs(view, { heardAt: 1000, now: 61_000, since: 0 })).toBe(61_000);
    expect(starterSilenceMs(null, { heardAt: null, now: 70_000, since: 5000 })).toBe(65_000);
  });

  it('a following phone says who controls it, what it waits for, and who paused it', () => {
    expect(followerStatusText({ paused: true }, 'Dad')).toBe('Paused by Dad');
    expect(followerStatusText({ kind: 'step', waits: true }, 'Dad')).toBe('Waiting for Dad to tap Done');
    expect(followerStatusText({ kind: 'step', waits: false }, 'Dad')).toBe('Dad controls this routine');
    expect(followerStatusText({ kind: 'rest', waits: true }, 'Dad')).toBe('Waiting for Dad to tap Start');
  });

  it('a following phone says it can\'t reach the starter after a few seconds, until it offers to carry on', () => {
    expect(starterQuietText(NOT_CONNECTED_MS, 'Dad')).toBeNull();
    expect(starterQuietText(NOT_CONNECTED_MS + 1, 'Dad')).toBe(
      "Can’t reach Dad’s phone right now. Your timer is still going.",
    );
    expect(starterQuietText(STARTER_SILENT_MS + 1, 'Dad')).toBeNull();
  });

  it('never says the timer is going while the run is paused (Duet, Dec 17)', () => {
    expect(starterQuietText(NOT_CONNECTED_MS + 1, 'Dad', { paused: true })).toBe("Can’t reach Dad’s phone right now.");
    expect(starterGoneNote({ paused: true })).toBe('You can run the rest yourself.');
    expect(starterGoneNote()).toBe('Your timer is still going. You can run the rest yourself.');
  });
});
