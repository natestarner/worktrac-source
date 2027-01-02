// Following a family routine on your own phone (phase 6): the pure half. The starter's phone sends a
// SNAPSHOT of its run (`snapshotOf`); each phone following builds a run of its own from it
// (`followerRunFrom`) and keeps it in step (`applySnapshot`). lib/groupRunSync.js carries snapshots;
// TimedPlayContext decides when.
//
// ## Times travel in SERVER time
//
// A run is wall-clock (utils/timedPlay.js): where it is comes from epoch-ms timestamps. Two phones'
// clocks differ, so a snapshot's times are the starter's plus its offset from the server, and a
// follower takes its own offset off again. Each offset comes from the server's `serverNow`
// (groupRunSync.js#clockOffset).
//
// ## A following phone runs the same clock on its own
//
// Between snapshots, and with no signal at all, the follower's run moves on exactly as the starter's
// does: the same segments, the same timestamps, `catchUp`. A snapshot only corrects it (a pause, a
// Skip, a Back). So a phone that drops out keeps its place and catches up the moment it hears again
// (Nate, Dec 14).
//
// ## The step log
//
// Each step's result (time, skipped, when it ended) is the same for everyone present, so the
// snapshot carries it once per step (`log`), and the follower rebuilds its person's results from it
// over the steps they were there for. That is how a joined phone's review has exact step times.
//
// ## Who is where
//
// Someone following on their own phone is marked `away` on the starter's run (`markAway`): still
// present (so the log stays whole), off its lanes and review (timedPlay.js#currentPeople).

import { metaText } from '../components/timed/playText';
import { PLAYING, REVIEW, SEGMENT, catchUp, segmentsOf, viewOf, withPersonSteps } from './timedPlay';

export const SNAPSHOT_VERSION = 1;

// A run with circuits (V206) says so in its version. Its steps carry the rests between them, which a phone that
// isn't updated would leave out, and so play a different second of the routine: better that it can't join. Every
// other run is version 1, for phones of any age.
export const CIRCUITS_SNAPSHOT_VERSION = 2;

// The run's group key: the follower's own, else the key every person's run shares.
export function groupKeyOf(run) {
  if (!run) return null;
  return run.group?.key ?? run.people?.find((p) => p.groupKey)?.groupKey ?? null;
}

// This phone runs the group's clock for everyone (it started it). A run with a group key and no
// follower record is the starter's, which is every family run started before phase 6 too.
export function isStarterRun(run) {
  return !!groupKeyOf(run) && run.group?.role !== 'follower';
}

// This phone follows someone else's run and has not gone its own way.
export function isFollowing(run) {
  return run?.group?.role === 'follower' && !run.group.own && !run.group.left;
}

const toServer = (t, offset) => (t == null ? null : t + offset);
const toLocal = (t, offset) => (t == null ? null : t - offset);

// Each step's result, once: everyone present at a step shares its result (timedPlay.js#recordStep).
// `byStep` is the run's results, or what Back set aside (`undone`, timedPlay.js#back).
export function stepLogOf(run, byStep = run.results) {
  const log = {};
  for (const [step, byPerson] of Object.entries(byStep ?? {})) {
    const result = Object.values(byPerson ?? {}).find((r) => r && (r.seconds != null || r.skipped));
    if (result) {
      log[step] = { seconds: result.seconds ?? null, skipped: !!result.skipped, endedAt: result.endedAt ?? null, clockTimed: !!result.clockTimed };
    }
  }
  return log;
}

// What the starter's phone sends: everything a follower needs to run the same clock, in server time.
export function snapshotOf(run, offsetMs = 0) {
  const log = stepLogOf(run);
  for (const entry of Object.values(log)) entry.endedAt = toServer(entry.endedAt, offsetMs);
  // A step Back reopened, as it was before (Duet, Dec 17), so a following phone that leaves during the
  // redo keeps it too. An older follower ignores it.
  const undone = stepLogOf(run, run.undone);
  for (const entry of Object.values(undone)) entry.endedAt = toServer(entry.endedAt, offsetMs);
  return {
    v: run.steps.some((s) => s.circuit) ? CIRCUITS_SNAPSHOT_VERSION : SNAPSHOT_VERSION,
    key: groupKeyOf(run),
    routineId: run.routineId,
    routineName: run.routineName ?? null,
    steps: run.steps,
    rounds: run.rounds ?? 1,
    roundRest: run.roundRest ?? null,
    startedAt: toServer(run.startedAt, offsetMs),
    seg: run.seg,
    segStartedAt: toServer(run.segStartedAt, offsetMs),
    pausedAt: toServer(run.pausedAt, offsetMs),
    extra: run.extra ?? 0,
    pausedMs: run.pausedMs ?? 0,
    checks: run.checks ?? [],
    status: run.status,
    endedAt: toServer(run.endedAt, offsetMs),
    finished: !!run.finished,
    lastActionAt: toServer(run.lastActionAt, offsetMs),
    // Who swapped what here, for someone who goes on to follow on their own phone. An older follower
    // ignores it, and plays the routine as written.
    ...(run.swaps ? { swaps: run.swaps } : {}),
    people: run.people.map((p) => ({
      personId: p.personId,
      runKey: p.runKey,
      from: p.from,
      to: p.to,
      ...(p.gaps?.length ? { gaps: p.gaps } : {}),
      freshWorkout: !!p.freshWorkout,
      away: !!p.away,
      ...(p.program ? { program: p.program } : {}),
      // Added partway: their own workout began then, not when the routine did.
      ...(Date.parse(p.startedAt) > run.startedAt ? { startedAt: toServer(Date.parse(p.startedAt), offsetMs) } : {}),
    })),
    log,
    undone,
  };
}

// A snapshot from the server's string, or null for anything this build can't read.
export function parseSnapshot(state) {
  try {
    const snapshot = typeof state === 'string' ? JSON.parse(state) : state;
    const known = snapshot?.v === SNAPSHOT_VERSION || snapshot?.v === CIRCUITS_SNAPSHOT_VERSION;
    if (!known || !Array.isArray(snapshot.steps) || typeof snapshot.seg !== 'number') {
      return null;
    }
    return snapshot;
  } catch {
    return null;
  }
}

// The person's place in the snapshot's run: their own entry (a person the starter picked), or none.
export function snapshotPerson(snapshot, personId) {
  return snapshot?.people?.find((p) => String(p.personId) === String(personId) && p.to == null) ?? null;
}

// When the workout of the person on a following phone began, by this phone's clock: with the routine, or when the
// starter added them, or now for somebody who joined by themselves.
export function followerStartedAt(snapshot, personId, offsetMs, now) {
  const picked = snapshotPerson(snapshot, personId);
  return picked ? (toLocal(picked.startedAt ?? snapshot.startedAt, offsetMs) ?? now) : now;
}

// A following phone's run, built from the starter's snapshot. `runKey` is the person's run: the one
// the starter's phone named for them when they were picked, else a new one (joined without being
// picked). Someone picked is there from where the starter's run has them (so a late join still
// reviews the steps before it, from the log); someone who wasn't, from the step on screen.
export function followerRunFrom({ snapshot, offsetMs, groupKey, personId, runKey, freshWorkout, timeZone = null, starterName, now, program = null, ownSteps = null }) {
  const picked = snapshotPerson(snapshot, personId);
  const run = {
    v: 1,
    key: groupKey,
    routineId: snapshot.routineId,
    routineName: snapshot.routineName ?? null,
    startedAt: toLocal(snapshot.startedAt, offsetMs),
    steps: snapshot.steps,
    rounds: snapshot.rounds ?? 1,
    roundRest: snapshot.roundRest ?? null,
    checks: [],
    pausedMs: 0,
    people: [
      {
        personId,
        runKey,
        groupKey,
        startedAt: new Date(followerStartedAt(snapshot, personId, offsetMs, now)).toISOString(),
        timeZone,
        freshWorkout: !!freshWorkout,
        from: picked ? picked.from : snapshot.seg,
        to: null,
        // The program workout it counts as for them, which this phone's own review marks as done.
        ...(program ? { program } : {}),
      },
    ],
    seg: snapshot.seg,
    segStartedAt: toLocal(snapshot.segStartedAt, offsetMs),
    pausedAt: null,
    extra: 0,
    results: {},
    // This person's swaps are this phone's from here on (applySnapshot leaves them alone).
    ...(snapshot.swaps?.[personId] ? { swaps: { [personId]: snapshot.swaps[personId] } } : {}),
    status: PLAYING,
    endedAt: null,
    lastActionAt: now,
    // `ownSteps`: theirs (buildPlaySteps), where the starter's phone didn't pick them and so sends none of their targets.
    group: { ...(ownSteps ? { ownSteps } : {}), key: groupKey, role: 'follower', personId, starterName: starterName ?? null, own: false, left: false, gaps: [], rejoinFrom: null, followedAt: now },
  };
  return applySnapshot(run, snapshot, offsetMs, now);
}

// Keeps a following run in step with a snapshot. Only while it follows and plays: a phone that went
// its own way, left, or is in its review is its own from then on. Results are rebuilt from the log
// over the person's steps, keeping a set already saved from the Log page, and keeping what this
// phone recorded itself for steps it missed (`gaps`: left and came back).
export function applySnapshot(run, snapshot, offsetMs, now) {
  if (!run || !snapshot || !isFollowing(run) || run.status !== PLAYING) return run;
  const personId = run.group.personId;
  let gaps = run.group.gaps ?? [];
  if (run.group.rejoinFrom != null) gaps = [...gaps, [run.group.rejoinFrom, snapshot.seg]];
  const { steps } = run.group.ownSteps ? withPersonSteps(snapshot, personId, run.group.ownSteps) : snapshot;
  const base = {
    ...run,
    routineName: snapshot.routineName ?? run.routineName,
    steps,
    rounds: snapshot.rounds ?? 1,
    roundRest: snapshot.roundRest ?? null,
    startedAt: toLocal(snapshot.startedAt, offsetMs),
    seg: snapshot.seg,
    segStartedAt: toLocal(snapshot.segStartedAt, offsetMs),
    pausedAt: toLocal(snapshot.pausedAt, offsetMs),
    extra: snapshot.extra ?? 0,
    pausedMs: snapshot.pausedMs ?? 0,
    checks: snapshot.checks ?? [],
    lastActionAt: toLocal(snapshot.lastActionAt, offsetMs) ?? run.lastActionAt,
    status: snapshot.status === REVIEW ? REVIEW : PLAYING,
    endedAt: toLocal(snapshot.endedAt, offsetMs),
    finished: !!snapshot.finished,
    group: { ...run.group, gaps, rejoinFrom: null },
  };
  const person = base.people.find((p) => String(p.personId) === String(personId));
  const from = person?.from ?? 0;
  const inGap = (seg) => gaps.some(([a, b]) => seg >= a && seg < b);
  const log = snapshot.log ?? {};
  const results = {};
  segmentsOf(base.steps, base.roundRest).forEach((segment, segIndex) => {
    if (segment.kind !== SEGMENT.STEP || segIndex < from) return;
    const prev = run.results?.[segment.step]?.[personId];
    const entry = log[segment.step];
    let result = null;
    if (inGap(segIndex) || !entry) result = prev && (inGap(segIndex) || prev.set) ? prev : null;
    else result = { ...entry, endedAt: toLocal(entry.endedAt, offsetMs), set: prev?.set ?? null };
    if (result) results[segment.step] = { [personId]: result };
  });
  // What the starter's Back set aside, for steps this person was there for the first time: not ones
  // this phone missed, and not the step they joined on (the log names no one, so a person who joined
  // on the redo would otherwise inherit the first go), unless this phone already held its result.
  const undone = {};
  segmentsOf(base.steps, base.roundRest).forEach((segment, segIndex) => {
    const entry = snapshot.undone?.[segment.step];
    if (segment.kind !== SEGMENT.STEP || segIndex < from || inGap(segIndex) || !entry) return;
    const held = run.results?.[segment.step]?.[personId] ?? run.undone?.[segment.step]?.[personId];
    if (segIndex === from && !held) return;
    undone[segment.step] = { [personId]: { ...entry, endedAt: toLocal(entry.endedAt, offsetMs), set: run.results?.[segment.step]?.[personId]?.set ?? run.undone?.[segment.step]?.[personId]?.set ?? null } };
  });
  const next = { ...base, results, undone };
  return next.status === PLAYING ? catchUp(next, now) : next;
}

// The starter's run with these people following on their own phones (`away`). The same run when
// nothing changes.
export function markAway(run, personIds) {
  const ids = new Set(personIds.map(String));
  let changed = false;
  const people = run.people.map((p) => {
    if (p.away || !ids.has(String(p.personId))) return p;
    changed = true;
    return { ...p, away: true };
  });
  return changed ? { ...run, people } : run;
}

// The step number (1-based) a segment belongs to, or null for the get-ready.
export function stepNumberAt(run, seg) {
  const segment = segmentsOf(run.steps, run.roundRest)[seg];
  if (!segment || segment.kind === SEGMENT.READY) return null;
  return segment.step + 1;
}

// A phone's own Leave: its run goes to its review now; it can still come back before saving.
export function leaveGroup(run) {
  return run?.group ? { ...run, group: { ...run.group, left: true } } : run;
}

// Back after leaving (before saving): following again from the step on screen; the steps missed in
// between count as skipped (Nate, Dec 14), which the next snapshot records as a gap.
export function rejoinGroup(run) {
  if (!run?.group?.left) return run;
  return {
    ...run,
    status: PLAYING,
    endedAt: null,
    finished: false,
    group: { ...run.group, left: false, leftSent: false, own: false, rejoinFrom: run.seg },
  };
}

// Continue on your own: the starter's phone has gone quiet, so this one runs the routine itself.
export function goOwnWay(run) {
  return run?.group ? { ...run, group: { ...run.group, own: true } } : run;
}

// ---- What each phone says about the others (phase 6) ----

// What a following phone tells the group it is doing (`followState`; the server keeps the same three).
export const FOLLOW_STATES = ['following', 'own', 'left'];

// Someone is "not connected" once their phone has been quiet this long.
export const NOT_CONNECTED_MS = 10_000;
// A following phone offers "Continue on your own" once the starter's has been quiet this long.
export const STARTER_SILENT_MS = 60_000;

const ageOf = (view, at, heardAt, now) => {
  const server = Date.parse(view?.serverNow ?? '');
  const seen = Date.parse(at ?? '');
  const since = Number.isFinite(server) && Number.isFinite(seen) ? Math.max(0, server - seen) : 0;
  return since + Math.max(0, now - (heardAt ?? now));
};

// "Sam", "Sam and Alex", "Sam, Alex and Lily".
export function namesText(names) {
  if (names.length <= 1) return names[0] ?? '';
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

// The starter's phone: one line per person this group knows about, from the group as last heard
// (`heardAt`, device time) and the starter's run (for where they are, in the words this phone's own player uses: "Round 2 of 3 · Step 3 of 5"). Times age from the moment the
// view was heard, so a starter that hears nothing still turns everyone "Not connected".
//   - invited, not joined yet: "Invited, not here yet" (Duet, Dec 16: the starter had no sign the
//     invitation went out or whether it was opened). Dropped out here, they are not waited for: no line;
//   - following: "On Sam's phone · Round 2 of 3 · Step 3 of 5", at THIS phone's step: a following phone plays the
//     starter's step, so its own last report (sent every second, heard here every 2s) only ever lags
//     it, and read "Step 1" for seconds after both phones were on step 2 (Duet, 2026-12-18, F3). A
//     phone that stops hearing turns "Not connected" below, so the step is never claimed for one;
//   - on their own ("Continue on your own"): "On their own · Step 3 of 5", never "On Sam's phone", which
//     reads as following (Duet, Dec 16);
//   - left: "Left · Step 4 of 5", or "Finished on their own" when they ran it to the end alone (V151's
//     `finishedAt`, said beside 'left');
//   - quiet for NOT_CONNECTED_MS while following or on their own: "Not connected".
// `state` is the member's followState, or 'invited'.
export function followerLines(view, run, { heardAt, now, nameOf }) {
  const droppedOut = (m) => (run?.people ?? []).some((p) => p.to != null && String(p.personId) === String(m.personId));
  return (view?.members ?? [])
    .filter((m) => (m.joinedAt ? FOLLOW_STATES.includes(m.followState) : m.invitedAt && !droppedOut(m)))
    .map((m) => {
      const name = nameOf(m.personId);
      if (!m.joinedAt) return { personId: m.personId, name, state: 'invited', text: 'Invited, not here yet' };
      const seg = m.followState === 'following' ? (run?.seg ?? m.seg) : m.seg;
      const step = seg == null || !run ? null : stepNumberAt(run, seg);
      const place = step ? metaText(viewOf({ ...run, seg }, now)) : '';
      const at = place ? ` · ${place}` : '';
      let text;
      if (m.followState === 'left') text = m.finishedAt ? 'Finished on their own' : `Left${at}`;
      else if (ageOf(view, m.lastSeenAt, heardAt, now) > NOT_CONNECTED_MS) text = 'Not connected';
      else if (m.followState === 'own') text = `On their own${at}`;
      else text = `On ${name}'s phone${at}`;
      return { personId: m.personId, name, state: m.followState, text };
    });
}

// A following phone: how long since the starter's phone was last heard from, by the server (its
// `starterSeenAt`) plus however long since this phone last heard the server. Before any answer, since
// the phone started following (`since`).
export function starterSilenceMs(view, { heardAt, now, since }) {
  if (!view || heardAt == null) return Math.max(0, now - since);
  return ageOf(view, view.starterSeenAt ?? view.serverNow, heardAt, now);
}

// What a following phone says where its controls would be. A rest that waits for Start (a round rest
// "until ready") waits on the starter's Start the same way a step waits on their Done.
export function followerStatusText(view, starterName) {
  const who = starterName || 'The starter';
  if (view.paused) return `Paused by ${who}`;
  if (view.kind === SEGMENT.STEP && view.waits) return `Waiting for ${who} to tap Done`;
  if (view.kind === SEGMENT.REST && view.waits) return `Waiting for ${who} to tap Start`;
  return `${who} controls this routine`;
}

// A following phone that has heard nothing from the starter's phone for a while, though not yet long
// enough to offer "Continue on your own": it says so, so a step the starter moved on from meanwhile
// isn't a silent mystery (Duet, Dec 16). The same NOT_CONNECTED_MS the starter's phone uses. While
// the run is paused the timer is NOT going, so it says only that it can't reach them (Duet, Dec 17:
// "Paused by Nate" over "Your timer is still going").
export function starterQuietText(silentMs, starterName, { paused = false } = {}) {
  if (silentMs <= NOT_CONNECTED_MS || silentMs > STARTER_SILENT_MS) return null;
  const reach = `Can’t reach ${starterName || 'the starter'}’s phone right now.`;
  return paused ? reach : `${reach} Your timer is still going.`;
}

// Once it has been a minute, the note beside "Continue on your own", by the same rule.
export function starterGoneNote({ paused = false } = {}) {
  return paused ? 'You can run the rest yourself.' : 'Your timer is still going. You can run the rest yourself.';
}
