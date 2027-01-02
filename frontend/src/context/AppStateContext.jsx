import { createContext, useContext, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { useAuth } from './AuthContext';
import { loadAppState, saveAppState } from '../lib/appStatePersistence';
import { LOG_PATH, exerciseIdFromPath, isLogScreenPath } from '../components/log/searchRoute';
import { isUsableDraft } from '../components/routines/routineDraft';
import { isUsableProgramDraft } from '../components/programs/programDraft';
import { newId } from '../utils/id';
import { END_ROUTINE_RUN_MUTATION_KEY, enqueueOutboxWrite, queryClient } from '../lib/queryClient';
import { finishProgramWorkout } from '../lib/programEntries';

// Client-only navigation/draft state -- which exercise is selected, active routine progress,
// in-flight weight/reps draft, current tab, etc. The server owns everything else (logged sets,
// sessions, PRs).
//
// Every person gets their OWN independent slice under `byPerson[personId]`; `activePersonId` just
// selects which slice is live. Switching people is a single field change, so one person's
// in-progress state can never bleed into another's. The whole thing is persisted per account to
// IndexedDB and rehydrated on load, so an active routine (and the rest of a person's in-progress
// UI) survives a page reload.

const PERSON_DEFAULTS = {
  // No selectedExerciseId: which exercise is open is the URL (/app/log/exercise/<id>,
  // components/log/useExerciseScreen.js), so Back is the browser's own. A slice persisted before
  // that still carries one; it is ignored. lastLogPath (below) is what brings a person back to it.
  activeRoutineId: null,
  routineIndex: 0,
  // The routine step indexes a set has been logged AT. By position, not exercise id, for the same
  // reason routineIndex is: a routine can repeat an exercise. Read through utils/routineProgress.js.
  routineLoggedSteps: [],
  // The sets logged at each step of this run: [{ id, stepId }], for a target's "2 of 3" and which set's
  // target comes next (utils/routineProgress.js). `id` is the set's own temp id, so a set the Watch and
  // this page both report counts once and a deleted one can be taken out. Recorded at the tap, for the
  // same reason routineLoggedSteps is. Absent on a slice saved before targets had sets.
  routineSets: [],
  // { [step index]: the last of routineSets when that step was last left, or null }: whether anything was logged
  // in its superset or circuit since, which is when Next goes around again (routineProgress.js).
  routineLeftAt: {},
  // { key, index, path, exerciseId }: the step the run `key` was at when the Watch moved it on, and the Log
  // screen this person had open, or null. `exerciseId` is set when the Watch swapped that step: what it was. LogTab follows from it, and a set logged before it has counts at that step. Kept
  // through more moves on the Watch, until the step's own exercise is open here. Absent on an older slice.
  routineMovedFrom: null,
  // When this page last went to another step (ms). A move the Watch made before it, heard of only now because
  // the Watch was out of reach, takes nobody back. Absent on an older slice.
  routineMovedAt: null,
  // Swap, for today: { [step index]: { exerciseId, exerciseName, trackingType } }, over what the person usually
  // does at that step (utils/stepAlternatives.js#routineAsDone). Ends with the run. Absent on an older slice.
  routineSwaps: {},
  // The run of the active routine (phase 1d): { key, routineId, routineName, startedAt, freshWorkout,
  // groupKey }, or null. `groupKey` (phase 2b) is shared by everyone a family routine was started for
  // together ("Who's doing this?"): each person keeps their OWN run and key, and the group key is
  // what records who took part. Absent for a routine started alone.
  // `program` is the program workout it was started from (lib/programEntries.js#runSlot), which ending it with
  // something logged marks as done. Only on a self-paced run: the timed player keeps its own, and its review
  // says whether the workout was saved.
  // The DEVICE names the run with `key` when the routine starts, so starting one needs no signal:
  // every live set logged in it carries the run, and the server opens the run the first time it
  // sees the key. Ending it is one queued END_ROUTINE_RUN write, sent by the provider's watcher
  // whenever this goes away (every path that ends a routine clears it). Here, in this synchronously
  // persisted slice, so the run survives a reload mid-routine.
  routineRun: null,
  // Run keys this device HANDED OFF (phase 6): the person went on following a family routine on their
  // own phone, which now owns their run and ends it itself. Dropping the run here must not queue an
  // END for it, so the run-ending watcher skips these. The last ten, like endedSessions.js.
  handedOffRuns: [],
  // Run keys started on the Apple Watch and taken here (APPLY_WATCH_ROUTINE). The Watch goes on reporting
  // its routine until it hears otherwise, so a run that is over here must not start again. The last ten.
  watchRuns: [],
  // The page that day was opened from in History, for the way back after Done: { dateRange, backTo, backPath }, or null
  // (HistoryTab's handleEdit). Every edit sets it, so it is only ever read while `editingSession` is set.
  editingFrom: null,
  editingSession: null, // { id, startedAt, endedAt } -- the caller already has the full session
  // object in hand when entering edit mode (History's Edit button / the Past Session modal). Only ever
  // the person on screen's: switching person closes it, as leaving Log or reloading does (AppShell), so
  // nobody comes back to an old day still open and logs today's sets into it (Duet, 2026-12-25).
  // null, not a number: "no history yet". Rendered as an em dash, and Log set waits
  // for a number -- see utils/formulas.js#computePrefillDraft for why the old 45 lb default was wrong
  // for every exercise that isn't a barbell lift. Here and in repsDraft, '' is a box its person emptied
  // (utils/typedNumber.js#EMPTIED).
  weightDraft: null,
  repsDraft: 8,
  // The second measure for a duration-tracked exercise (a plank's seconds), sitting beside
  // repsDraft rather than reusing it. An exercise only ever uses one of the two, so one field
  // would have worked -- and would have left a field named `reps` holding seconds, which is how
  // the "(sec)" exercise-name hack this feature replaces went wrong in the first place.
  durationDraft: 30,
  // Cardio's distance beside its time, and the unit it is in ("Distance in", in Customize). Null for
  // every other exercise, and for a distance not entered yet.
  distanceDraft: null,
  distanceUnitDraft: null,
  // A running hold timer's start, as an epoch millisecond timestamp, or null. It lives here rather
  // than only in UIContext because this slice is persisted to localStorage SYNCHRONOUSLY -- so a
  // max hold survives swUpdate.js's silent post-deploy reload instead of being destroyed at 1:55.
  // Storing the START, not the elapsed count, is also what makes the timer immune to iOS
  // suspending interval callbacks while the screen is locked. See UIContext's ticker.
  holdStartedAt: null,
  // The running REST timer's start and its snapshotted target, or null. Here for exactly the same
  // reason holdStartedAt is: this slice is persisted to localStorage SYNCHRONOUSLY, so a rest timer
  // survives swUpdate.js's silent post-deploy reload instead of vanishing. The target is persisted
  // alongside the start because the timer snapshots it (UIContext) rather than re-deriving it -- a
  // resume that recomputed the target would resume against whatever exercise happens to be on
  // screen, not the one that was actually logged.
  restStartedAt: null,
  restTargetSeconds: null,
  // What the drafts above belong to, and where they came from. All of them are written
  // together by SET_DRAFT and must be read together -- see ExerciseDetail's `userOwnsDraft`.
  //
  // These exist because the drafts are per-PERSON state describing a per-EXERCISE value that the
  // person may also have typed by hand. This provider sits above the router (App.jsx), so the
  // drafts outlive ExerciseDetail's unmount when you step back to the picker, and the routine
  // strip swaps the exercise without unmounting it at all. Without a stamp, the previous
  // exercise's numbers stay on screen until the new exercise's summary resolves, and a background
  // refetch can overwrite a weight the person typed.
  draftExerciseId: null, // which exercise these describe; a mismatch reads as "not known yet"
  draftSetCount: 0, // displaySets.length when seeded or logged
  draftSource: 'prefill', // 'prefill' = computed, free to replace | 'user' = typed, protected | 'logged' = typed, protected until that set is in the list
  lastTab: '/app/log', // kept in sync by AppShell as the route changes.
  // The last Log screen this person was on -- the Log page or an open exercise -- kept by
  // SET_LAST_TAB. The Log tab goes back to it, and a relaunch (the App Store app always starts on
  // /app/log) reopens it, as the persisted selection used to. Never the search: only a tap can
  // raise its keyboard.
  lastLogPath: '/app/log',
  lastLogAt: null, // when that was (epoch ms): a day later Log opens on its list (searchRoute.js#logPathNow)
  // When somebody else was last put on screen in their place (epoch ms): "Working out now" on Log forgets
  // an exercise left open an hour ago (utils/workingOutNow.js).
  leftScreenAt: null,
  trendsRangeWeeks: 12,
  // Which series the two Trends metric switchers are plotting. Per person like everything else
  // here: one person drilling into total reps must not retarget someone else's chart.
  // 'workouts' is the default because it is what the tab used to open on: workouts-per-week was a
  // separate chart above this one, so it was the first bars anyone saw. A persisted 'volume' /
  // 'sets' / 'reps' from before the merge still resolves, so nobody's preference is reset.
  trendsWeeklyMetric: 'workouts', // see WEEKLY_METRICS in components/trends/weeklyMetrics.js
  trendsExerciseMetric: 'est1rm', // see EXERCISE_METRICS in components/trends/exerciseMetrics.js
  // How the PRs board is ordered. Per person like the metric switchers above -- one person
  // ranking by est. 1RM must not reorder someone else's board. Unlike the PRs *filter* (local
  // state, deliberately cleared on a person switch -- see useExerciseFilter), a sort is a
  // standing preference, so it persists and survives switching away and back.
  prsSort: 'recent', // see PR_SORTS in utils/prSort.js
  // How this person's Routines list is ordered: 'own' (their own order, the default), 'recent' or
  // 'name' (utils/routineCard.js#ROUTINE_SORTS). Per person, on this device only (Duet, loop 1).
  routineSort: 'own',
  programSort: 'doing', // the same for their programs (utils/programCard.js#PROGRAM_SORTS)
  // Which record the PRs board is showing -- the same five measures the Trends exercise chart
  // plots. Per person for the same reason as prsSort above, and separate from
  // trendsExerciseMetric on purpose: the two screens answer different questions ("what is my
  // best" vs "how is this one lift trending"), so somebody comparing top weights across their
  // whole board should not have that retarget the chart they left on est. 1RM.
  prsMeasure: 'est1rm', // see EXERCISE_METRICS in components/trends/exerciseMetrics.js
  // An in-progress Contact Us message: { category, subject, message }, or null.
  //
  // Per person for the obvious reason -- a half-written message must not appear on someone else's
  // screen when they switch in. Persisted (rather than plain component state) because the two
  // moments a bug report is most likely to be interrupted are the two this slice is built to
  // survive: the app misbehaving, and swUpdate.js's silent post-deploy reload. This slice is
  // written to localStorage SYNCHRONOUSLY, so the draft is durable the instant it changes.
  //
  // Cleared only on a successful send -- never on a failed one, since "the send failed and your
  // text is gone" is precisely the silently-lost outcome the degraded-conditions contract forbids.
  contactDraft: null,

  // A half-written check-in, for exactly the same reason contactDraft exists above it.
  //
  // ⚠️ Writing a check-in is a TIER-3 GATED write, not a durable one: the POST carries no
  // idempotency key, so replaying it from the outbox would record the same weigh-in twice. And a
  // gate over free text WITHOUT a preserved draft is itself the silently-lost outcome the
  // degraded-conditions contract forbids -- refusing offline is only acceptable because nothing
  // typed is thrown away.
  //
  // Per person, because a trainer switching between two clients mid-thought must not carry one
  // client's note onto the other's screen. Cleared only on a successful save.
  checkInDraft: null,

  // The routine being built or edited on the full-page builder (components/routines/routineDraft.js
  // is its shape and every change to it), or null. Saving a routine is a gated write, so the draft
  // is what keeps the person's work when a save is refused offline -- the checkInDraft pairing
  // above. It is also what carries the work across the builder's own trips: to the Add exercises
  // screen and back, a reload, an app switch, and `tryForceUpdate`'s silent reload on the
  // navigation that trip makes. One draft per person; cleared on a save or a Discard.
  routineDraft: null,

  // The program being made or edited (components/programs/programDraft.js), kept for the same reasons.
  programDraft: null,

  // Which body the muscle diagram draws for this person: 'male' | 'female', or null until they
  // choose. Null draws the male body (the About sheet and the Trends muscle map both fall back to
  // it); the About sheet's switch stores a choice. A display preference about the person looking,
  // so it is per person (two people trading one iPad each see their own) and local to the device,
  // like the Trends switchers above -- kept off the server on purpose (Nate, 2026-11-08).
  bodyFigure: null,

  // { [exerciseId]: volumeLb } -- the session-volume figure at which this person was last
  // congratulated for that exercise. A BACKSTOP, not the mechanism.
  //
  // The session-volume celebration is decided by a stateless crossing test
  // (utils/sessionVolume.js#crossesSessionVolume): "did the running total pass the record with THIS
  // set". That is inherently once-per-session, because once you are past the record the running
  // total stays past it. No session id is involved, which is the whole point -- contextSessionId
  // is null for a person's entire offline stretch, so a flag keyed on it would be dead in exactly
  // the modes this feature exists for.
  //
  // This field only guards the one case the crossing test cannot see: log-screen.md warns that
  // displaySets can churn while a multi-set outbox drains, and if a row ever went missing the
  // running total would dip back below the record and re-arm the crossing. Monotonic per
  // exercise, so a repeat is impossible.
  //
  // It needs no clearing between WORKOUTS: a later session has to beat the all-time record, which
  // is >= whatever was last celebrated, so the guard cannot suppress a genuine new record -- and
  // not clearing it is what makes it survive a reload.
  //
  // ⚠️ That argument holds only while records go UP, and a record can go down. Delete or edit down
  // the session that set a volume record and the all-time record falls below this latch, which
  // then suppresses every genuine new record beneath the old high-water mark -- permanently, since
  // this is persisted and nothing else ever cleared it. CLEAR_VOLUME_PR_CELEBRATED re-arms one
  // exercise, and every set edit/delete dispatches it. The crossing test in sessionVolume.js is
  // still the mechanism; re-arming is safe because that test, not this latch, decides.
  //
  // Per person AND per exercise: two people on one iPad, each mid-workout, must not interfere.
  //
  // Each entry is `{ kind, value }` -- volume is pounds, reps or seconds depending on the exercise
  // (utils/sessionVolume.js), and a latch in one kind must not gate a record in another. Bare
  // numbers persisted before kinds existed are read as pounds by sessionVolume.js#latchedVolume,
  // which is exactly what they were, so this needs no SCHEMA_VERSION bump.
  volumePrCelebrated: {},
  // Whether this person has logged a set on this device: "Your first set in Huddle!" shows once, and
  // History can still be on its way when the second exercise's first set is logged.
  hasLogged: false,
};

const initialState = {
  activePersonId: null,
  byPerson: {}, // { [personId]: { ...PERSON_DEFAULTS } }
};

// Patch ONE person's slice, whether or not they are the active person. Almost everything here
// describes what the ACTIVE person is doing and so goes through updateActive below; the exception
// is the rest timer, which is the one piece of per-person state something other than that person's
// own action (a reload) has to be able to reconcile. A no-op for a null id.
function updatePerson(state, id, patch) {
  if (id == null) return state;
  const current = state.byPerson[id] || PERSON_DEFAULTS;
  return { ...state, byPerson: { ...state.byPerson, [id]: { ...current, ...patch } } };
}

// Patch the active person's slice. A no-op if there's no active person yet.
function updateActive(state, patch) {
  return updatePerson(state, state.activePersonId, patch);
}

/** The active person's slice, or an empty object before one exists. */
function activeSlice(state) {
  return state.byPerson[state.activePersonId] ?? {};
}

/** When this page moved, or nothing for a tap on the step it is at already. */
const movedAt = (slice, { index, at }) => (index === slice.routineIndex ? {} : { routineMovedAt: at });

/** The patch that moves a slice's routine to another step, noting where the one it leaves stood. */
function toRoutineStep(slice, index) {
  if (index === slice.routineIndex) return {};
  const sets = slice.routineSets ?? [];
  return { routineIndex: index, routineLeftAt: { ...slice.routineLeftAt, [slice.routineIndex]: sets[sets.length - 1]?.id ?? null } };
}

// Where each person is in the routine they are doing, for the Apple Watch (utils/watchPlan.js), which can
// log for anyone training. The third narrow projection, and only the routine: { run, index, loggedSteps, sets, swaps,
// movedAt }, the last for when it was last touched (hooks/usePutAwayOldRuns.js).
export function selectRoutinePlacesByPerson(byPerson) {
  return Object.fromEntries(
    Object.entries(byPerson)
      .filter(([, slice]) => slice.activeRoutineId != null && slice.routineRun)
      .map(([personId, slice]) => [
        personId,
        { run: slice.routineRun, index: slice.routineIndex, loggedSteps: slice.routineLoggedSteps, sets: slice.routineSets ?? [], swaps: slice.routineSwaps ?? {}, movedAt: slice.routineMovedAt ?? null },
      ]),
  );
}

// The runs taken from the Apple Watch, ended ones included (APPLY_WATCH_ROUTINE).
export function selectWatchRunsByPerson(byPerson) {
  return Object.fromEntries(Object.entries(byPerson).map(([personId, slice]) => [personId, slice.watchRuns ?? []]));
}

// The shape every check-in draft starts from, so a patch against a null draft still produces a
// complete one rather than an object with holes in it.
const EMPTY_CHECK_IN_DRAFT = { bodyWeight: '', note: '', visibleToPerson: true };

// Every person's persisted rest timer, keyed by personId -- the ONE piece of per-person state read
// for EVERY person rather than only the active one.
//
// It has to be: the rest ring on each person's pill is the whole reason the timer is per-person,
// and UIContext (where running timers live) is in-memory, so after a reload this slice is the only
// record that anyone was resting. Reading just the active slice meant a reload blanked exactly the
// rings the feature exists for -- the ones belonging to whoever is NOT holding the device -- and
// they only came back if you happened to switch to that person, which restored their timer as a
// side effect of them becoming active.
//
// Deliberately a narrow projection rather than byPerson itself: nothing else should start reading
// other people's slices, because what a person is doing right now belongs to them.
export function selectRestTimersByPerson(byPerson) {
  return Object.fromEntries(
    Object.entries(byPerson)
      .filter(([, slice]) => slice.restStartedAt)
      .map(([personId, slice]) => [
        personId,
        { startedAt: slice.restStartedAt, targetSeconds: slice.restTargetSeconds ?? null },
      ]),
  );
}

// Who is partway through which routine, keyed by personId: { routineId, routineName, startedAt, logged }. The second
// narrow projection across people, for the same reason as the rest timers: "Who's doing this?" has
// to say that starting a family routine for somebody ends the routine THEY are in (phase 2b), which
// is a fact about a person who is not the one holding the device. With `startedAt` and whether anything is
// logged in it, for whether it is still going (lib/runUnderWay.js); nothing else about another person's slice is read.
export function selectActiveRoutinesByPerson(byPerson) {
  return Object.fromEntries(
    Object.entries(byPerson)
      .filter(([, slice]) => slice.activeRoutineId != null)
      .map(([personId, slice]) => [
        personId,
        {
          routineId: slice.activeRoutineId,
          routineName: slice.routineRun?.routineName ?? null,
          startedAt: slice.routineRun?.startedAt ?? null,
          logged: slice.routineLoggedSteps?.length > 0,
        },
      ]),
  );
}

// The exercise each person has open on Log and when they were last on screen, for "Working out now"
// (utils/workingOutNow.js): handing the phone over is when the next person wants to know. The fourth narrow
// projection, and only the exercise: none of anybody's numbers.
export function selectOpenExercisesByPerson(byPerson) {
  return Object.fromEntries(
    Object.entries(byPerson)
      .map(([personId, slice]) => [personId, { exerciseId: exerciseIdFromPath(slice.lastLogPath ?? ''), leftScreenAt: slice.leftScreenAt ?? null }])
      .filter(([, open]) => open.exerciseId != null && open.leftScreenAt != null),
  );
}

// A past workout left open by this person, closed: their Log tab opens on the Log page next, not on an
// exercise that was being added to that day.
function closeEditor(state, personId) {
  if (personId == null || !state.byPerson[personId]?.editingSession) return state;
  return updatePerson(state, personId, { editingSession: null, lastLogPath: LOG_PATH });
}

// Exported (alongside initialState/PERSON_DEFAULTS) so the reducer's transitions can be unit
// tested directly without rendering a component tree.
export { initialState, PERSON_DEFAULTS };
export function reducer(state, action) {
  switch (action.type) {
    case 'HYDRATE': {
      // Replace wholesale from persisted (or empty) state -- also clears any in-memory slice left
      // over from a previously logged-in account on this device.
      const byPerson = action.byPerson ?? {};
      // On a fresh login (action.resetTab), every person starts back on Log rather than resuming
      // wherever they were last -- that "resume last screen" behavior is only correct for a
      // mid-session reload, which never sets resetTab.
      //
      // PERSON_DEFAULTS underlays every restored slice so a field added to it AFTER a slice was
      // persisted hydrates as its default instead of `undefined`. Without this, adding a field
      // here silently ships an undefined to every existing user until they touch the control that
      // sets it -- which is how the Trends weekly-metric switcher blanked the page on hover.
      // See docs/incidents/2026-08-08-trends-hover-blank-page.md.
      const finalByPerson = Object.fromEntries(
        Object.entries(byPerson).map(([id, slice]) => [
          id,
          { ...PERSON_DEFAULTS, ...slice, ...(action.resetTab ? { lastTab: '/app/log', lastLogPath: '/app/log' } : {}) },
        ]),
      );
      return { activePersonId: action.activePersonId ?? null, byPerson: finalByPerson };
    }
    case 'RECONCILE_PEOPLE': {
      // Drop slices for people no longer in the account, and null out activePersonId if the active
      // person was removed (AppShell then auto-selects). Returns the same state ref when there's
      // nothing to change, so it's safe to run on every people-list update without looping.
      const valid = new Set(action.personIds.map(Number));
      const entries = Object.entries(state.byPerson);
      const kept = entries.filter(([id]) => valid.has(Number(id)));
      const activeOk = state.activePersonId == null || valid.has(Number(state.activePersonId));
      if (kept.length === entries.length && activeOk) return state;
      return {
        ...state,
        byPerson: Object.fromEntries(kept),
        activePersonId: activeOk ? state.activePersonId : null,
      };
    }
    case 'SELECT_PERSON': {
      if (action.personId === state.activePersonId) return state;
      const byPerson = state.byPerson[action.personId]
        ? state.byPerson
        : { ...state.byPerson, [action.personId]: { ...PERSON_DEFAULTS } };
      const left = updatePerson({ ...state, byPerson }, state.activePersonId, { leftScreenAt: action.at ?? null });
      const next = { ...left, activePersonId: action.personId };
      // Both ends of the switch: a slice saved before the switch closed editors may still hold one.
      return [state.activePersonId, action.personId].reduce(closeEditor, next);
    }
    case 'SET_LAST_TAB':
      return updateActive(state, {
        lastTab: action.path,
        ...(isLogScreenPath(action.path) ? { lastLogPath: action.path, lastLogAt: action.at ?? null } : {}),
      });
    // Where the Log tab goes next, without going there: the Log page after ending a workout off the
    // Log tab (what clearing the selection used to do), or the tour putting back what it walked over.
    case 'SET_LAST_LOG_PATH':
      return updateActive(state, { lastLogPath: isLogScreenPath(action.path) ? action.path : LOG_PATH });
    case 'SET_TRENDS_RANGE':
      return updateActive(state, { trendsRangeWeeks: action.weeks });
    case 'SET_TRENDS_WEEKLY_METRIC':
      return updateActive(state, { trendsWeeklyMetric: action.metric });
    case 'SET_TRENDS_EXERCISE_METRIC':
      return updateActive(state, { trendsExerciseMetric: action.metric });
    case 'SET_PRS_SORT':
      return updateActive(state, { prsSort: action.sort });
    case 'SET_ROUTINE_SORT':
      return updateActive(state, { routineSort: action.sort });
    case 'SET_PROGRAM_SORT':
      return updateActive(state, { programSort: action.sort });
    case 'SET_PRS_MEASURE':
      return updateActive(state, { prsMeasure: action.measure });
    case 'SET_BODY_FIGURE':
      return updateActive(state, { bodyFigure: action.figure === 'female' ? 'female' : 'male' });
    // Re-arm ONE exercise's volume-celebration latch, because the record it was holding may no
    // longer exist: editing a set down or deleting one lowers the all-time best, and a latch left
    // at the old value silently suppresses every later record below it. Scoped to the exercise
    // whose sets changed -- clearing the whole map would re-fire celebrations for exercises
    // nothing touched.
    case 'CLEAR_VOLUME_PR_CELEBRATED': {
      if (action.exerciseId == null) return state;
      const current = state.byPerson[state.activePersonId]?.volumePrCelebrated || {};
      if (!(action.exerciseId in current)) return state;
      const next = { ...current };
      delete next[action.exerciseId];
      return updateActive(state, { volumePrCelebrated: next });
    }
    case 'RECORD_HAS_LOGGED':
      return state.byPerson[state.activePersonId]?.hasLogged ? state : updateActive(state, { hasLogged: true });
    // Merges rather than replaces -- one exercise's latch must never clear another's, and a
    // person can move between exercises freely within one workout.
    case 'RECORD_VOLUME_PR_CELEBRATED': {
      if (action.exerciseId == null) return state;
      const current = state.byPerson[state.activePersonId]?.volumePrCelebrated || {};
      return updateActive(state, {
        volumePrCelebrated: { ...current, [action.exerciseId]: action.latch },
      });
    }
    // One action for both numbers and the whole stamp, deliberately not two. Independent
    // weight/reps writes let a partial update stamp the new exercise while the OTHER field still
    // holds the previous exercise's value -- the same "this number isn't yours" bug this stamp
    // exists to prevent, just one field at a time. Writing all five together makes that
    // unrepresentable. Callers pass what is currently on screen for the field they aren't changing
    // (see ExerciseDetail's commitDraft).
    case 'SET_DRAFT':
      return updateActive(state, {
        weightDraft: action.weight,
        repsDraft: action.reps,
        durationDraft: action.durationSeconds,
        distanceDraft: action.distance ?? null,
        distanceUnitDraft: action.distanceUnit ?? null,
        draftExerciseId: action.exerciseId,
        draftSetCount: action.setCount,
        draftSource: action.source,
      });
    // The workout it was typed for is over, and it was never logged: the next one starts from its own numbers (Nate,
    // 2027-01-02). Never at a change of units or exercise, where a typed number stays.
    case 'FORGET_DRAFT':
      return state.byPerson[action.personId]?.draftSource === 'user'
        ? updatePerson(state, action.personId, { draftExerciseId: null, draftSource: 'prefill' })
        : state;
    // Separate from SET_DRAFT on purpose: starting or stopping a hold says nothing about who owns
    // the drafts, so it must not restamp draftSource/draftExerciseId. The value the timer produces
    // is committed through SET_DRAFT like any other typed number.
    case 'SET_HOLD_STARTED_AT':
      return updateActive(state, { holdStartedAt: action.startedAt });
    // Both fields are written together, always -- a start with no target resumes against the app
    // default instead of the target that was actually in force when the set was logged.
    //
    // Targets a person explicitly, defaulting to the active one. STARTING a timer is always the
    // active person (they just logged a set), but DISCARDING an expired one on boot is not: that
    // runs for every household member at once, and updateActive could only ever reach one of them.
    case 'SET_REST_TIMER':
      return updatePerson(state, action.personId ?? state.activePersonId, {
        restStartedAt: action.startedAt ?? null,
        restTargetSeconds: action.startedAt ? (action.targetSeconds ?? null) : null,
      });
    // For the active person, or (the timed routine player, phase 4) the one person named.
    case 'START_ROUTINE':
      return updatePerson(state, action.personId ?? state.activePersonId, {
        activeRoutineId: action.routineId,
        routineIndex: 0,
        routineLoggedSteps: [],
        routineSets: [],
        routineLeftAt: {},
        routineSwaps: {},
        routineRun: action.run ?? null,
        // A routine is today's. Started with a past workout open, its sets went to neither place the
        // person expected, so starting one closes the editor, whatever started it (Siri included).
        editingSession: null,
      });
    // The timed routine player (phase 4) records WHEN a person's run ended -- the moment the routine
    // finished or End was tapped -- on the run itself, while it is still running here. The run-ending
    // watcher then sends that time, however much later the review is saved and the run cleared. Only
    // ever onto the run it names.
    case 'STAMP_ROUTINE_RUN_ENDED': {
      const slice = state.byPerson[action.personId];
      // The first stamp stays. Without a time the stamp is taken back: the run plays again (TimedPlayContext).
      if (!slice?.routineRun || slice.routineRun.key !== action.key || !slice.routineRun.endedAt === !action.endedAt) return state;
      return updatePerson(state, action.personId, { routineRun: { ...slice.routineRun, endedAt: action.endedAt ?? undefined } });
    }
    // Ends one named person's routine, whoever is on screen (the player's review ends everyone's).
    // Only the run it names: a person who has since started something else keeps it.
    case 'END_ROUTINE_FOR': {
      const slice = state.byPerson[action.personId];
      if (!slice?.routineRun || slice.routineRun.key !== action.key) return state;
      return updatePerson(state, action.personId, {
        activeRoutineId: null,
        routineIndex: 0,
        routineLoggedSteps: [],
        routineSets: [],
        routineLeftAt: {},
        routineSwaps: {},
        routineRun: null,
      });
    }
    // Phase 6: the person now follows this run on their own phone. Their routine leaves this device
    // as END_ROUTINE_FOR would, but the key is remembered so the watcher sends no END (their phone
    // will, when they save their review there).
    case 'HAND_OFF_ROUTINE_RUN': {
      const slice = state.byPerson[action.personId];
      if (!slice?.routineRun || slice.routineRun.key !== action.key) return state;
      return updatePerson(state, action.personId, {
        activeRoutineId: null,
        routineIndex: 0,
        routineLoggedSteps: [],
        routineSets: [],
        routineLeftAt: {},
        routineSwaps: {},
        routineRun: null,
        handedOffRuns: [...(slice.handedOffRuns ?? []).filter((k) => k !== action.key), action.key].slice(-10),
      });
    }
    // A family routine started for several people at once (phase 2b, "Who's doing this?"). Each
    // picked person's slice gets the routine exactly as START_ROUTINE gives the active person one,
    // with their own run (own key, the shared group key). Everyone but the person holding the device
    // is sent to the first step when they are switched to: their last Log screen becomes it.
    // `activePersonId` names who is on screen afterwards (the starter, or the first picked person
    // when the starter didn't tick themselves); AppShell's person-switch navigation then opens their
    // lastTab, the first step.
    case 'START_ROUTINE_TOGETHER': {
      let next = state;
      for (const { personId, run, firstPath = action.firstPath } of action.starts) {
        const patch = { activeRoutineId: action.routineId, routineIndex: 0, routineLoggedSteps: [], routineSets: [], routineLeftAt: {}, routineSwaps: {}, routineRun: run, editingSession: null };
        // Holding the device = the person on screen when Start was tapped, who stays where they are. Not
        // the person the start switches TO: started only for Max, Max was taken for the holder, got no
        // first step, and the switch left the phone on Routines (Duet, Dec 17).
        const holdingDevice = state.activePersonId != null && String(personId) === String(state.activePersonId);
        // The first step's screen, or the timed player's (which is not a Log screen, so the Log tab's
        // own place is left alone).
        if (!holdingDevice && firstPath) {
          patch.lastTab = firstPath;
          if (isLogScreenPath(firstPath)) patch.lastLogPath = firstPath;
        }
        next = updatePerson(next, personId, patch);
      }
      if (action.activePersonId != null && String(action.activePersonId) !== String(state.activePersonId)) {
        next = { ...next, activePersonId: action.activePersonId };
      }
      return next;
    }
    // The Apple Watch moved a person through their routine while this page was frozen, or started one
    // (lib/native/watch.js). A run already here takes the Watch's place in it, and keeps every step
    // logged on either. A run not here was started on the Watch: it is taken only if it is the newer of
    // the two, so an answer that arrives late can't bring back a routine since replaced. A run handed to
    // another phone, or already ended here, stays gone.
    case 'APPLY_WATCH_ROUTINE': {
      const slice = state.byPerson[action.personId] ?? PERSON_DEFAULTS;
      const { run, loggedSteps } = action;
      // Whichever device moved, or swapped, last. An older Watch app doesn't say when.
      const isOld = slice.routineRun?.key === run.key && action.movedAt < slice.routineMovedAt;
      const index = isOld ? slice.routineIndex : action.index;
      const newSwaps = (action.swaps ?? []).filter((s) => !(s.at < slice.routineSwaps?.[s.index]?.at) && String(slice.routineSwaps?.[s.index]?.exerciseId ?? s.from) !== String(s.exerciseId));
      const routineSwaps = { ...slice.routineSwaps };
      for (const { index: step, exerciseId, exerciseName, hold, at } of newSwaps) {
        routineSwaps[step] = { exerciseId, exerciseName, trackingType: hold ? 'duration' : 'strength', at };
      }
      if (!run?.key || (slice.handedOffRuns ?? []).includes(run.key)) return state;
      if (slice.routineRun?.key === run.key) {
        const logged = [...new Set([...slice.routineLoggedSteps, ...loggedSteps])];
        // The Watch's own move counts as the last one too. Without it, a tap made out of reach and delivered after a
        // newer one was taken as news, and both devices went back to where it said (watchSim).
        const heard = action.movedAt > (slice.routineMovedAt ?? 0);
        if (slice.routineIndex === index && logged.length === slice.routineLoggedSteps.length && newSwaps.length === 0) {
          return heard ? updatePerson(state, action.personId, { routineMovedAt: action.movedAt }) : state;
        }
        const kept = slice.routineMovedFrom?.key === run.key ? slice.routineMovedFrom : null;
        const left = kept ?? { key: run.key, index: slice.routineIndex, path: slice.lastLogPath };
        const swapped = newSwaps.find((s) => s.index === left.index);
        const movedFrom = swapped ? { exerciseId: swapped.from, ...left } : left;
        return updatePerson(state, action.personId, {
          ...toRoutineStep(slice, index),
          ...(slice.routineIndex === index && !swapped ? {} : { routineMovedFrom: movedFrom }),
          routineLoggedSteps: logged,
          ...(newSwaps.length > 0 ? { routineSwaps } : {}),
          ...(heard ? { routineMovedAt: action.movedAt } : {}),
        });
      }
      if (!action.startedOnWatch || (slice.watchRuns ?? []).includes(run.key)) return state;
      if (slice.routineRun && Date.parse(slice.routineRun.startedAt) >= Date.parse(run.startedAt)) return state;
      return updatePerson(state, action.personId, {
        activeRoutineId: run.routineId,
        routineIndex: index,
        routineLoggedSteps: [...loggedSteps],
        routineSets: [],
        routineLeftAt: {},
        routineSwaps: Object.fromEntries(newSwaps.map((s) => [s.index, routineSwaps[s.index]])),
        routineRun: run,
        watchRuns: [...(slice.watchRuns ?? []), run.key].slice(-10),
      });
    }
    // A routine started by a build from before runs (phase 1d) and still active after the update:
    // give it a run now, so its remaining sets are counted. Only ever fills an empty one.
    case 'ADOPT_ROUTINE_RUN': {
      const slice = state.byPerson[action.personId];
      if (!slice || slice.activeRoutineId == null || slice.routineRun) return state;
      return updatePerson(state, action.personId, {
        routineRun: { key: action.key, routineId: slice.activeRoutineId, routineName: null, startedAt: action.startedAt },
      });
    }
    // Routine position only. The exercise for the step is opened by the caller's navigation
    // (useExerciseScreen), since which exercise is open is the URL.
    case 'JUMP_TO_ROUTINE_INDEX':
      return updateActive(state, { ...toRoutineStep(activeSlice(state), action.index), routineMovedFrom: null, ...movedAt(activeSlice(state), action) });
    // The caller decides where "next" is (utils/routineProgress.js skips steps already done); a
    // null nextIndex finishes the routine.
    case 'NEXT_EXERCISE_IN_ROUTINE':
      if (action.nextIndex != null) {
        return updateActive(state, { ...toRoutineStep(activeSlice(state), action.nextIndex), routineMovedFrom: null, routineMovedAt: action.at });
      }
      return updateActive(state, {
        activeRoutineId: null,
        routineIndex: 0,
        routineLoggedSteps: [],
        routineSets: [],
        routineLeftAt: {},
        routineSwaps: {},
        routineRun: null,
      });
    case 'END_ROUTINE':
      return updateActive(state, { activeRoutineId: null, routineIndex: 0, routineLoggedSteps: [], routineSets: [], routineLeftAt: {}, routineSwaps: {}, routineRun: null });
    // Another exercise at one step, for this run. Sets already logged there still count for the step.
    case 'SWAP_ROUTINE_STEP': {
      const active = state.byPerson[state.activePersonId] || PERSON_DEFAULTS;
      return updateActive(state, { routineSwaps: { ...active.routineSwaps, [action.index]: { ...action.exercise, at: action.at } } });
    }
    case 'RECORD_ROUTINE_STEP_LOGGED': {
      const active = state.byPerson[state.activePersonId] || PERSON_DEFAULTS;
      const known = active.routineLoggedSteps.includes(action.index);
      if (known && !action.set) return state;
      return updateActive(state, {
        routineLoggedSteps: known ? active.routineLoggedSteps : [...active.routineLoggedSteps, action.index],
        routineSets: action.set ? [...(active.routineSets ?? []), action.set] : (active.routineSets ?? []),
      });
    }
    // `stepIds` are the same steps' ids, whose sets go with them.
    case 'FORGET_ROUTINE_STEPS_LOGGED': {
      const active = state.byPerson[state.activePersonId] || PERSON_DEFAULTS;
      const kept = active.routineLoggedSteps.filter((index) => !action.indexes.includes(index));
      if (kept.length === active.routineLoggedSteps.length) return state;
      const routineSets = (active.routineSets ?? []).filter((s) => !(action.stepIds ?? []).includes(s.stepId));
      return updateActive(state, { routineLoggedSteps: kept, routineSets });
    }
    // One set deleted. With none left at its step (`index`), the step is not done either.
    case 'FORGET_ROUTINE_SET': {
      const personId = action.personId ?? state.activePersonId;
      const active = state.byPerson[personId] || PERSON_DEFAULTS;
      const sets = active.routineSets ?? [];
      const gone = sets.find((s) => s.id === action.id);
      if (!gone) return state;
      const routineSets = sets.filter((s) => s !== gone);
      const left = routineSets.some((s) => s.stepId === gone.stepId);
      return updatePerson(state, personId, {
        routineSets,
        routineLoggedSteps: left ? active.routineLoggedSteps : active.routineLoggedSteps.filter((i) => i !== action.index),
      });
    }
    // One marked as a warm-up, or not one after all. It stays in the list, so taking the mark off counts it
    // at its step again (routineProgress.js).
    case 'MARK_ROUTINE_SET': {
      const active = activeSlice(state);
      const sets = active.routineSets ?? [];
      if (!sets.some((s) => s.id === action.id)) return state;
      return updateActive(state, { routineSets: sets.map((s) => (s.id === action.id ? { ...s, warmup: action.warmup } : s)) });
    }
    // Sets the Apple Watch logged, or took back, in the run this person is in here. Offered more than
    // once, so by id.
    case 'APPLY_WATCH_ROUTINE_SETS': {
      const slice = state.byPerson[action.personId];
      const key = slice?.routineRun?.key;
      if (!key) return state;
      let sets = slice.routineSets ?? [];
      for (const { id, runKey, stepId, exerciseId, undone } of action.sets) {
        if (runKey !== key || stepId == null) continue;
        const held = sets.some((s) => s.id === id);
        if (undone && held) sets = sets.filter((s) => s.id !== id);
        else if (!undone && !held) sets = [...sets, { id, stepId, ...(exerciseId == null ? {} : { exerciseId }) }];
      }
      return sets === (slice.routineSets ?? sets) ? state : updatePerson(state, action.personId, { routineSets: sets });
    }
    case 'START_EDITING_SESSION':
      return updateActive(state, { editingSession: action.session, editingFrom: action.from ?? null, lastLogPath: LOG_PATH });
    // The server's answer to a time change in the Date and time sheet. It lands a round trip after
    // the tap, by which time Done may have been tapped or another person switched to: so it goes to
    // the person it was asked for (never "whoever is active now"), and only while that person is
    // still editing that same workout. Applied unconditionally it reopened the frame after Done, or
    // put one person's workout in another's frame.
    case 'UPDATE_EDITING_SESSION': {
      const personId = action.personId ?? state.activePersonId;
      const editing = state.byPerson[personId]?.editingSession;
      if (!editing || !action.session || String(editing.id) !== String(action.session.id)) return state;
      return updatePerson(state, personId, { editingSession: action.session });
    }
    case 'DONE_EDITING_SESSION':
      return updateActive(state, { editingSession: null, lastLogPath: LOG_PATH });
    case 'SET_CONTACT_DRAFT':
      return updateActive(state, { contactDraft: action.draft });
    case 'CLEAR_CONTACT_DRAFT':
      return updateActive(state, { contactDraft: null });
    // ⚠️ MERGES A PATCH AGAINST THE CURRENT DRAFT, rather than replacing it wholesale.
    //
    // Every field on this form is its own onChange, and each one used to spread `...draft` from its
    // own render closure. Two changes landing in the same tick therefore clobbered each other: the
    // second wrote a draft built from the state as it was BEFORE the first, silently discarding it.
    // A person typing and then ticking a box fast enough -- or Playwright, which is always that
    // fast -- lost whatever they typed, and the Save button went back to disabled with no
    // explanation. The reducer is the only place that reliably knows the current value, so the
    // merge belongs here.
    case 'SET_CHECK_IN_DRAFT':
      return updateActive(state, {
        checkInDraft: { ...(EMPTY_CHECK_IN_DRAFT), ...activeSlice(state).checkInDraft, ...action.patch },
      });
    case 'CLEAR_CHECK_IN_DRAFT':
      return updateActive(state, { checkInDraft: null });
    case 'SET_ROUTINE_DRAFT':
      return updateActive(state, { routineDraft: action.draft ?? null });
    // A change is a function of the CURRENT draft, applied here for the reason SET_CHECK_IN_DRAFT
    // merges here: two quick changes (add, then a reorder) must each see the other. Nothing to
    // change, or a draft from a build that no longer reads, leaves the state as it is.
    case 'UPDATE_ROUTINE_DRAFT': {
      const current = activeSlice(state)?.routineDraft;
      if (!isUsableDraft(current)) return state;
      const next = action.fn(current);
      return next === current ? state : updateActive(state, { routineDraft: next });
    }
    case 'CLEAR_ROUTINE_DRAFT':
      return updateActive(state, { routineDraft: null });
    case 'SET_PROGRAM_DRAFT': {
      // Changes to a routine for that program have nowhere to go without it (routineDraft.js#heldEdit).
      const unfinished = !action.draft && activeSlice(state)?.routineDraft?.forProgram === true;
      return updateActive(state, { programDraft: action.draft ?? null, ...(unfinished ? { routineDraft: null } : {}) });
    }
    case 'UPDATE_PROGRAM_DRAFT': {
      const current = activeSlice(state)?.programDraft;
      if (!isUsableProgramDraft(current)) return state;
      const next = action.fn(current);
      return next === current ? state : updateActive(state, { programDraft: next });
    }
    default:
      return state;
  }
}

const AppStateContext = createContext(null);

export function AppStateProvider({ children }) {
  const { status, account, user, people, freshLogin } = useAuth();
  const [state, dispatch] = useReducer(reducer, initialState);
  // WHICH account's slice is currently in `state`, not merely "did a hydration finish". A plain
  // boolean could not answer the question ProtectedRoute actually asks, because the
  // not-authenticated branch below sets it too: on the very first render after `status` flipped to
  // 'authenticated', the boolean was still `true` from the signed-out case while `state` was still
  // `initialState`. ProtectedRoute let <Outlet/> through on that render, AppShell found no active
  // person and returned null -- an empty #root, which is the one outcome
  // .claude/rules/resilience.md rules out. Comparing account ids closes that frame by
  // construction. `undefined` (no hydration yet) can never equal a real accountId; `null` is a
  // real value here, since an offline boot from a snapshot with no account still hydrates.
  //
  // ⚠️ Scoped to the LOGIN, not the account. Two members of one household have different persisted
  // slices under the same accountId, so an account-only comparison reports "already hydrated" the
  // instant member B signs in after member A -- letting <Outlet/> through against A's restored
  // state, which is the same one-frame-early render this gate exists to prevent, one identity
  // dimension over.
  const [hydratedScope, setHydratedScope] = useState(undefined);
  const accountId = account?.id ?? null;
  const userId = user?.id ?? null;
  // A plain string so the comparison stays a `===`. `undefined` (never hydrated) can never equal
  // it; `null` account is a real value, since an offline boot from a snapshot with no account
  // still hydrates.
  const scopeKey = accountId == null ? null : `${accountId}:${userId ?? ''}`;
  const hydrated = status !== 'authenticated' || hydratedScope === scopeKey;

  // Rehydrate this account's persisted per-person state once we know which account we're in.
  // First paint is gated on this completing (ProtectedRoute shows the AppShell skeleton) so a
  // restored routine/tab is there on the first render, never popped in a beat later.
  useEffect(() => {
    let cancelled = false;
    if (status !== 'authenticated') return undefined; // nothing to hydrate on login/public pages
    loadAppState(accountId, userId)
      // loadAppState swallows every storage failure internally and resolves to null, so this can't
      // currently reject. Belt-and-braces anyway: an unhandled rejection here would leave
      // `hydrated` false forever, which ProtectedRoute renders as a skeleton that never resolves.
      .catch(() => null)
      .then((loaded) => {
        if (cancelled) return;
        dispatch({
          type: 'HYDRATE',
          activePersonId: loaded?.activePersonId ?? null,
          byPerson: loaded?.byPerson ?? {},
          resetTab: freshLogin,
        });
        setHydratedScope(scopeKey);
      });
    return () => {
      cancelled = true;
    };
    // freshLogin deliberately excluded -- it's read once via closure at the moment `status` flips to
    // 'authenticated' (set synchronously alongside status in the same login()/confirmEmail() call), so
    // including it would needlessly re-run this effect (and flash the hydrate skeleton) whenever the
    // online-reconcile effect later resets `freshLogin` to falsy on the same authenticated session.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    // userId/scopeKey belong here: a member signing in after a sibling changes neither status
    // nor accountId, and without them the effect would never re-run to load THEIR slice.
  }, [status, accountId, userId, scopeKey]);

  // Prune slices for removed people (and recover a dangling activePersonId) whenever the people
  // list changes, and right after hydration.
  useEffect(() => {
    if (status === 'authenticated' && hydrated) {
      dispatch({ type: 'RECONCILE_PEOPLE', personIds: people.map((p) => p.id) });
    }
  }, [people, status, hydrated]);

  // Persist on every change once hydrated, so we never clobber the stored copy with the empty
  // initial state before hydration has run. Written IMMEDIATELY (no debounce) because a reload can
  // arrive at any point after an action -- a routine-position jump, a tab switch -- including one
  // the person never asked for (`swUpdate.js` force-reloads on navigation whenever a new build
  // exists, i.e. always just after a deploy).
  //
  // `saveAppState` is SYNCHRONOUS (see appStatePersistence.js). That is what makes "written
  // immediately" actually mean written: once this line returns, the snapshot is durable, so there
  // is no in-flight write for a teardown to interrupt and nothing to flush on `pagehide` -- an
  // unload handler cannot await, which is why the previous IndexedDB-backed version could not close
  // this race no matter where the write was fired from.
  useEffect(() => {
    if (status !== 'authenticated' || !hydrated) return;
    saveAppState(accountId, userId, { activePersonId: state.activePersonId, byPerson: state.byPerson });
  }, [state, accountId, userId, status, hydrated]);

  // Ending a routine run (phase 1d): ONE watcher, not a call at each of the places a routine ends
  // (Finish, End routine, End workout, starting another routine, the gone-routine cleanup). When a
  // person's run key goes away, by whatever path, the end is queued once, as an ordinary durable
  // write, so it is the same with or without a signal. Compared only within one hydrated login:
  // hydrating, switching login and pruning a removed person are not a routine ending.
  const previousRunsRef = useRef(null);
  useEffect(() => {
    if (status !== 'authenticated' || !hydrated) {
      previousRunsRef.current = null;
      return;
    }
    const runs = {};
    for (const [id, slice] of Object.entries(state.byPerson)) {
      if (slice?.routineRun?.key) {
        runs[id] = { run: slice.routineRun, logged: slice.routineLoggedSteps?.length > 0 || slice.routineSets?.length > 0 };
      }
    }
    const previous = previousRunsRef.current;
    previousRunsRef.current = { scopeKey, runs };
    if (!previous || previous.scopeKey !== scopeKey) return;
    for (const [id, { run, logged }] of Object.entries(previous.runs)) {
      const slice = state.byPerson[id];
      if (!slice || slice.routineRun?.key === run.key) continue;
      if ((slice.handedOffRuns ?? []).includes(run.key)) continue;
      enqueueOutboxWrite(END_ROUTINE_RUN_MUTATION_KEY, {
        personId: Number(id),
        key: run.key,
        routineName: run.routineName ?? null,
        // A run the timed routine player stamped ends when the routine did, not when its review was
        // saved (STAMP_ROUTINE_RUN_ENDED).
        endedAt: run.endedAt ?? new Date().toISOString(),
      });
      // Its place in a program moves on, unless nothing was done in it.
      if (run.program && logged) finishProgramWorkout(queryClient, id, run, run.endedAt);
    }
  }, [state.byPerson, status, hydrated, scopeKey]);

  // A routine left running by a build from before runs: give it one once hydrated (see
  // ADOPT_ROUTINE_RUN). The key is minted here, not in the reducer, which must stay pure.
  useEffect(() => {
    if (status !== 'authenticated' || !hydrated) return;
    for (const [id, slice] of Object.entries(state.byPerson)) {
      if (slice?.activeRoutineId != null && !slice.routineRun) {
        dispatch({ type: 'ADOPT_ROUTINE_RUN', personId: id, key: newId(), startedAt: new Date().toISOString() });
      }
    }
  }, [state.byPerson, status, hydrated]);

  const actions = useMemo(
    () => ({
      selectPerson: (personId) => dispatch({ type: 'SELECT_PERSON', personId, at: Date.now() }),
      setLastTab: (path) => dispatch({ type: 'SET_LAST_TAB', path, at: Date.now() }),
      setLastLogPath: (path) => dispatch({ type: 'SET_LAST_LOG_PATH', path }),
      setTrendsRange: (weeks) => dispatch({ type: 'SET_TRENDS_RANGE', weeks }),
      setTrendsWeeklyMetric: (metric) => dispatch({ type: 'SET_TRENDS_WEEKLY_METRIC', metric }),
      setTrendsExerciseMetric: (metric) => dispatch({ type: 'SET_TRENDS_EXERCISE_METRIC', metric }),
      setPrsSort: (sort) => dispatch({ type: 'SET_PRS_SORT', sort }),
      setRoutineSort: (sort) => dispatch({ type: 'SET_ROUTINE_SORT', sort }),
      setProgramSort: (sort) => dispatch({ type: 'SET_PROGRAM_SORT', sort }),
      setPrsMeasure: (measure) => dispatch({ type: 'SET_PRS_MEASURE', measure }),
      setBodyFigure: (figure) => dispatch({ type: 'SET_BODY_FIGURE', figure }),
      recordHasLogged: () => dispatch({ type: 'RECORD_HAS_LOGGED' }),
      recordVolumePrCelebrated: (exerciseId, latch) =>
        dispatch({ type: 'RECORD_VOLUME_PR_CELEBRATED', exerciseId, latch }),
      clearVolumePrCelebrated: (exerciseId) =>
        dispatch({ type: 'CLEAR_VOLUME_PR_CELEBRATED', exerciseId }),
      setDraft: ({ exerciseId, weight, reps, durationSeconds, distance, distanceUnit, setCount, source }) =>
        dispatch({ type: 'SET_DRAFT', exerciseId, weight, reps, durationSeconds, distance, distanceUnit, setCount, source }),
      forgetDraft: (personId) => dispatch({ type: 'FORGET_DRAFT', personId }),
      setHoldStartedAt: (startedAt) => dispatch({ type: 'SET_HOLD_STARTED_AT', startedAt }),
      setRestTimer: (options) =>
        dispatch({
          type: 'SET_REST_TIMER',
          personId: options?.personId ?? null,
          startedAt: options?.startedAt ?? null,
          targetSeconds: options?.targetSeconds ?? null,
        }),
      // The run is named HERE, on the device, so starting a routine needs no connection (phase 1d).
      // `freshWorkout`: no workout was under way when it started, so the workout is the routine
      // and nothing else -- ending both then closes the routine's sheet, with no workout card
      // after it (EndWorkoutSheet). Recorded at the tap, from what the caller's live session says.
      // A run without it (restored from an older build, or adopted) reads as false, which only
      // ever shows the card: the safe side.
      // The timed routine player (phase 4) names the run itself (`key`, `startedAt`) so its own record
      // of the run carries the same key, and may name the person (`personId`); otherwise both are
      // minted here, for the active person, as always.
      // A `groupKey` puts the run in a family run's group (someone joining it in the player).
      startRoutine: (
        routineId,
        { routineName = null, freshWorkout = false, key = null, personId = null, startedAt = null, groupKey = null, program = null } = {},
      ) =>
        dispatch({
          type: 'START_ROUTINE',
          routineId,
          personId,
          run: {
            key: key ?? newId(),
            routineId,
            routineName,
            startedAt: startedAt ?? new Date().toISOString(),
            freshWorkout,
            ...(groupKey ? { groupKey } : {}),
            ...(program ? { program } : {}),
          },
        }),
      // Phase 2b: one Start for everyone ticked on "Who's doing this?". `people` is
      // [{ personId, freshWorkout }]; each gets their own run key, all one group key, all named here
      // on the device so it needs no connection, exactly as startRoutine. `firstPath` is the routine's
      // first step; `activePersonId` is who is on screen afterwards.
      // The timed routine player passes its own `groupKey`, `startedAt` and each person's `key`, as
      // startRoutine above.
      startRoutineTogether: (
        routineId,
        { routineName = null, people, firstPath = null, activePersonId = null, groupKey = null, startedAt = null },
      ) => {
        const group = groupKey ?? newId();
        const at = startedAt ?? new Date().toISOString();
        dispatch({
          type: 'START_ROUTINE_TOGETHER',
          routineId,
          firstPath,
          activePersonId,
          starts: people.map(({ personId, freshWorkout = false, key = null, firstPath: theirs, program = null }) => ({
            personId,
            // Their own first exercise, where they do another one at the first step.
            ...(theirs ? { firstPath: theirs } : {}),
            run: { key: key ?? newId(), routineId, routineName, startedAt: at, freshWorkout, groupKey: group, ...(program ? { program } : {}) },
          })),
        });
      },
      applyWatchRoutine: (change) => dispatch({ type: 'APPLY_WATCH_ROUTINE', ...change }),
      stampRoutineRunEnded: (personId, key, endedAt) =>
        dispatch({ type: 'STAMP_ROUTINE_RUN_ENDED', personId, key, endedAt }),
      endRoutineFor: (personId, key) => dispatch({ type: 'END_ROUTINE_FOR', personId, key }),
      handOffRoutineRun: (personId, key) => dispatch({ type: 'HAND_OFF_ROUTINE_RUN', personId, key }),
      jumpToRoutineIndex: (index) => dispatch({ type: 'JUMP_TO_ROUTINE_INDEX', index, at: Date.now() }),
      nextExerciseInRoutine: (nextIndex) => dispatch({ type: 'NEXT_EXERCISE_IN_ROUTINE', nextIndex, at: Date.now() }),
      endRoutine: () => dispatch({ type: 'END_ROUTINE' }),
      swapRoutineStep: (index, exercise) => dispatch({ type: 'SWAP_ROUTINE_STEP', index, exercise, at: Date.now() }),
      recordRoutineStepLogged: (index, set = null) => dispatch({ type: 'RECORD_ROUTINE_STEP_LOGGED', index, set }),
      forgetRoutineStepsLogged: (indexes, stepIds) => dispatch({ type: 'FORGET_ROUTINE_STEPS_LOGGED', indexes, stepIds }),
      forgetRoutineSet: (id, index, personId) => dispatch({ type: 'FORGET_ROUTINE_SET', id, index, personId }),
      markRoutineSet: (id, warmup) => dispatch({ type: 'MARK_ROUTINE_SET', id, warmup }),
      applyWatchRoutineSets: (personId, sets) => dispatch({ type: 'APPLY_WATCH_ROUTINE_SETS', personId, sets }),
      startEditingSession: (session, from = null) => dispatch({ type: 'START_EDITING_SESSION', session, from }),
      updateEditingSession: (session, personId) => dispatch({ type: 'UPDATE_EDITING_SESSION', session, personId }),
      doneEditingSession: () => dispatch({ type: 'DONE_EDITING_SESSION' }),
      setContactDraft: (draft) => dispatch({ type: 'SET_CONTACT_DRAFT', draft }),
      clearContactDraft: () => dispatch({ type: 'CLEAR_CONTACT_DRAFT' }),
      // Takes a PATCH, not a whole draft -- see the reducer. A caller passing a full object still
      // works, since a full object is a patch over every field.
      setCheckInDraft: (patch) => dispatch({ type: 'SET_CHECK_IN_DRAFT', patch }),
      clearCheckInDraft: () => dispatch({ type: 'CLEAR_CHECK_IN_DRAFT' }),
      setRoutineDraft: (draft) => dispatch({ type: 'SET_ROUTINE_DRAFT', draft }),
      updateRoutineDraft: (fn) => dispatch({ type: 'UPDATE_ROUTINE_DRAFT', fn }),
      clearRoutineDraft: () => dispatch({ type: 'CLEAR_ROUTINE_DRAFT' }),
      setProgramDraft: (draft) => dispatch({ type: 'SET_PROGRAM_DRAFT', draft }),
      updateProgramDraft: (fn) => dispatch({ type: 'UPDATE_PROGRAM_DRAFT', fn }),
      clearProgramDraft: () => dispatch({ type: 'SET_PROGRAM_DRAFT', draft: null }),
    }),
    [],
  );

  // Expose the ACTIVE person's slice flattened to the top level, so consumers read
  // `weightDraft`, `lastLogPath`, etc. exactly as before -- the byPerson model is an
  // internal implementation detail.
  const active = state.byPerson[state.activePersonId] || PERSON_DEFAULTS;

  // See selectRestTimersByPerson above for why this one projection spans every person.
  const restTimersByPerson = useMemo(() => selectRestTimersByPerson(state.byPerson), [state.byPerson]);
  const activeRoutinesByPerson = useMemo(() => selectActiveRoutinesByPerson(state.byPerson), [state.byPerson]);
  const routinePlacesByPerson = useMemo(() => selectRoutinePlacesByPerson(state.byPerson), [state.byPerson]);
  const openExercisesByPerson = useMemo(() => selectOpenExercisesByPerson(state.byPerson), [state.byPerson]);
  const watchRunsByPerson = useMemo(() => selectWatchRunsByPerson(state.byPerson), [state.byPerson]);

  const value = useMemo(
    () => ({
      activePersonId: state.activePersonId,
      hydrated,
      restTimersByPerson,
      activeRoutinesByPerson,
      routinePlacesByPerson,
      watchRunsByPerson,
      openExercisesByPerson,
      ...active,
      ...actions,
    }),
    [state.activePersonId, hydrated, restTimersByPerson, activeRoutinesByPerson, routinePlacesByPerson, watchRunsByPerson, openExercisesByPerson, active, actions],
  );

  return <AppStateContext.Provider value={value}>{children}</AppStateContext.Provider>;
}

export function useAppState() {
  const ctx = useContext(AppStateContext);
  if (!ctx) throw new Error('useAppState must be used within AppStateProvider');
  return ctx;
}
