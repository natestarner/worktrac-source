import { comparableValue, distanceMeasure, epley, isAssisted, isBodyweightReps, isWorkingSet, outranks, ranksOnValue, ranksOnWeight, setHasNumbers, speedMeasure, warmupsAsSets, weightLb } from './formulas';
import { sessionVolume, volumeKindOf } from './sessionVolume';

// Client-side mirror of StatsService#getLastSession / #getBest
// (backend/.../stats/StatsService.java), computed over the already-warmed `history` query
// instead of a network round trip. `history` is unpaginated -- every session, every set -- so
// this produces the SAME answer as the server endpoint, not a degraded approximation. Used by
// ExerciseDetail.jsx as a fallback when the live exerciseSummary query has no data yet
// (offline, or lie-fi where the fetch is attempted but fails).
//
// `pastStartedAt` is the start of the past workout on screen, or null for today's: "Last time" there is
// the workout before it, never one done since. The records stay all-time.
export function deriveExerciseSummaryFromHistory(history, exerciseId, excludeSessionId, liveSessionStartedAt, pastStartedAt = null) {
  return {
    lastSession: deriveLastSession(history, exerciseId, excludeSessionId, pastStartedAt),
    best: deriveBest(history, exerciseId),
    bodyweightReps: mostBodyweightReps((history || []).flatMap((s) => findEntry(s, exerciseId)?.sets ?? [])),
    heaviestWeightLb: deriveHeaviestWeightLb(history, exerciseId),
    ...deriveDistanceBests(history, exerciseId),
    ...deriveBestSessionVolume(history, exerciseId, excludeSessionId, liveSessionStartedAt),
  };
}

// `history` with sets it has not caught up with yet: `saved` is [{ session, set }], each straight from
// a save's own response (hooks/useHistoryWithSavedSets.js decides which ones History lacks). A set of
// a workout History already holds joins it; any other workout goes in by its start, newest first, the
// order every reader here relies on.
//
// Hands back `history` itself when there is nothing to add, so the usual case recomputes nothing, and
// never writes to it: it is the query cache's own value.
export function historyWithSavedSets(history, exerciseId, saved, exerciseName) {
  if (!saved?.length) return history;
  const bySession = new Map();
  for (const { session, set } of saved) {
    if (!bySession.has(session.id)) bySession.set(session.id, { session, sets: [] });
    bySession.get(session.id).sets.push(set);
  }
  const merged = (history || []).map((session) => {
    const added = bySession.get(session.id);
    if (!added) return session;
    bySession.delete(session.id);
    const entries = findEntry(session, exerciseId)
      ? session.entries.map((e) => (e.exerciseId === exerciseId ? { ...e, sets: [...e.sets, ...added.sets] } : e))
      : [...session.entries, { exerciseId, exerciseName, sets: added.sets, note: null }];
    return { ...session, entries };
  });
  for (const { session, sets } of bySession.values()) {
    const row = { id: session.id, startedAt: session.startedAt, entries: [{ exerciseId, exerciseName, sets, note: null }] };
    const at = merged.findIndex((s) => Date.parse(s.startedAt) < Date.parse(session.startedAt));
    merged.splice(at === -1 ? merged.length : at, 0, row);
  }
  return merged;
}

function findEntry(session, exerciseId) {
  return session.entries.find((e) => e.exerciseId === exerciseId);
}

// Whether a workout comes before the past one on screen. Always, when that is today's (`pastStartedAt`
// null): a live workout is the newest there is, and its start can be this device's own clock.
export function isBeforePast(startedAt, pastStartedAt) {
  return pastStartedAt == null || Date.parse(startedAt) < Date.parse(pastStartedAt);
}

// Most recent *other* session (history is already ordered most-recent-first by the backend)
// whose entries include this exercise. Mirrors StatsService#getLastSession's exclusion, and its
// choice to pass over a workout with no numbers in it (a timed routine saved without any) while an
// earlier one has some: "Last time" is there to be beaten, and "— — —" hid the useful one.
export function deriveLastSession(history, exerciseId, excludeSessionId, pastStartedAt = null) {
  let withoutNumbers = null;
  for (const session of history || []) {
    if (excludeSessionId && session.id === excludeSessionId) continue;
    if (!isBeforePast(session.startedAt, pastStartedAt)) continue;
    const entry = findEntry(session, exerciseId);
    if (!entry) continue;
    const last = { sessionId: session.id, startedAt: session.startedAt, sets: entry.sets, note: entry.note ?? null };
    if (entry.sets.some(setHasNumbers)) return last;
    withoutNumbers ??= last;
  }
  return withoutNumbers;
}

// Whether a set was played to a timed routine's clock, which is on the set: the seconds a rep step took, or a
// Countdown's time. A hold timed until done carries neither, and reads like any other.
export const isFromTimedRoutine = (set) => set?.elapsedSeconds != null || set?.clockTimed === true;

// The workout Log's numbers start from: the last one with sets of this exercise done OUTSIDE a timed routine, cut
// down to those. A timed routine keeps its own weights (utils/nextWeights.js) and they are lighter, since the
// clock sets the rest, so they were the wrong place to start a set done on its own: 25 lb after a circuit, for
// somebody who presses 45. `lastSession` is "Last time" whatever it was, and stands when there is nothing else.
//
// Not a second "Last time": every set still counts there, in the records and in Trends.
export function startingSession(history, exerciseId, lastSession, excludeSessionId, pastStartedAt = null) {
  const own = outsideTimed(lastSession);
  if (own) return own;
  for (const session of history || []) {
    if (excludeSessionId && session.id === excludeSessionId) continue;
    if (!isBeforePast(session.startedAt, pastStartedAt)) continue;
    const found = outsideTimed({ sessionId: session.id, startedAt: session.startedAt, sets: findEntry(session, exerciseId)?.sets ?? [] });
    if (found) return found;
  }
  return lastSession;
}

function outsideTimed(session) {
  if (!session) return null;
  const sets = session.sets.filter((set) => !isFromTimedRoutine(set));
  if (!sets.some(setHasNumbers)) return null;
  return sets.length === session.sets.length ? session : { ...session, sets };
}

// Today's sets, by the same rule: a timed routine's give way to any other, today's or `start`'s.
export function startingSets(todaysSets, start) {
  const own = todaysSets.filter((set) => !isFromTimedRoutine(set));
  return own.length > 0 || outsideTimed(start) ? own : todaysSets;
}

// The latest other workout they warmed up with this exercise in, all its sets, or null: what "Last time" is at
// a step in a routine's warm-up, where last time's heaviest sets are nothing to start from.
export function lastWarmup(history, exerciseId, excludeSessionId, pastStartedAt = null) {
  for (const session of history || []) {
    if (excludeSessionId && session.id === excludeSessionId) continue;
    if (!isBeforePast(session.startedAt, pastStartedAt)) continue;
    const entry = findEntry(session, exerciseId);
    if (entry && warmupsAsSets(entry.sets).some(setHasNumbers)) {
      return { sessionId: session.id, startedAt: session.startedAt, sets: entry.sets, note: entry.note ?? null };
    }
  }
  return null;
}

// The latest set with its weight recorded and the latest with its reps recorded, from any workout
// but the one in view: what the Log fields fall back to when the last workout has neither
// (formulas.js#computePrefillDraft). Each is a set or null; `history` is newest first.
export function lastKnownNumbers(history, exerciseId, excludeSessionId, pastStartedAt = null) {
  let weighed = null;
  let counted = null;
  for (const session of history || []) {
    if (excludeSessionId && session.id === excludeSessionId) continue;
    if (!isBeforePast(session.startedAt, pastStartedAt)) continue;
    const sets = (findEntry(session, exerciseId)?.sets ?? []).filter(isWorkingSet).reverse();
    weighed ??= sets.find((s) => !s.weightNotRecorded) ?? null;
    counted ??= sets.find((s) => !s.repsNotRecorded) ?? null;
    if (weighed && counted) break;
  }
  return { weighed, counted };
}

// Fold sets known only to this client -- optimistic rows and still-queued outbox writes -- into a
// best that came from server data.
//
// Neither source can see them on its own: queryClient.js only ever INVALIDATES `history` and
// `exerciseSummary` after a write, and invalidation is a no-op while a query is paused or its
// refetch is failing. So for a person's whole offline/lie-fi stretch the derived best freezes at
// the moment connectivity dropped while ExerciseDetail's displaySets keeps growing. Without this,
// the Log screen's record badges compare each row against that frozen value: a genuine offline PR
// goes unbadged while the running best it should have raised stays where it was. (Before the Log
// screen moved onto History's predicate this was worse than a missing badge -- the old isPrSet
// asked "does this TIE the all-time best", so a later, lighter set that happened to tie the
// PRE-offline best got badged instead.)
//
// Ranks with outranks(), so an equal set never displaces the one already recorded -- same rule as deriveBest.
//
// Deliberately a max, so it can only ever RAISE the best. An offline DELETE (or downward edit) of
// an already-synced set that was the all-time best therefore still leaves the best stale-high
// until the outbox drains -- a known, accepted gap; see `.claude/rules/log-screen.md`.
// outranks() ranks through comparableValue, so a hold is folded on its DURATION. Routing a hold through
// comparableLb instead would read its weight-0/reps-0 pair as a comparable of 0, the max would
// silently become a no-op, and the PR pill would land on the wrong row for the entire outage --
// the exact failure this function exists to prevent, just via a different measure.
export function mergeBestWithLocalSets(best, sets, localSessionStartedAt) {
  let merged = best ?? null;
  for (const set of sets || []) {
    const isHold = set?.durationSeconds != null;
    if (!isHold && (set?.weight == null || set?.reps == null)) continue;
    if (isHold && set?.weight == null) continue;
    if (!ranksOnValue(set)) continue;
    // A tie goes to the heavier load, like the server's best, so the celebration compares the next set
    // against the right weight.
    if (merged === null || outranks(set, merged)) {
      // A set that hasn't synced has no SERVER session to date it by, but it does have a date:
      // it was logged into the session happening right now. `localSessionStartedAt` carries that,
      // falling back to now for the offline stretch where the session itself has no id or start
      // yet. The Best card renders this date, so leaving it undefined would blank the one field
      // that says WHEN -- and blank it precisely for the record you just set. The server best
      // keeps its own fields untouched whenever it wins, since it's returned as-is.
      //
      // est1rm is null for a hold: Epley over 0 reps is meaningless, and labelling seconds as a
      // weight is the mistake the weight-0 branch exists to avoid. Matches BestDto.
      const startedAt = localSessionStartedAt ?? new Date().toISOString();
      merged = isHold
        ? { weight: set.weight, reps: 0, durationSeconds: set.durationSeconds, unit: set.unit || 'lb', est1rm: null, sessionStartedAt: startedAt }
        : { weight: set.weight, reps: set.reps, unit: set.unit || 'lb', est1rm: epley(set.weight, set.reps), sessionStartedAt: startedAt, assisted: set.assisted };
    }
  }
  return merged;
}

// Max estimated 1RM across every set ever logged for this exercise, regardless of session --
// mirrors StatsService#getBest, which never excludes a session either.
function deriveBest(history, exerciseId) {
  let best = null;
  // Oldest first, so the day you first did it keeps the record, as on the PRs board.
  for (const session of [...(history || [])].reverse()) {
    const entry = findEntry(session, exerciseId);
    if (!entry) continue;
    for (const set of entry.sets) {
      // A weight not recorded or a Countdown's time ranks for nothing on value (StatsService#bestSet).
      if (!ranksOnValue(set)) continue;
      if (best === null || outranks(set, best)) {
        best = {
          weight: set.weight,
          reps: set.reps,
          durationSeconds: set.durationSeconds ?? null,
          unit: set.unit,
          sessionStartedAt: session.startedAt,
          assisted: set.assisted,
        };
      }
    }
  }
  if (!best) return null;
  // Mirrors BestDto: a hold has no est. 1RM.
  return { ...best, est1rm: best.durationSeconds != null ? null : epley(best.weight, best.reps) };
}

// ⚠️ The two measures below exclude the CURRENT session differently, and the asymmetry is
// load-bearing. It mirrors StatsService#getSummary exactly -- see ExerciseSummaryDto's header for
// the same table.
//
//   heaviestWeightLb      all-time, INCLUDING today. A set PR asks "did this beat everything
//                         before it", and earlier sets logged today count as before it.
//   bestSessionVolume     EXCLUDES the current session. The current session's running total is the
//                         thing being tested, so including it makes the record chase itself: after
//                         the crossing, today becomes the best, `before <= prior` goes true again
//                         and the next set re-fires.
//
// The live query passes an id; this offline fallback cannot, because contextSessionId is null for
// a person's whole outage. It excludes by START TIME instead, which works in every mode because
// logSetMutation.onMutate seeds the provisional session with a real
// `{ id: null, startedAt: clientLoggedAt }` even when the id is not yet known.

// Heaviest raw weight ever put on this exercise, in pounds (formulas.js#weightLb, the one top-weight
// measure). Mirrors getSummary's heaviestWeightLb. Returns null when nothing has been logged, which
// prDetection reads as "no prior best" rather than as zero.
function deriveHeaviestWeightLb(history, exerciseId) {
  let heaviest = null;
  for (const session of history || []) {
    const entry = findEntry(session, exerciseId);
    if (!entry) continue;
    for (const set of entry.sets) {
      if (!ranksOnWeight(set) || isAssisted(set)) continue;
      const lb = weightLb(set);
      if (heaviest === null || lb > heaviest) heaviest = lb;
    }
  }
  return heaviest;
}

// Cardio's two records (V178), each naming the set behind it: { distance, distanceUnit,
// durationSeconds, sessionStartedAt }, the server's DistanceBestDto. One rule everywhere one is chosen:
// the higher value, then the better other half (the faster of two equal distances, the farther of two
// equal paces), then the earlier set (StatsService#longestDistance, #bestPace).
const DISTANCE_RANK = {
  longestDistance: { value: distanceMeasure, beats: (a, b) => a.durationSeconds < b.durationSeconds },
  bestPace: { value: speedMeasure, beats: (a, b) => distanceMeasure(a) > distanceMeasure(b) },
};

// `b` when it takes the record from `a`; a full tie leaves it with `a`.
export function betterDistanceBest(type, a, b) {
  const { value, beats } = DISTANCE_RANK[type];
  const next = value(b);
  if (next == null) return a ?? null;
  const held = value(a);
  if (held == null || next > held) return b;
  return next === held && beats(b, a) ? b : a;
}

export function distanceBestOf(set, sessionStartedAt) {
  return {
    distance: Number(set.distance),
    distanceUnit: set.distanceUnit,
    durationSeconds: set.durationSeconds,
    sessionStartedAt,
  };
}

function deriveDistanceBests(history, exerciseId) {
  let longestDistance = null;
  let bestPace = null;
  // Oldest first, so the earlier of two equal sets keeps the record.
  for (const session of [...(history || [])].reverse()) {
    for (const set of findEntry(session, exerciseId)?.sets ?? []) {
      if (!ranksOnValue(set) || distanceMeasure(set) == null) continue;
      const candidate = distanceBestOf(set, session.startedAt);
      longestDistance = betterDistanceBest('longestDistance', longestDistance, candidate);
      bestPace = betterDistanceBest('bestPace', bestPace, candidate);
    }
  }
  return { longestDistance, bestPace };
}

// The two records against everything the device knows: the summary's, history's, and the sets on screen
// that haven't synced. Maxes throughout, for every reason given at mergeBestWithLocalSets and at the two
// merges below.
export function effectiveDistanceBests(summary, derivedSummary, sets, localSessionStartedAt) {
  const best = (type) => {
    let merged = betterDistanceBest(type, summary?.[type] ?? null, derivedSummary?.[type] ?? null);
    for (const set of sets || []) {
      if (!ranksOnValue(set) || distanceMeasure(set) == null) continue;
      merged = betterDistanceBest(type, merged, distanceBestOf(set, localSessionStartedAt ?? new Date().toISOString()));
    }
    return merged;
  };
  return { longestDistance: best('longestDistance'), bestPace: best('bestPace') };
}

// Biggest single-session volume for this exercise across every session OTHER than the one in
// progress -- see the asymmetry note above -- together with the kind it is measured in. Mirrors
// ExerciseSummaryDto's bestSessionVolume + volumeKind: the kind is decided over EVERY session
// (including the live one, as the server does), the best over the earlier ones only.
//
// Also the session behind that best (`bestVolumeSession`, for the Log screen's "Last time" card),
// mirroring the server's rules: a tie goes to the EARLIER session -- history is newest-first, so a
// later-visited equal total replaces the candidate -- and it is null until there are two earlier
// sessions, because a lone session is a baseline, not a record.
function deriveBestSessionVolume(history, exerciseId, excludeSessionId, liveSessionStartedAt) {
  const allSets = [];
  for (const session of history || []) {
    const entry = findEntry(session, exerciseId);
    // Only sets whose weight was recorded (StatsService#weighed, phase 5).
    if (entry) allSets.push(...entry.sets.filter(ranksOnWeight));
  }
  const volumeKind = volumeKindOf(allSets);

  const liveStartedMs = liveSessionStartedAt ? new Date(liveSessionStartedAt).getTime() : null;
  let best = null;
  let bestSession = null;
  let sessionCount = 0;
  for (const session of history || []) {
    if (excludeSessionId && session.id === excludeSessionId) continue;
    // Offline the id is unavailable, so fall back to time: anything that started at or after the
    // live session's start IS the live session (or newer), never a past one to compare against.
    if (liveStartedMs !== null && Number.isFinite(liveStartedMs)) {
      const startedMs = new Date(session.startedAt).getTime();
      if (Number.isFinite(startedMs) && startedMs >= liveStartedMs) continue;
    }
    const entry = findEntry(session, exerciseId);
    const sets = entry?.sets.filter(ranksOnWeight) ?? [];
    if (sets.length === 0) continue;
    const total = sessionVolume(sets, volumeKind);
    sessionCount += 1;
    if (best === null || total >= best) {
      best = total;
      bestSession = { sessionId: session.id, startedAt: session.startedAt, sets };
    }
  }
  // Nor is there one to show on an assisted machine: more help makes more reps easy.
  // And none while no earlier day has any: one set with weight turns a pull-up's measure to weight, every bodyweight day
  // before it then counts 0, and the first of those was called the best.
  const none = sessionCount < 2 || !(best > 0) || allSets.some(isAssisted);
  return { bestSessionVolume: best, volumeKind, bestVolumeSession: none ? null : bestSession };
}

// Fold client-only sets into the all-time heaviest, for the same reason mergeBestWithLocalSets
// exists: `history` and `exerciseSummary` are only ever invalidated after a write, and an
// invalidation is a no-op while paused, so both freeze for a person's whole outage while
// displaySets keeps growing. Without this, a top-weight PR logged offline would go uncelebrated
// and then the NEXT, lighter set would be celebrated against the frozen value.
//
// A max, so it can only ever raise the best -- an offline delete of the heaviest set leaves it
// stale-high until the outbox drains. Same known, accepted gap as mergeBestWithLocalSets.
export function mergeHeaviestWithLocalSets(heaviestLb, sets) {
  let merged = heaviestLb ?? null;
  for (const set of sets || []) {
    if (set?.weight == null || !ranksOnWeight(set) || isAssisted(set)) continue;
    const lb = weightLb(set);
    if (merged === null || lb > merged) merged = lb;
  }
  return merged;
}

// ## The two merges below: the server summary's priors, checked against `history` (#326)
//
// ExerciseDetail's summary query is keyed on "no live session" between workouts, so the entry it
// reads on the next visit was fetched BEFORE the last workout and is never refreshed when that
// workout ends. staleTime 0 revalidates it on mount, but until that refetch lands -- one round
// trip online, the whole retry run in lie-fi -- it is a workout (or several) out of date. A record
// check in that window judged the set against a best that no longer stood: "New PR! · Most reps · 11"
// with 12 done last time, or "First time logging this one" on an exercise done the week before.
// `history` does not share the collapsed key and is refetched after every set, so the record priors
// take the STRONGER of the two.
//
// ⚠️ A MAX, and that is what makes it safe to add history here at all. `history` is Free-tier
// window-clamped and the summary is not (log-screen.md), so REPLACING the summary with history would
// congratulate a Free household for beating a 90-day best. Each source is at or below the true best,
// so the stronger of them is too: this can withhold a false record, never invent one.
//
// The accepted cost, pinned in ExerciseDetail.test.jsx: right after the best set is edited down or
// deleted, `history` can be the stale-HIGH source until it refetches (a round trip on the same
// device, up to its 60s staleTime from another), and a genuine record between the two values goes
// uncelebrated. The client cannot tell which source is stale; a missed celebration is the cheaper
// mistake.
//
// `lastSession` ("Last time" and the weight prefill) gets the same treatment, by recency rather
// than by max -- see mergeLastSessionWithHistory at the end of this block.

// A best that can be ranked: an object whose comparableValue is a real number. Anything else --
// null, a partial row, a cached shape from an older build -- is "nothing on record" and never wins.
function isRankableBest(best) {
  return best != null && typeof best === 'object' && Number.isFinite(comparableValue(best));
}

// The stronger of the summary's best and history's, ranked like every other best (formulas.js#outranks, so
// the summary's stands on a tie). With no usable history best this returns `best`
// untouched -- including whatever the summary held -- so a missing, empty or failed history leaves
// the record check exactly as it was.
export function mergeBestWithHistory(best, historyBest) {
  if (!isRankableBest(historyBest)) return best ?? null;
  if (!isRankableBest(best)) return historyBest;
  return outranks(historyBest, best) ? historyBest : best;
}

// The most reps in one set at bodyweight, or null for none: what a bodyweight set is held to, however much
// weight the exercise's best set has on it (prDetection.js#beatsPrior). Mirrors ExerciseSummaryDto's.
function mostBodyweightReps(sets) {
  return sets.filter((set) => isBodyweightReps(set) && ranksOnValue(set)).reduce((most, set) => Math.max(most ?? 0, set.reps), null);
}

// That number against everything the device knows: the summary's, history's and the sets on screen. A summary
// from before it carried one says only its best set, by the old ranking, which no bodyweight set of theirs was
// above. So that is what stands in for it, and no record is claimed that isn't one.
export function effectiveBodyweightReps(summary, derivedSummary, sets) {
  const unsaid = summary?.best != null && summary.bodyweightReps === undefined;
  const known = unsaid ? Math.ceil(comparableValue(summary.best)) : summary?.bodyweightReps;
  return mergePriorWithHistory(mergePriorWithHistory(known, derivedSummary?.bodyweightReps), mostBodyweightReps(sets || []));
}

// The higher of two numeric priors (top weight, or a session volume already re-expressed in one
// kind by sessionVolume.js#priorSessionVolume). null/undefined/non-numeric means "none on record".
// ⚠️ 0 is a VALUE, not "none": prDetection and takesSessionVolumeRecord read null ("no earlier
// session", a baseline) and 0 ("an earlier session of 0 lb") as different answers.
export function mergePriorWithHistory(value, historyValue) {
  const toPrior = (v) => {
    if (v == null) return null;
    const n = Number(v);
    return Number.isFinite(n) ? n : null;
  };
  const a = toPrior(value);
  const b = toPrior(historyValue);
  if (a == null) return b;
  if (b == null) return a;
  return Math.max(a, b);
}

// A last session that can be compared: an id, a parseable start and a set list. Anything else --
// a partial row, a cached shape from an older build -- is "nothing known" and never wins.
function isUsableLastSession(last) {
  return (
    last != null &&
    typeof last === 'object' &&
    last.sessionId != null &&
    Number.isFinite(Date.parse(last.startedAt)) &&
    Array.isArray(last.sets)
  );
}

// "Last time" is the summary's lastSession checked against history's -- the same out-of-date
// no-live-session summary as the priors above, just a different field. Here "stronger" means MORE
// RECENT: StatsService#buildLastSession and deriveLastSession pick the same session by the same rule
// (most recent by startedAt among sessions with sets for the exercise, sets in createdAt order), so
// whichever names the later session is the fresher answer.
//
//   - Same session on both sides: the summary's copy, i.e. exactly what the card showed before this.
//     Two copies of one workout fetched at different moments cannot be ranked by freshness.
//   - A session with numbers beats one with none, however recent (deriveLastSession's rule): a
//     summary cached before the server passed over such workouts still names one.
//   - A strict `>` on startedAt, so a tie between two sessions also keeps the summary's.
//   - The Free-tier window can only make history MISS a session, never be ahead of the summary, so
//     a more recent summary session wins and nothing a Free household knows is hidden by this.
//   - Accepted cost, the same as the priors': a session deleted or edited on another device can
//     linger in history until it refetches (up to its 60s staleTime) and show here for that long.
//
// ⚠️ ALWAYS returns one of its two inputs, never a new object. ExerciseDetail puts the result in an
// effect's dependency list (the prefill recorder); a fresh object per render would re-run it forever.
export function mergeLastSessionWithHistory(lastSession, historyLastSession) {
  if (!isUsableLastSession(historyLastSession)) return lastSession ?? null;
  if (!isUsableLastSession(lastSession)) return historyLastSession;
  if (historyLastSession.sessionId === lastSession.sessionId) return lastSession;
  const historyHasNumbers = historyLastSession.sets.some(setHasNumbers);
  if (historyHasNumbers !== lastSession.sets.some(setHasNumbers)) {
    return historyHasNumbers ? historyLastSession : lastSession;
  }
  return Date.parse(historyLastSession.startedAt) > Date.parse(lastSession.startedAt) ? historyLastSession : lastSession;
}

// The best-volume session ("Last time" card's other view) gets the same check, ranked the way the
// record itself is: the bigger total in `kind` wins, a tie between two sessions goes to the earlier
// one (the session that took the record), and the same session on both sides keeps the summary's.
// A MAX like the priors, so the Free-tier window -- which can only make history miss a session --
// never hides a better session the summary knows about.
//
// ⚠️ ALWAYS returns one of its inputs, for the same reason as mergeLastSessionWithHistory.
export function mergeBestVolumeSessionWithHistory(bestVolumeSession, historyBestVolumeSession, kind) {
  if (!isUsableLastSession(historyBestVolumeSession)) return bestVolumeSession ?? null;
  if (!isUsableLastSession(bestVolumeSession)) return historyBestVolumeSession;
  if (historyBestVolumeSession.sessionId === bestVolumeSession.sessionId) return bestVolumeSession;
  const measure = kind ?? undefined;
  const summaryTotal = sessionVolume(bestVolumeSession.sets, measure);
  const historyTotal = sessionVolume(historyBestVolumeSession.sets, measure);
  if (historyTotal !== summaryTotal) return historyTotal > summaryTotal ? historyBestVolumeSession : bestVolumeSession;
  return Date.parse(historyBestVolumeSession.startedAt) < Date.parse(bestVolumeSession.startedAt)
    ? historyBestVolumeSession
    : bestVolumeSession;
}
