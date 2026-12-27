import { SET_MEASURE_VALUE, beatsPrior, isRecordMark } from './prDetection';
import { canBeRecord, isBodyweightReps, rankTiebreak, ranksOnWeight } from './formulas';
import { canTakeVolumeRecord, sessionVolume, takesSessionVolumeRecord, volumeKindOf } from './sessionVolume';
import { SET_PR_TYPES, SESSION_PR_TYPES } from '../components/trends/exerciseMetrics';

// Per-set "which records was this when it was recorded" markers, computed entirely client-side
// over the already-warmed, unpaginated `history` query (every session, every set -- see
// exerciseSummaryFromHistory.js for the same rationale: because history is unpaginated, this is
// the SAME answer a backend fold would give, not an approximation). That also means it works
// offline for free, with no second code path.
//
// A backend fold was deliberately rejected: WorkoutSessionService#getHistory groups sets by
// createdAt ASC, not startedAt -- a retroactively-logged ("Log a past workout") session has a
// LATE createdAt and an EARLY startedAt, so a fold reusing that list would compute "PR as of when
// you typed it in" and silently disagree with both History's own startedAt-DESC display order and
// StatsService#getExerciseTrend's own running-best fold (which folds by startedAt). Folding here,
// over `history`'s per-session entries re-sorted by startedAt, avoids that mismatch.
//
// Semantics mirror prDetection.js#setPrTypes: a record falls when the value is strictly greater
// than the running best AND greater than zero. The two share their maths through
// prDetection.js#SET_MEASURE_VALUE and differ only in what "prior best" means -- the set before
// this one, versus the running best as of that point in history.
//
// Like StatsService#getExerciseTrend's isPr, this is recomputed from current data on every call --
// editing or deleting an old set retroactively changes which later sets were PRs. That's accepted,
// not a bug: nothing is persisted anywhere for "was a PR at the time it was recorded."
//
// ## THE LIVE SESSION FOLDS IN HERE TOO -- that is what makes the Log screen agree with History
//
// This is now the single derivation behind History's badges, the Log screen's set rows AND the
// "This workout" list. Before, the Log screen asked formulas.js#isPrSet ("is this my best",
// a +-0.5 TIE) while History asked this ("did this beat everything before it", a strict >), so
// hitting your best three times badged one row on History and pilled all three on Log -- one idea
// with two answers depending on the tab. There is now one answer.
//
// `liveSession` carries the in-progress workout, whose sets are NOT in `history` yet:
//
//   - Offline/lie-fi its `id` is null for the person's entire stretch (contextSessionId, see
//     .claude/rules/log-screen.md), so it is keyed under LIVE_SESSION_FLAG_KEY instead. Callers
//     must look it up the same way -- `historyPrFlagKey(sessionId ?? LIVE_SESSION_FLAG_KEY, ...)`.
//   - Its entries come from useSessionEntries / ExerciseDetail's displaySets, both of which
//     already merge still-queued writes off the MutationCache. So a record set in a gym basement
//     is badged immediately, by the same code path as one set online. This is deliberately NOT a
//     connectivity branch: nothing here reads useOnlineStatus, and the only thing that varies by
//     mode is the CONTENT of caches this already reads.
//   - Once that session syncs it appears in `history` too, so it is matched by id and REPLACED
//     rather than folded twice -- a double fold would compare the session against itself and
//     silently drop every mark it had just earned.
//
// ⚠️ `history` is Free-tier window-clamped and `exerciseSummary` (which the celebration reads) is
// not. So for a Free household whose all-time best predates the window, a badge can appear here
// without the celebration having fired. That divergence is pre-existing -- it was already true
// between History's badges and the celebration -- and is now visible on one more screen. Fixing it
// means clamping detection, which is the thing FreeTierHistoryWindowTest exists to prevent.
//
// ## Set-level vs session-level
//
// Est. 1RM and top weight belong to one SET, so they badge a set pill. Session volume belongs to
// the whole workout, so it badges the exercise ENTRY header instead -- no single set is the
// answer, and picking one would be a lie. Two lookups, one pass (plus a cheap pre-pass that
// decides each exercise's volume measure -- pounds, reps or seconds -- over its WHOLE history,
// because sessionVolume.js defines the measure per exercise, never per session).
//
// Returns LOOKUPS (never a transformed copy of `history`) so callers can never accidentally pass
// an annotated/filtered session object to startEditingSession, which persists whatever it's given
// wholesale into AppStateContext.

// The key a still-unsynced live session's marks are filed under. A session with no server id has
// no other stable identity, and `null` would collide with every other unsynced thing.
export const LIVE_SESSION_FLAG_KEY = 'live';

// A session with no startedAt is the live one before it has materialized -- chronologically last
// by definition. Sorting it with `new Date(undefined)` yields NaN, which makes the comparator
// non-transitive and the whole fold order-dependent.
function startedAtOrder(session) {
  const t = session?.startedAt ? new Date(session.startedAt).getTime() : NaN;
  return Number.isFinite(t) ? t : Number.POSITIVE_INFINITY;
}

// Oldest first. Two that began at the same moment go by id, as the PRs board and the server order them
// (statsFromHistory.js#newestFirst); by start alone the later one could take the mark from the earlier.
function byStart(a, b) {
  return startedAtOrder(a) - startedAtOrder(b) || idOrder(a) - idOrder(b);
}

function idOrder({ id }) {
  return typeof id === 'number' ? id : Number.POSITIVE_INFINITY;
}

export function buildHistoryPrFlags(history, { liveSession, exerciseId } = {}) {
  const setMarks = new Map();
  const sessionMarks = new Map();

  const sessions = [...(history || [])];
  if (liveSession?.entries?.length) {
    const live = {
      id: liveSession.id ?? LIVE_SESSION_FLAG_KEY,
      startedAt: liveSession.startedAt,
      entries: liveSession.entries,
    };
    // Match on a REAL id only: a null id must never match a history row's null-ish id.
    const at = liveSession.id == null ? -1 : sessions.findIndex((s) => s.id === liveSession.id);
    if (at >= 0) sessions[at] = live;
    else sessions.push(live);
  }
  // history arrives startedAt DESC (most-recent-first, for display); the running-best fold needs
  // ascending order regardless of how the caller's array happens to be sorted.
  sessions.sort(byStart);

  // { [exerciseId]: { est1rm, est1rmTiebreak, bodyweightReps, heaviest, longestDistance, bestPace } } -- one running best per measure per exercise.
  const runningBests = new Map();
  // { [exerciseId]: best session volume so far }, for the session-level marker.
  const runningSessionVolume = new Map();

  // { [exerciseId]: its volume kind over every set in view }. A pre-pass because one loaded set in
  // a LATER session re-reads every earlier one as pounds -- the kind cannot be known mid-fold.
  const setsByExercise = new Map();
  for (const session of sessions) {
    for (const entry of session.entries || []) {
      if (exerciseId != null && entry.exerciseId !== exerciseId) continue;
      const list = setsByExercise.get(entry.exerciseId) || [];
      for (const set of entry.sets || []) list.push(set);
      setsByExercise.set(entry.exerciseId, list);
    }
  }
  const volumeKinds = new Map();
  for (const [id, sets] of setsByExercise) volumeKinds.set(id, volumeKindOf(sets));

  for (const session of sessions) {
    for (const entry of session.entries || []) {
      // The Log screen only ever asks about the exercise on screen. Filtering here rather than at
      // the call site is what keeps this off the hot path as a whole-history walk -- the reason
      // an earlier version of this rule said not to put this derivation on the log screen at all.
      if (exerciseId != null && entry.exerciseId !== exerciseId) continue;
      const best = runningBests.get(entry.exerciseId) || {};
      // entry.sets is already in createdAt-ascending (chronological) order -- it's grouped out of
      // WorkoutSessionService#getHistory's own createdAt-ASC set list -- so no further sort is
      // needed at the set level, only at the session level above.
      const marks = (entry.sets || []).map((set) => {
        const taken = [];
        for (const type of SET_PR_TYPES) {
          const value = SET_MEASURE_VALUE[type](set);
          // `value > 0` is the same self-guarding rule prDetection uses: it is what stops every
          // bodyweight set claiming a top-weight record, with no exercise-type flag involved.
          if (value == null || !canBeRecord(value, set)) continue;
          const prior = best[type];
          const beats = beatsPrior(type, value, set, best);
          if (type === 'est1rm' && isBodyweightReps(set)) {
            // Kept whether or not it is a record: the first one after weighted sets is what the next must beat.
            best.bodyweightReps = Math.max(best.bodyweightReps ?? 0, value);
          } else if (beats) {
            best[type] = value;
            if (type === 'est1rm') best.est1rmTiebreak = rankTiebreak(set);
          }
          if (beats && isRecordMark(type, set, prior)) taken.push(type);
        }
        return taken;
      });
      runningBests.set(entry.exerciseId, best);
      setMarks.set(historyPrFlagKey(session.id, entry.exerciseId), marks);

      // The session-level measure, folded over the same pass. Compared against every EARLIER
      // session only -- this session's own total is what is being tested, exactly as
      // sessionVolume.js#crossesSessionVolume requires of its prior best. The FIRST session of an
      // exercise seeds the running best without taking a mark (takesSessionVolumeRecord's
      // first-workout rule), so a brand-new exercise's entry is not badged for being the only one.
      // An entry with no set whose weight was recorded is not one of the exercise's workouts for the
      // volume record (StatsService#weighed): it neither takes the mark nor seeds the running best.
      if (!(entry.sets || []).some(ranksOnWeight)) continue;
      const volume = sessionVolume(entry.sets, volumeKinds.get(entry.exerciseId));
      const priorVolume = runningSessionVolume.get(entry.exerciseId);
      const sessionTaken = [];
      if (takesSessionVolumeRecord(volume, priorVolume) && canTakeVolumeRecord(entry.sets)) {
        for (const type of SESSION_PR_TYPES) sessionTaken.push(type);
      }
      if (priorVolume == null || volume > priorVolume) {
        runningSessionVolume.set(entry.exerciseId, volume);
      }
      if (sessionTaken.length > 0) {
        sessionMarks.set(historyPrFlagKey(session.id, entry.exerciseId), sessionTaken);
      }
    }
  }

  return { setMarks, sessionMarks };
}

// The exercises that took a record in one workout, by id -- what its badges show, read off the
// same fold, so a line that says "a new best on Bench" can never disagree with the "New PR!" the
// set got or the badge History draws on it. The end-of-workout card's headline and the Routine
// complete screen ask this (workoutHeadline.js).
//
// One exception, the celebration's own: the very first set of an exercise EVER takes every record
// at once (nothing is before it), which is a baseline -- the quiet "First Bench" card -- not a
// best. So a workout that is an exercise's first counts only from its second set on, and only if
// that set beat the first. Session volume never marks a first workout already
// (takesSessionVolumeRecord).
//
// `sessionId` is the workout's id, or null for the live copy of one with no id yet (the key the
// fold files it under). Free's window applies exactly as it does to the badges.
export function workoutRecordExerciseIds(history, sessionId) {
  const sessions = [...(history || [])].sort(byStart);
  const target = sessions.find((s) => s.id === sessionId);
  if (!target) return [];
  const marks = buildHistoryPrFlags(sessions);
  const doneBefore = new Set();
  for (const session of sessions) {
    if (session === target) break;
    for (const entry of session.entries || []) if (entry.sets?.length) doneBefore.add(entry.exerciseId);
  }
  return recordsIn(target, marks, doneBefore).map(({ exerciseId }) => exerciseId);
}

// The rule above for one workout: each exercise that took a record in it, with the last of its sets that did
// (null when only the workout's total did).
function recordsIn(session, { setMarks, sessionMarks }, doneBefore) {
  const records = [];
  for (const entry of session.entries || []) {
    const key = historyPrFlagKey(session.id, entry.exerciseId);
    const firstEver = !doneBefore.has(entry.exerciseId);
    let set = null;
    (setMarks.get(key) || []).forEach((taken, i) => {
      if (taken.length > 0 && !(firstEver && i === 0)) set = entry.sets[i];
    });
    if (set || sessionMarks.has(key)) records.push({ exerciseId: entry.exerciseId, exerciseName: entry.exerciseName, set });
  }
  return records;
}

// The same answer for EVERY workout in one pass, by workout id, for a screen that lists many of them (the Family
// page). A workout with no record has no entry.
export function recordsByWorkout(history) {
  const sessions = [...(history || [])].sort(byStart);
  const marks = buildHistoryPrFlags(sessions);
  const doneBefore = new Set();
  const byWorkout = new Map();
  for (const session of sessions) {
    const records = recordsIn(session, marks, doneBefore);
    if (records.length) byWorkout.set(session.id, records);
    for (const entry of session.entries || []) if (entry.sets?.length) doneBefore.add(entry.exerciseId);
  }
  return byWorkout;
}

export function historyPrFlagKey(sessionId, exerciseId) {
  return `${sessionId}:${exerciseId}`;
}

// The key for the session a person is in right now, whether or not it has a server id yet.
export function liveSessionPrFlagKey(sessionId, exerciseId) {
  return historyPrFlagKey(sessionId ?? LIVE_SESSION_FLAG_KEY, exerciseId);
}
