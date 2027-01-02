import { isTempExerciseId, resolveExerciseId } from '../../lib/exerciseIdMap';
import { formatRestTime } from '../../utils/datetime';
import { FIELD_LIMITS } from '../../utils/fieldLimits';
import { repRange, sameTarget } from '../../utils/formatSet';
import {
  MAIN,
  ROUTINE_STANDARD,
  ROUTINE_TIMED,
  ifDiffering,
  circuitIndexOf,
  circuitsOf,
  isTimedRoutine,
  restOf,
  roundTargets,
  roundsAt,
  roundsOf,
  sectionOf,
  setCountOf,
  SETS_DEFAULT,
  SETS_MAX,
  targetsFor,
  withStepDefaults,
} from '../../utils/timedSteps';
import { overPlan, planBeneath } from '../../utils/planTargets';
import { carriedTarget, writtenStep } from '../../utils/stepAlternatives';
import { sameTag } from '../../utils/workoutType';
import { inPlayOrder, keepingRounds, sameBox, startingTimes } from './draftCircuits';
import { loneSetsAsTargets, setsAsTargets, setsFromTargets, straightSetsApart } from './draftItems';

// The routine builder's draft: everything on the page, kept per person in AppStateContext
// (PERSON_DEFAULTS.routineDraft), which is written to localStorage synchronously. That is what keeps
// it through the trip to the add screen, a reload, an app switch, and swUpdate.js's silent reload
// after a deploy, which can happen on ANY route change -- including that trip (Nate, Dec 3).
//
// Pure functions over a plain object, so the reducer stays pure and every rule here is a unit test.
//
// {
//   routineId: null (a new routine) | number (the routine being edited),
//   name: string,
//   family: boolean,          // the Family switch (phase 2a): shared with the household
//   timed: boolean,           // the Timed switch (phase 3): its steps' settings and targets show
//   editable: boolean,        // may this login change the routine itself (RoutineDto.editable)
//   managedByName: string|null, // who manages a family routine, for the locked page's line
//   rows: [{ key, stepId, exerciseId, targetWeight, targetReps, targetUnit, plan,
//            targetSets, sameTargetSets, targetSetCount,
//            alternatives, chosenExerciseId, loadedChoice, otherTargets, carriedTargets,
//            stepMode, durationSeconds, restAfterSeconds, note }],
//   nextKey: number,          // keys are never reused, and must survive a reload
//   base: { name, family, timed, steps }, // what was loaded, to tell whether anything changed
//   forProgram: true,         // a listed routine being changed for the program being built (`heldEdit`)
// }
//
// Rows are OCCURRENCES, not exercise ids: a routine may list an exercise twice (bench, row, bench),
// so every operation addresses one position by its key (log-screen.md, "Routine stepping is
// index-based"). The targets ride along unread and go back on save: the request is the whole truth
// about the routine, so dropping them would wipe a trainer's numbers on every rename
// (api/routines.js).
//
// `stepId` (phase 1d) is the server's id for a loaded step, null for one added here. It goes back
// on save so the server keeps each step's identity across a reorder -- the sets logged at a step
// and the routine's report hang off it. A draft persisted before step ids has none, and the server
// then matches rows by exercise, in order (RoutineService#keepSteps).
//
// Targets are the active person's OWN (phase 2a, "Your targets": routine_step_targets), never the
// routine's: saving writes them as that person's alone. A step from a build before 2a has no `ownTarget` and
// reads as the person's own, as it always did.
//
// `plan` is the sets and reps somebody else planned for the routine (utils/planTargets.js), and null for whoever
// plans it. It shows wherever a person has no reps of their own (`aimedRow`) and is never saved as theirs: typing a
// weight leaves it be, and typing over the reps makes the whole target theirs (`asOwn`).
//
// A different target each round (V176): `targetSets` holds one target per round, the first always the
// same as the row's own three fields. Null: the one target is for every round. The switch going off
// parks them in `sameTargetSets`, so going back on before saving restores them, until the one target is
// typed over. Rounds past the routine's stay in the list, hidden (lowering Rounds by mistake loses
// nothing), and are dropped on the way out. `targetSets` UNDEFINED is a draft, or a cached routine, from
// a build that didn't know them: it goes back absent, which tells the server to keep what it has.
//
// On a self-paced routine the same list is one target per SET, and `targetSetCount` says how many sets
// (V180; undefined goes back absent for the same reason). Turning Timed on or off changes neither, so each
// kind's numbers are still there when it is turned back.
//
// A range of reps ("6 to 8", V221): `targetRepsMax` is its top, beside `targetReps`, on the row and in each entry of
// `targetSets`. Null: one number. Undefined goes back absent, like `targetSets`.
//
// Alternatives (V182 to V184, utils/stepAlternatives.js). `alternatives` are the routine's own, in order:
// [{ exerciseId, note }]. `chosenExerciseId` is the one THIS person does, null for the step's own, and it is
// personal like the targets, so it is sent only when it was changed here (`loadedChoice`): a "Keep for next
// time" from another device must not be undone by a save that never touched it.
//   ⚠️ A row's five target fields are always for the exercise CHECKED, which is the one the sheet shows, so
// everything that edits a target knows nothing of alternatives. The others' wait in `otherTargets`, by
// exercise id, the step's own among them. An exercise with none of its own starts from the step's sets and
// reps (`carriedTargets: true`): shown, and saved only once one is typed over, so they go on following the
// step's. `alternatives` UNDEFINED is an older draft or cached routine, and goes back absent.
//
// A draft persisted before 2a has no family/editable/managedByName: it reads as an ordinary routine
// this login may change, which is what every routine was then.
//
// Phase 3, timed routines. Each row also carries the step's SHARED settings (stepMode,
// durationSeconds, restAfterSeconds, note: utils/timedSteps.js), which the server stores on the step
// and everyone doing it sees. Like the targets they ride along on every save, Timed on or off:
// turning Timed off HIDES them, it never drops them, so turning it back on loses nothing. A row with
// no mode yet (added while Timed was off, or saved by an older build) gets its defaults the moment
// the routine is timed: when the switch goes on, when a step is added to a timed routine, and on
// the way out (routineRequest), so what the page shows is what is saved. A draft persisted before
// phase 3 has none of these: an ordinary routine with no settings, which is what it was.

// Rounds and sections (V147, the routine builder hand-off). The draft also holds `rounds`,
// `roundRestSeconds` and `roundRestUntilReady`, and each row its `section` (warmup | main | cooldown).
// Rows are kept in section order (warm-up, main, cool-down) after every change, so the page draws
// each section as one run of rows and the request is already in the order the server keeps. A draft
// persisted before sections has none of these: one round, every row main.
//
// Circuits (V206, draftCircuits.js). `circuits` is null while the Workout is one plain group, whose rounds and
// rest are the three fields above; otherwise it is the list, and each Workout row names its own (`circuitId`).
// Undefined is an older draft, like `targetSets` above.

function settingsOf(r) {
  return [r.stepMode ?? null, r.durationSeconds ?? null, r.restAfterSeconds ?? null, r.note ?? null, sectionOf(r)];
}

function roundsPartOf(d) {
  return [roundsOf(d), d?.roundRestSeconds > 0 ? d.roundRestSeconds : null, d?.roundRestUntilReady === true];
}

// Each circuit as it is saved. A plain Workout's only one says its rounds, so turning Timed off and on again,
// which makes a list of it, changes nothing.
function circuitsPartOf(d) {
  const restPart = (seconds, untilReady) => {
    const rest = restOf(seconds, untilReady);
    return rest && [rest.seconds, rest.untilReady];
  };
  return circuitsOf(d).map((c, i, all) => [
    c.name?.trim() || null,
    c.rounds,
    c.oneAtATime === true,
    restPart(c.roundRestSeconds, c.roundRestUntilReady),
    i < all.length - 1 ? restPart(c.restAfterSeconds, c.restAfterUntilReady) : null,
  ]);
}

const circuitPlaceOf = (row, draft) => (sectionOf(row) === MAIN ? circuitIndexOf(row, circuitsOf(draft)) : 0);

// How many targets a row's list is kept to: its rounds, in a timed routine's Workout or a superset, else its
// sets. Rounds never cut the list below the sets it had, which are waiting for Timed, or the group, to go.
function listLength(row, draft) {
  const sets = setCountOf({ targetSetCount: row.targetSetCount, targetSets: isTimedRoutine(draft) ? null : row.targetSets }) ?? 1;
  return Math.max(roundsAt(draft, row), sets);
}

function differingList(row, draft) {
  return ifDiffering(targetsFor(row, listLength(row, draft))) ?? [];
}

function countOf(row, draft) {
  return (isTimedRoutine(draft) ? row.targetSetCount : setCountOf(row)) ?? null;
}

const TARGET_FIELDS = ['targetWeight', 'targetReps', 'targetRepsMax', 'targetUnit', 'targetSets', 'sameTargetSets', 'targetSetCount', 'carriedTargets'];
const NO_TARGET = { targetWeight: null, targetReps: null, targetRepsMax: null, targetUnit: null, targetSets: null, sameTargetSets: null, targetSetCount: null };

const targetFieldsOf = (row) => Object.fromEntries(TARGET_FIELDS.map((field) => [field, row[field]]));

/** The exercise a row's targets are for: the one checked. */
export const checkedExerciseId = (row) => row.chosenExerciseId ?? row.exerciseId;

// The row with its targets sorted by whose they are: the step's own exercise's as the row's five fields, and
// the others' (only those with some of their own) as [exerciseId, targets].
function sortedTargets(row) {
  const byExercise = { ...(row.otherTargets ?? {}), [checkedExerciseId(row)]: targetFieldsOf(row) };
  const { [row.exerciseId]: own, ...others } = byExercise;
  return {
    own: { ...row, ...own },
    others: Object.entries(others)
      .filter(([, targets]) => !targets.carriedTargets)
      .map(([exerciseId, targets]) => [Number(exerciseId), { ...targets, section: row.section }]),
  };
}

function targetPart(r, draft) {
  return [differingList(r, draft).map((t) => [t.targetWeight ?? null, t.targetReps ?? null]), countOf(r, draft)];
}

// The tops of its ranges, apart from the numbers above so a base from before ranges still compares.
function rangePart(r, draft) {
  const top = (t) => repRange(t).high;
  return [top(r), differingList(r, draft).map(top)];
}
const hasRange = (r) => [r, ...(r.targetSets ?? [])].some((t) => t.targetRepsMax > 0);

function stepsOf(rows, draft) {
  return rows.map((row) => {
    const { own: r, others } = sortedTargets(row);
    return [
      r.exerciseId,
      r.targetWeight ?? null,
      r.targetReps ?? null,
      r.targetUnit ?? null,
      ...settingsOf(r),
      ...targetPart(r, draft),
      (r.alternatives ?? []).map((a) => [a.exerciseId, a.note?.trim() || null]),
      r.chosenExerciseId ?? null,
      others.map(([id, t]) => [id, t.targetWeight ?? null, t.targetReps ?? null, ...targetPart(t, draft)]),
      circuitPlaceOf(r, draft),
      [rangePart(r, draft), others.filter(([, t]) => hasRange(t)).map(([id, t]) => [id, rangePart(t, draft)])],
    ];
  });
}

export function draftFromRoutine(routine) {
  const loaded = (routine?.exercises ?? []).map(writtenStep).map((e, i) => {
    const own = e.ownTarget !== false;
    const chosenExerciseId = e.chosen?.exerciseId ?? null;
    const row = {
      key: i + 1,
      stepId: e.id ?? null,
      exerciseId: e.exerciseId,
      targetWeight: own ? (e.targetWeight ?? null) : null,
      targetReps: own ? (e.targetReps ?? null) : null,
      targetRepsMax: own ? e.targetRepsMax : undefined,
      targetUnit: own ? (e.targetUnit ?? null) : null,
      targetSets: own ? e.targetSets : null,
      targetSetCount: own ? e.targetSetCount : null,
      plan: planBeneath(own ? e : NO_TARGET, e.plan),
      stepMode: e.stepMode ?? null,
      durationSeconds: e.durationSeconds ?? null,
      restAfterSeconds: e.restAfterSeconds ?? null,
      note: e.note ?? null,
      section: sectionOf(e),
      circuitId: e.circuitId ?? null,
      alternatives: e.alternatives?.map(({ exerciseId, note }) => ({ exerciseId, note: note ?? null })),
      chosenExerciseId: null,
      loadedChoice: chosenExerciseId,
      otherTargets: Object.fromEntries(
        (e.alternativeTargets ?? []).map(({ exerciseId, ...targets }) => [exerciseId, { ...NO_TARGET, ...targets }]),
      ),
    };
    const kinds = { [e.exerciseId]: e.trackingType, [chosenExerciseId]: e.chosen?.trackingType };
    return checked(row, chosenExerciseId, (id) => ({ trackingType: kinds[id] }));
  });
  const circuits = routine?.circuits?.length > 0 ? routine.circuits : routine && routine.circuits === undefined ? undefined : null;
  const timed = isTimedRoutine(routine);
  const own = {
    name: routine?.name ?? '',
    family: routine?.family === true,
    timed,
    rounds: roundsOf(routine),
    roundRestSeconds: routine?.roundRestSeconds > 0 ? routine.roundRestSeconds : null,
    roundRestUntilReady: routine?.roundRestUntilReady === true,
    ...tagsPartOf(routine),
  };
  const { rows, nextKey, circuits: apart } = loneSetsAsTargets(
    straightSetsApart({ timed, circuits, rows: inPlayOrder(loaded, { circuits }), nextKey: loaded.length + 1 }),
  );
  return {
    routineId: routine?.id ?? null,
    ...own,
    // Absent (a routine cached before 2a) is "yes": the server still refuses, with its own message.
    editable: routine?.editable !== false,
    managedByName: routine?.managedByName ?? null,
    circuits: apart,
    rows,
    nextKey,
    base: { ...own, circuits: apart, steps: stepsOf(rows, { ...own, circuits: apart }) },
  };
}

/** A listed routine to change for the program being built: the program's copy is whoever builds it to change. */
export const draftForProgram = (routine) => ({ ...draftFromRoutine({ ...routine, editable: true, family: false }), forProgram: true });

// The row with another of its exercises checked: the targets on it are put by, and that one's come on.
function checked(row, chosenExerciseId, exerciseOf) {
  const next = chosenExerciseId === row.exerciseId ? null : chosenExerciseId;
  const id = next ?? row.exerciseId;
  if (id === checkedExerciseId(row)) return { ...row, chosenExerciseId: next };
  const otherTargets = { ...(row.otherTargets ?? {}), [checkedExerciseId(row)]: targetFieldsOf(row) };
  let targets = otherTargets[id];
  if (!targets || targets.carriedTargets) {
    const own = otherTargets[row.exerciseId];
    const repsCarry = (exerciseOf?.(id)?.trackingType === 'duration') === (exerciseOf?.(row.exerciseId)?.trackingType === 'duration');
    targets = {
      ...NO_TARGET,
      ...carriedTarget(own, repsCarry),
      carriedTargets: true,
    };
  }
  delete otherTargets[id];
  return { ...row, chosenExerciseId: next, otherTargets, carriedTargets: false, ...targets };
}

/** "The check is only yours": the exercise this person does at a step. */
export function chooseRowExercise(draft, key, exerciseId, exerciseOf) {
  return { ...draft, rows: draft.rows.map((r) => (r.key === key ? checked(r, exerciseId, exerciseOf) : r)) };
}

/**
 * "Replace": another exercise in this one's place. Its time, rest, note, alternatives, circuit and place stay, and the
 * person's sets and reps carry as they do to an alternative, never the weight. A new step to the server (no
 * `stepId`), so nobody else's target or choice for the old exercise comes along. Whoever puts it there plans it, as
 * with a copy (draftItems.js#duplicateRow).
 * `replaces` is the step whose place it takes, so the weeks of a program keep their sets and reps for it.
 */
export function replaceRowExercise(draft, key, exerciseId, exerciseOf) {
  return {
    ...draft,
    rows: draft.rows.map((r) => {
      if (r.key !== key || r.exerciseId === exerciseId) return r;
      const own = checked({ ...asOwn(checked(r, r.exerciseId, exerciseOf)), plan: null }, exerciseId, exerciseOf);
      return {
        ...own,
        exerciseId,
        chosenExerciseId: null,
        stepId: null,
        replaces: r.stepId != null ? { stepId: r.stepId, hold: exerciseOf?.(r.exerciseId)?.trackingType === 'duration' } : r.replaces,
        loadedChoice: null,
        otherTargets: {},
        carriedTargets: false,
        workoutWeights: undefined, // lifted with the old exercise (withWorkoutWeights)
        alternatives: (r.alternatives ?? []).filter((a) => a.exerciseId !== exerciseId),
      };
    }),
  };
}

export const ALTERNATIVES_MAX = 10;

/** "+ Add an alternative", at the end. One already there, or the step's own exercise, changes nothing. */
export function addRowAlternative(draft, key, exerciseId) {
  return {
    ...draft,
    rows: draft.rows.map((r) => {
      const others = r.alternatives ?? [];
      if (r.key !== key || r.exerciseId === exerciseId || others.length >= ALTERNATIVES_MAX || others.some((a) => a.exerciseId === exerciseId)) return r;
      return { ...r, alternatives: [...others, { exerciseId, note: null }] };
    }),
  };
}

// Off the routine. Whoever does it goes on doing it, the person here too: their check stays where it is.
export function removeRowAlternative(draft, key, exerciseId) {
  return {
    ...draft,
    rows: draft.rows.map((r) => (r.key === key ? { ...r, alternatives: (r.alternatives ?? []).filter((a) => a.exerciseId !== exerciseId) } : r)),
  };
}

export function setRowAlternativeNote(draft, key, exerciseId, note) {
  return {
    ...draft,
    rows: draft.rows.map((r) =>
      r.key === key ? { ...r, alternatives: (r.alternatives ?? []).map((a) => (a.exerciseId === exerciseId ? { ...a, note } : a)) } : r,
    ),
  };
}

// A draft persisted by an older build is missing the last fields of its base's steps (a target for each
// round, then a number of sets, then alternatives, then its circuit, then its ranges of reps): it had none.
function baseSteps(draft) {
  return (draft.base?.steps ?? []).map((step) => [...step, ...NO_TARGETS.slice(step.length)]);
}
const NO_TARGETS = stepsOf([{}], {})[0];

// Whether leaving would lose anything. A new routine with nothing typed has nothing to lose.
export function isDraftDirty(draft) {
  if (!draft) return false;
  if (draft.name !== draft.base?.name) return true;
  if (!!draft.family !== !!draft.base?.family) return true;
  if (!!draft.timed !== !!draft.base?.timed) return true;
  const roundsOnly = !draft.circuits && !draft.base?.circuits;
  if (roundsOnly && JSON.stringify(roundsPartOf(draft)) !== JSON.stringify(roundsPartOf(draft.base))) return true;
  if (JSON.stringify(circuitsPartOf(draft)) !== JSON.stringify(circuitsPartOf(draft.base))) return true;
  if (JSON.stringify(tagsPartOf(draft)) !== JSON.stringify(tagsPartOf(draft.base))) return true;
  return JSON.stringify(stepsOf(draft.rows, draft)) !== JSON.stringify(baseSteps(draft));
}

// Whether the routine, as it is now, still is what this draft was made from. Changed on another device meanwhile,
// saving the draft would put those changes back without a word. Not when it already is what this would save: a save
// that arrived while its answer was lost asked about the person's own. Tags an older app never read aren't compared.
export function changedSinceOpened(draft, routine) {
  const now = draftFromRoutine(routine);
  if (draft.base?.tags === undefined) delete now.tags;
  if (draft.base?.suggestedTagOff === undefined) delete now.suggestedTagOff;
  const mine = { ...draft, name: draft.name.trim(), steps: stepsOf(draft.rows, draft) };
  return isDraftDirty({ ...now, base: draft.base }) && isDraftDirty({ ...now, base: mine });
}

export function setDraftName(draft, name) {
  return { ...draft, name };
}

export function setDraftFamily(draft, family) {
  return { ...draft, family: !!family };
}

// The household's tags on the routine, by name, and whether Huddle's suggested type was taken off. Left out where
// this device never read them (a list or a draft kept from before tags): a save then says nothing about them, and
// the server leaves them as they are.
function tagsPartOf(d) {
  return {
    ...(d?.tags ? { tags: [...d.tags].sort() } : {}),
    ...(d?.suggestedTagOff !== undefined ? { suggestedTagOff: d.suggestedTagOff === true } : {}),
  };
}

// A tag tapped on or off. Huddle's `suggestion` is on without being saved, so taking it off is a switch of its own;
// it stays off when the exercises change and another type would be suggested.
export function toggleDraftTag(draft, name, suggestion) {
  const without = (draft.tags ?? []).filter((tag) => !sameTag(tag, name));
  const isSuggestion = sameTag(name, suggestion);
  const on = isSuggestion ? !draft.suggestedTagOff : without.length !== (draft.tags ?? []).length;
  if (isSuggestion) return { ...draft, tags: without, suggestedTagOff: on };
  return { ...draft, tags: on ? without : [...without, name] };
}

// The Timed switch. On, every step with no settings yet takes its defaults (`exerciseOf(exerciseId)`
// is the catalog lookup); off, nothing is lost, only hidden (keepingRounds).
export function setDraftTimed(draft, timed, exerciseOf) {
  const { switched } = draft;
  const now = workoutOf(draft);
  // Switched there and back with nothing changed is as it was, the rests between sets too.
  const back = switched && JSON.stringify(switched.after) === JSON.stringify(now) ? switched.before : null;
  const next = back ? { ...draft, ...back, timed } : timed ? onTheClock(draft, exerciseOf) : { ...keepingRounds(setsAsTargets({ ...draft, rows: draft.rows.map(withoutWorkoutWeights) })), timed: false };
  return { ...next, switched: { before: now, after: workoutOf(next) } };
}

const onTheClock = (draft, exerciseOf) =>
  setsFromTargets({ ...draft, timed: true, rows: draft.rows.map((r) => withWorkoutWeights(withStepDefaults(r, exerciseOf?.(r.exerciseId)))) });

const workoutOf = ({ rows, circuits, rounds, roundRestSeconds, roundRestUntilReady }) => ({ rows, circuits, rounds, roundRestSeconds, roundRestUntilReady });

// A workout being saved as a routine has the weights lifted in it (workoutDraft.js, `workoutWeights`). They are
// targets only while it is Timed, where the player has no other weight to show; self-paced, Log fills in last time's,
// and a target would hold it back. A target somebody set stands, both ways.
function withWorkoutWeights(row) {
  if (!row.workoutWeights?.length || row.chosenExerciseId != null || !hasNoNumbers(row)) return row;
  return { ...row, ...workoutTargets(row) };
}

function withoutWorkoutWeights(row) {
  if (!row.workoutWeights?.length || row.chosenExerciseId != null) return row;
  const filled = workoutTargets(row);
  const untouched =
    sameTarget(row, filled) &&
    row.targetSets?.length === filled.targetSets?.length &&
    (row.targetSets ?? []).every((t, i) => sameTarget(t, filled.targetSets[i]));
  return untouched ? { ...row, targetWeight: null, targetUnit: null, targetSets: null } : row;
}

const workoutTargets = ({ workoutWeights }) => ({ ...workoutWeights[0], targetSets: ifDiffering(workoutWeights) });
const hasNoNumbers = (row) => row.targetWeight == null && row.targetReps == null && !row.targetSets?.length;

function padded(sets, rounds) {
  return [...sets, ...Array.from({ length: Math.max(0, rounds - sets.length) }, () => ({ ...sets[sets.length - 1] }))];
}

// "Use for all steps": this step's rest after, copied to every step in its section, or its circuit.
export function copyRestToSection(draft, key) {
  const source = draft.rows.find((r) => r.key === key);
  if (!source) return draft;
  const rest = source.restAfterSeconds > 0 ? source.restAfterSeconds : null;
  return { ...draft, rows: draft.rows.map((r) => (sameBox(draft, r, source) ? { ...r, restAfterSeconds: rest } : r)) };
}

// What "Use for all steps" did, said under it in the step's sheet (Duet, Dec 11: nothing on the page
// moves when every row already shows that rest). Counted as the rest runs: a section's last step
// rests on nothing. Null when there is nothing to say (a one-step section, an unknown key).
export function copyRestSummary(draft, key) {
  const source = draft.rows.find((r) => r.key === key);
  if (!source) return null;
  const resting = draft.rows.filter((r) => sameBox(draft, r, source)).length - 1;
  if (resting < 1) return null;
  const steps = resting === 1 ? '1 step' : `${resting} steps`;
  return source.restAfterSeconds > 0 ? `Rest ${formatRestTime(source.restAfterSeconds)} set on ${steps}.` : `Rest removed from ${steps}.`;
}

// One step's shared settings: any of stepMode, durationSeconds, restAfterSeconds, note.
export function setRowSettings(draft, key, patch) {
  return { ...draft, rows: draft.rows.map((r) => (r.key === key ? { ...r, ...patch } : r)) };
}

/** A row as its person does it: the plan's sets and reps where they have no reps of their own. */
export function aimedRow(row) {
  const aimed = row.plan ? overPlan(row, row.plan) : null;
  return aimed ? { ...row, ...aimed, planTarget: true } : row;
}

// The same as the person's own, before they type over it.
export function asOwn(row) {
  const { planTarget: _planned, ...own } = aimedRow(row);
  return own;
}
const targetFieldsIn = ({ targetWeight = null, targetReps = null, targetRepsMax, targetUnit = null }) => ({ targetWeight, targetReps, targetRepsMax, targetUnit });
const saysReps = (patch) => patch.targetReps !== undefined || patch.targetRepsMax !== undefined;

// One step's own target, for every round. A typed weight is in the unit given (the account's
// default); a cleared weight clears its unit, the server's pairing rule (RoutineStepTarget#set). Typing
// it is choosing it for every round, so targets the switch had parked are gone.
export function setRowTarget(draft, key, { targetWeight, targetReps, targetRepsMax }, defaultUnit) {
  return {
    ...draft,
    rows: draft.rows.map((row) => {
      if (row.key !== key) return row;
      const r = saysReps({ targetReps, targetRepsMax }) ? asOwn(row) : row;
      const weight = targetWeight === undefined ? r.targetWeight : targetWeight;
      const reps = targetReps === undefined ? r.targetReps : targetReps;
      return {
        ...r,
        targetWeight: weight,
        targetReps: reps,
        targetRepsMax: targetRepsMax === undefined ? r.targetRepsMax : targetRepsMax,
        targetUnit: weight == null ? null : targetWeight === undefined ? (r.targetUnit ?? defaultUnit ?? 'lb') : typedUnit(r, defaultUnit),
        sameTargetSets: null,
        carriedTargets: false,
      };
    }),
  };
}

// The unit a step's targets were written in.
export function targetUnitOf(row) {
  return row.targetUnit ?? row.targetSets?.find((t) => t.targetUnit)?.targetUnit ?? 'lb';
}

// A weight typed now is in the unit the boxes show: the account's (StepTargets.jsx).
const typedUnit = (row, defaultUnit) => defaultUnit ?? targetUnitOf(row);

// The targets a step's sheet draws a line each for, or null where one is for all of them.
export function splitTargets(row, draft) {
  return splitOf(aimedRow(row), draft);
}

function splitOf(row, draft) {
  const rounds = roundsAt(draft, row);
  return isTimedRoutine(draft) || rounds > 1 ? roundTargets(row, rounds) : targetsFor(row, setCountOf(row));
}

// The Sets stepper, and "Add" (which starts at SETS_DEFAULT). A step with a target per set gets one for
// each new set, a copy of its last; sets taken away stay in the list, hidden, until the save.
export function setRowSetCount(draft, key, value = SETS_DEFAULT) {
  const count = Math.max(1, Math.min(SETS_MAX, Math.floor(value) || 1));
  return {
    ...draft,
    rows: draft.rows.map((r) => {
      if (r.key !== key) return r;
      const targetSets = r.targetSets?.length < count ? padded(r.targetSets, count) : r.targetSets;
      return { ...r, targetSetCount: count, targetSets, carriedTargets: false };
    }),
  };
}

/** Whether a step aims for a range of reps, in any round or set. */
export const rowHasRange = hasRange;

// "Rep range". On, every number there is becomes the bottom of one, two apart, which is a range to start from. Off,
// the bottoms stay.
const RANGE_STEP = 2;

export function setRowRange(draft, key, on) {
  const ranged = (t) => {
    const { low } = repRange(t);
    return { ...t, targetReps: low, targetRepsMax: on && low != null ? Math.min(low + RANGE_STEP, FIELD_LIMITS.maxReps) : null };
  };
  return {
    ...draft,
    rows: draft.rows.map((r) =>
      r.key === key ? rangedRow(asOwn(r), ranged) : r,
    ),
  };
}

const rangedRow = (r, ranged) => ({ ...ranged(r), targetSets: r.targetSets?.map(ranged) ?? r.targetSets, sameTargetSets: null, carriedTargets: false });

export function clearRowTarget(draft, key) {
  return { ...draft, rows: draft.rows.map((r) => (r.key === key ? { ...r, ...NO_TARGET, carriedTargets: false } : r)) };
}

// "Different weight and reps each round" (or each set). On, every one starts with the numbers already
// there, or with the ones going off had parked. Off, the first's are for all of them.
export function setRowSplit(draft, key, split) {
  return {
    ...draft,
    rows: draft.rows.map((row) => {
      if (row.key !== key) return row;
      const r = split ? row : asOwn(row);
      // Off on a list with no number of sets keeps how many it was (setCountOf).
      if (!split) return { ...r, targetSets: null, sameTargetSets: r.targetSets ?? null, targetSetCount: countOf(r, draft) ?? r.targetSetCount };
      return { ...r, targetSets: padded(r.sameTargetSets ?? [targetFieldsIn(r)], listLength(aimedRow(r), draft)), sameTargetSets: null };
    }),
  };
}

// One round's or set's target (`index` from 0). The first is also the step's own.
export function setRowRoundTarget(draft, key, index, patch, defaultUnit) {
  return {
    ...draft,
    rows: draft.rows.map((row) => {
      const aimed = aimedRow(row);
      if (row.key !== key || !aimed.targetSets) return row;
      // A weight alone leaves the reps the plan's, though it differs by set and the person's own didn't.
      const r = saysReps(patch) ? asOwn(row) : { ...row, targetSets: row.targetSets ?? [targetFieldsIn(row)] };
      const unit = typedUnit(r, defaultUnit);
      const targetSets = padded(r.targetSets, listLength(aimed, draft)).map((t, i) => {
        if (i !== index) return t;
        const next = { ...t, ...patch };
        return { ...next, targetUnit: next.targetWeight == null ? null : patch.targetWeight === undefined ? (t.targetUnit ?? unit) : unit };
      });
      return { ...r, ...(index === 0 ? targetSets[0] : null), targetSets, carriedTargets: false };
    }),
  };
}

// A row's targets as the server stores them. ⚠️ A weight with no unit is uninterpretable, and the
// database refuses the pairing (CK_routine_step_targets_unit). A loaded row keeps the unit it was
// WRITTEN in. `targetSets` is always sent, empty for one target every round, and `targetSetCount`, 0 for
// no number; undefined (above) is left out of the JSON, and the server keeps what it has.
function targetsOf(row, draft, defaultUnit) {
  const written = (t) => ({
    targetWeight: t.targetWeight ?? null,
    targetReps: repRange(t).low,
    ...(t.targetRepsMax === undefined ? {} : { targetRepsMax: repRange(t).high ?? 0 }),
    targetUnit: t.targetWeight == null ? null : (t.targetUnit ?? defaultUnit ?? 'lb'),
  });
  return {
    ...written(row),
    targetSets: row.targetSets === undefined ? undefined : differingList(row, draft).map(written),
    targetSetCount: countOf(row, draft) ?? (row.targetSetCount === undefined ? undefined : 0),
  };
}

// What a save sends for one row's person: the step's own exercise's targets where they have always been, so
// the server and an older build read them as before, the others' beside them, and the choice if it changed.
// An older draft says nothing of alternatives, and the server keeps what the step has.
function personPart(row, draft, defaultUnit) {
  const { own, others } = sortedTargets(row);
  const known = row.alternatives !== undefined;
  const chosen = row.chosenExerciseId ?? null;
  return {
    ...targetsOf(own, draft, defaultUnit),
    ...(chosen !== (row.loadedChoice ?? null) ? { chosenExerciseId: chosen ?? row.exerciseId } : {}),
    ...(known ? { alternativeTargets: others.map(([exerciseId, t]) => ({ exerciseId, ...targetsOf(t, draft, defaultUnit) })) } : {}),
  };
}

// Appended in the order given -- the order they were ticked ("Add 4", Nate, Dec 3) -- at the end of
// their section (the add screen's Warm-up / Workout / Cool-down; Workout when none is given), or of a circuit in
// it. On a timed routine each takes the times its box shares, else its defaults.
export function appendExercises(draft, exerciseIds, exerciseOf, section = MAIN, circuitId = null) {
  let nextKey = draft.nextKey;
  const at = { section: sectionOf({ section }), index: circuitPlaceOf({ section, circuitId }, draft) };
  const place = { section: at.section, circuitId: at.section === MAIN ? (draft.circuits?.[at.index].id ?? null) : null };
  const times = isTimedRoutine(draft) ? startingTimes(draft, at, exerciseIds.length, exerciseOf) : null;
  const added = exerciseIds.map((exerciseId, i) => {
    const row = {
      key: nextKey++,
      stepId: null,
      exerciseId,
      targetWeight: null,
      targetReps: null,
      targetRepsMax: null,
      targetUnit: null,
      targetSets: null,
      targetSetCount: null,
      alternatives: [],
      stepMode: null,
      durationSeconds: null,
      restAfterSeconds: null,
      note: null,
      ...place,
      ...times?.[i],
    };
    return draft.timed ? withStepDefaults(row, exerciseOf?.(exerciseId)) : row;
  });
  return { ...draft, rows: inPlayOrder([...draft.rows, ...added], draft), nextKey };
}

// The draft's circuits for a save, [] for none. The server gives a new one (still "c12" here) its id. An older
// draft, or one from a routine cached by an older build, doesn't know whether there are any: it says nothing, and
// the server keeps the routine's (RoutineCircuits#complete).
function circuitRequests(draft) {
  if (draft.circuits === undefined) return undefined;
  return (draft.circuits ?? []).map((c) => ({
    id: typeof c.id === 'number' ? c.id : null,
    name: c.name?.trim() || null,
    rounds: c.rounds,
    oneAtATime: c.oneAtATime === true,
    roundRestSeconds: c.roundRestSeconds > 0 ? c.roundRestSeconds : 0,
    roundRestUntilReady: c.roundRestUntilReady === true,
    restAfterSeconds: c.restAfterSeconds > 0 ? c.restAfterSeconds : 0,
    restAfterUntilReady: c.restAfterUntilReady === true,
  }));
}

// The draft with the server's id for every exercise made on this device that has one by now (lib/exerciseIdMap.js),
// and whether any is still waiting for its own: a workout with a new exercise in it, saved as a routine offline.
// The same draft where there is nothing to change.
export function withSavedExercises(draft) {
  if (!draft.rows.some((r) => resolveExerciseId(r.exerciseId) !== r.exerciseId)) return draft;
  return { ...draft, rows: draft.rows.map((r) => ({ ...r, exerciseId: resolveExerciseId(r.exerciseId) })) };
}

export const hasUnsavedExercise = (draft) => withSavedExercises(draft).rows.some((r) => isTempExerciseId(r.exerciseId));

// The create/update request. Duplicates are kept in order: the server stores one row per position.
// `routineType` is always sent: it is what tells the server this build sends the steps' settings,
// which are then the whole truth like the targets (RoutineRequest#sendsStepSettings).
export function routineRequest(draft, defaultUnit, exerciseOf) {
  return {
    name: draft.name.trim(),
    family: !!draft.family,
    routineType: draft.timed ? ROUTINE_TIMED : ROUTINE_STANDARD,
    rounds: roundsOf(draft),
    roundRestSeconds: draft.roundRestSeconds > 0 ? draft.roundRestSeconds : 0,
    roundRestUntilReady: draft.roundRestUntilReady === true,
    circuits: circuitRequests(draft),
    ...tagsPartOf(draft),
    exercises: inPlayOrder(draft.rows, draft).map((r) => {
      const row = draft.timed ? withStepDefaults(r, exerciseOf?.(r.exerciseId)) : r;
      return {
        ...(row.stepId != null ? { id: row.stepId } : {}),
        // A step with an id below 0 is new to the server too (heldEdit).
        ...((row.stepId == null || row.stepId < 0) && row.replaces?.stepId > 0 ? { replacesStepId: row.replaces.stepId } : {}),
        exerciseId: row.exerciseId,
        ...personPart(row, draft, defaultUnit),
        ...(row.alternatives !== undefined
          ? { alternatives: row.alternatives.map(({ exerciseId, note }) => ({ exerciseId, note: note?.trim() ? note.trim() : null })) }
          : {}),
        stepMode: row.stepMode ?? null,
        durationSeconds: row.durationSeconds ?? null,
        restAfterSeconds: row.restAfterSeconds ?? null,
        note: row.note?.trim() ? row.note.trim() : null,
        section: sectionOf(row),
        ...(draft.circuits && sectionOf(row) === MAIN ? { circuit: circuitPlaceOf(row, draft) } : {}),
      };
    }),
  };
}

/**
 * What each exercise put in another's place is now called, from the save's own answer: [{ from, to, repsCarry }], for
 * a program being built with this routine in it (programDraft.js#carryReplaced).
 */
export function replacedSteps(draft, saved, exerciseOf) {
  return inPlayOrder(draft.rows, draft).flatMap((row, i) => {
    const step = saved?.exercises?.[i];
    if (row.stepId != null || !row.replaces || step?.exerciseId !== row.exerciseId) return [];
    const hold = exerciseOf?.(row.exerciseId)?.trackingType === 'duration';
    return [{ from: row.replaces.stepId, to: step.id, repsCarry: hold === row.replaces.hold }];
  });
}

/**
 * A listed routine changed for a program that isn't saved yet (programDraft.js#changeRoutine): nothing goes to the
 * server until the program does, and the routine on the list stays as it is. `draft` opens it again as it was left,
 * `request` is what the program's save sends, `routine` is how it is shown until then, and `replaced` is as
 * replacedSteps gives it. Each new step gets an id of its own, below 0, so the program can set its targets for a week.
 */
export function heldEdit(draft, listed, defaultUnit, exerciseOf) {
  let lowest = Math.min(0, ...draft.rows.map((r) => r.stepId ?? 0));
  const { switched: _switched, ...rest } = draft;
  const named = { ...rest, rows: draft.rows.map((r) => (r.stepId == null ? { ...r, stepId: --lowest } : r)) };
  const request = routineRequest(named, defaultUnit, exerciseOf);
  const rows = inPlayOrder(named.rows, named);
  const { name, family, timed, circuits } = named;
  const base = { name, family, timed, rounds: named.rounds, roundRestSeconds: named.roundRestSeconds, roundRestUntilReady: named.roundRestUntilReady, ...tagsPartOf(named), circuits, steps: stepsOf(named.rows, named) };
  const nameOf = (id) => ({ exerciseName: exerciseOf?.(id)?.name, trackingType: exerciseOf?.(id)?.trackingType ?? null });
  const aimed = (t) => ({ ...t, targetRepsMax: t.targetRepsMax || null, ...(t.targetSets ? { targetSets: t.targetSets.map(aimed) } : {}) });
  const routine = {
    ...listed,
    name: request.name,
    routineType: request.routineType,
    rounds: request.rounds,
    roundRestSeconds: request.roundRestSeconds,
    roundRestUntilReady: request.roundRestUntilReady,
    circuits: circuits ?? [],
    ...tagsPartOf(named),
    exercises: request.exercises.map(({ circuit: _circuit, replacesStepId: _replaces, ...step }, i) => ({
      ...aimed(step),
      ...nameOf(step.exerciseId),
      ownTarget: true,
      plan: rows[i].plan ?? null,
      circuitId: rows[i].circuitId ?? null,
      alternatives: (step.alternatives ?? []).map((a) => ({ ...a, ...nameOf(a.exerciseId) })),
      alternativeTargets: (step.alternativeTargets ?? []).map(aimed),
    })),
  };
  return { draft: { ...named, base }, request, routine, replaced: replacedSteps(draft, routine, exerciseOf) };
}

// A family routine somebody else manages saves only this person's targets
// (PUT .../routines/{id}/targets), one entry per step that has an id. A step with nothing set is
// sent empty-handed, which is what clears it.
export function targetsRequest(draft, defaultUnit) {
  return draft.rows
    .filter((row) => row.stepId != null)
    .map((row) => ({
      stepId: row.stepId,
      ...personPart(row, draft, defaultUnit),
    }));
}

// Each step's targets as `ProgramStepTarget` has them, for one workout of a program (WorkoutNumbers.jsx).
export function stepTargetsOf(draft, defaultUnit) {
  return draft.rows.filter((row) => row.stepId != null).map((row) => ({ stepId: row.stepId, ...targetsOf(row, draft, defaultUnit) }));
}

// A persisted draft from another build, or hand-edited storage: anything not shaped like a draft
// is no draft at all, never a crash during render (axis D in resilience.md).
export function isUsableDraft(draft) {
  return (
    !!draft &&
    typeof draft === 'object' &&
    typeof draft.name === 'string' &&
    Array.isArray(draft.rows) &&
    draft.rows.every((r) => r && r.key != null && r.exerciseId != null) &&
    Number.isFinite(draft.nextKey)
  );
}
