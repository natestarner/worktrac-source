import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import TagsRow, { TagsSheet, hasOwnTags, tagsLine } from './TagsRow';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { DndContext, DragOverlay, PointerSensor, closestCenter, useSensor, useSensors } from '@dnd-kit/core';
import { SortableContext, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { useQueryClient } from '@tanstack/react-query';
import { useAppState } from '../../context/AppStateContext';
import { queryKeys } from '../../api/queryKeys';
import { alternativesLine, writtenStep } from '../../utils/stepAlternatives';
import { useAuth } from '../../context/AuthContext';
import { useUI } from '../../context/UIContext';
import { useRoutines } from '../../hooks/useRoutines';
import { useExercises } from '../../hooks/useExercises';
import { usePersonExercises } from '../../hooks/usePersonExercises';
import { useGatedMutation } from '../../hooks/useGatedMutation';
import { useGoBack } from '../../hooks/useGoBack';
import { useAccountAccess } from '../../hooks/useAccountAccess';
import { createRoutine, saveRoutineTargets, updateRoutine } from '../../api/routines';
import { keepRoutinesView } from '../../lib/routinesView';
import { changingHere } from '../../lib/routineSeen';
import { EARLY_ACCESS, hasEarlyAccess } from '../../utils/earlyAccess';
import { namesText } from '../../utils/groupRun';
import { programBuilderPath } from '../programs/programRoutes';
import { accountVocab } from '../../utils/accountVocab';
import { FIELD_LIMITS } from '../../utils/fieldLimits';
import { exerciseMuscles, muscleName } from '../../utils/muscles';
import { formatRestTime } from '../../utils/datetime';
import { targetIn } from '../../utils/formulas';
import {
  CIRCUIT_ROUNDS_MAX,
  COUNTDOWN,
  COUNTDOWN_SECONDS,
  MAIN,
  SECTION_NAMES,
  STEP_NOTE_MAX,
  SUPERSET_OR_CIRCUIT,
  UNTIL_DONE,
  countsSets,
  groupsOf,
  hasSections,
  holdSeconds,
  isTimeExercise,
  namesSections,
  needsTime,
  ownSets,
  repeatsText,
  restAfterCircuit,
  restText,
  roundRestOf,
  roundsAt,
  roundsOf,
  routineTotalLines,
  sectionOf,
  stepSummary,
  stepTargetText,
  withStepDefaults,
} from '../../utils/timedSteps';
import BackLink from '../shared/BackLink';
import Button from '../shared/Button';
import Switch from '../shared/Switch';
import ExerciseThumb from '../shared/ExerciseThumb';
import Facts from '../shared/Facts';
import IconButton from '../shared/IconButton';
import Input from '../shared/Input';
import SectionLabel from '../shared/SectionLabel';
import SegmentedToggle from '../shared/SegmentedToggle';
import Skeleton from '../shared/Skeleton';
import DurationPickerSheet from '../shared/DurationPickerSheet';
import Modal from '../shared/Modal';
import { POINTER_SENSOR_OPTIONS, dragInstructions } from '../shared/dragRows';
import { OtherExercises } from '../swap/ExerciseOptions';
import { IconCheck, IconChevronRight, IconGripVertical, IconInfo, IconMinus, IconPlus, IconSwap } from '../shared/icons';
import { StepSheetHead } from './RoutineParts';
import { EMPTY_CIRCUIT, SelfPacedBoxes, TimedBoxes, boxOf, droppedBetween, nextName, titleOf, unusedExtras } from './BuilderBoxes';
import CircuitSheet, { CircuitTimeSheet } from './CircuitSheet';
import MoreOptions from './MoreOptions';
import SettingButton, { AddRow } from './SettingButton';
import { ExercisePreviewSheet } from '../exercise/ExercisePreview';
import StepAlternatives from './StepAlternatives';
import { SetTargets, TimedTargets, optionalTargets } from './StepTargets';
import { MAX_ROUTINE_EXERCISES, routineFullMessage } from './routineLimits';
import { refreshProgramLists, usePrograms } from '../../hooks/usePrograms';
import { addWorkouts, carryReplaced, changeRoutine, draftRoutines, editedRoutine, isWaitingFor } from '../programs/programDraft';
import RoutineExercisePicker from './RoutineExercisePicker';
import { duplicateRow, moveRow, moveRowBetween, moveRowByOne, placeRow, removeRow, setRowSets, ungroupCircuit } from './draftItems';
import {
  NEW_CIRCUIT,
  OWN,
  addCircuit,
  dropEmptyCircuit,
  duplicateCircuit,
  endOf,
  groupsWithEmpty,
  moveCircuit,
  plainEnd,
  putBack,
  removeCircuit,
  rowsInCircuit,
  sameBox,
  setCircuit,
  setEmptyCircuit,
  setEvery,
  startCircuit,
  withoutEmpty,
} from './draftCircuits';
import {
  addRowAlternative,
  appendExercises,
  aimedRow,
  checkedExerciseId,
  changedSinceOpened,
  chooseRowExercise,
  clearRowTarget,
  copyRestSummary,
  copyRestToSection,
  draftForProgram,
  draftFromRoutine,
  heldEdit,
  replaceRowExercise,
  replacedSteps,
  hasUnsavedExercise,
  isDraftDirty,
  isUsableDraft,
  removeRowAlternative,
  routineRequest,
  setDraftFamily,
  setRowAlternativeNote,
  setDraftName,
  setDraftTimed,
  setRowRoundTarget,
  setRowRange,
  setRowSetCount,
  setRowSettings,
  setRowSplit,
  setRowTarget,
  splitTargets,
  targetsRequest,
  withSavedExercises,
} from './routineDraft';
import { canShareWithFamily } from '../../utils/familyRoutines';
import { fetchRoutines } from '../../lib/routineList';
import { suggestedType } from '../../utils/workoutType';
import { ROUTINES_PATH, addExercisesPath, builderPath, builderRouteFromPath, builderState } from './routineRoutes';

// The routine builder: building or editing a routine is its own PAGE (Nate, Dec 3), and adding
// exercises is a second screen of it (RoutineExercisePicker), reached by "+ Add exercises" and left
// by "Add N" or Cancel. It replaced RoutineFormModal, a dialog that held the routine, the search and
// the results in one scrolling panel.
//
// ⚠️ Everything on the page is the person's DRAFT (AppStateContext's routineDraft, written to
// localStorage synchronously), never this component's state. That is what keeps it through the trip
// to the add screen, a reload, an app switch, a person switch and back, and swUpdate.js's silent
// reload after a deploy -- which can land on ANY route change, the add-screen trip included. Local
// state here is only what a reload may forget: which rows are expanded, a drag in progress, the
// errors shown after a refused save.
//
// One draft per person, for one routine at a time. A draft with changes is never replaced without
// asking: the Routines list offers "Continue" / "Discard" for it, asks before starting another,
// and this page sends a route that names a different routine back to the draft's own while its
// draft has changes (so a deep link or a stale tab can't drop one silently).
//
// ⚠️ "One builder" (the plan): later phases add to this page, they don't rebuild it. The settings
// card at the top is where a routine's own switches go (Family, Timed), and a step row expands for
// that step's settings. The card holds the name and (phase 2a) the Family switch; an expanded row
// holds the exercise's muscles and (2a) the person's own targets for that step.
//
// Phase 2a, family routines. A routine this login may not change (RoutineDto.editable false: a
// family routine somebody else manages) opens LOCKED: its steps are shown without grips, Remove or
// Add exercises, a line says who manages it, and only the person's own targets can be changed,
// saved through their own endpoint. The Family switch and the target fields are offered only to a
// household with early access to family routines (utils/earlyAccess.js), so everyone else sees
// exactly today's builder; the plan keeps targets hidden on routines that aren't timed until that
// feature returns, so showing them is part of what early access tries out. The switch is offered
// only where the household can share at all: two or more people, and members who see each other
// (never on a Pro practice with private clients, where the server refuses it).
//
// Phase 3, timed routines. The Timed switch sits under Family, offered to a household with early
// access to timed routines (and kept on a routine that is already timed). On, the steps show their
// SHARED settings (utils/timedSteps.js): a collapsed row has a one-line summary ("6:00", "Until done
// · 135 lb × 10", or the amber "Set time"), a step with rest after it has its own "Rest 1:00" row,
// and tapping a step opens Countdown or Until done, its time, Your targets, Rest after, a step note
// and Duplicate. Times use the Log screen's own min:sec sheet (DurationPickerSheet), never a second
// wheel. The page's total sits under the title. Off, the page is exactly today's routine and the
// settings stay in the draft, hidden. Everyone's own targets show on a timed routine.
//
// Rounds and circuits (V206, "the calmer builder", Nate, Dec 27: one builder that starts simple, never a Basic
// and an Advanced one). The list is boxes (BuilderBoxes.jsx) with their settings on a sheet (CircuitSheet.jsx);
// what a routine doesn't use yet is under More options (MoreOptions.jsx), and on a step's sheet it is one
// "Add" row. Everything it can do is still there: nothing may be dropped from it without Nate.
//
// Saving is Tier-3 (createRoutine/updateRoutine are not idempotent, so never queued), through
// useGatedMutation. A refused or failed save keeps the page and the draft exactly as they were.
export default function RoutineBuilder() {
  const location = useLocation();
  const navigate = useNavigate();
  const goBack = useGoBack(ROUTINES_PATH);
  const route = builderRouteFromPath(location.pathname);
  const { activePersonId, routineDraft, setRoutineDraft, updateRoutineDraft, clearRoutineDraft, programDraft, updateProgramDraft } = useAppState();
  const { account, people } = useAuth();
  const { selfPersonId } = useAccountAccess();
  const { showToast, openConfirm } = useUI();
  const { routines: listed, everyRoutine: routines, loading: routinesLoading, refetch: refetchRoutines } = useRoutines(activePersonId);
  const { exercises: catalog, loading: catalogLoading, unavailable: catalogUnavailable, refetch: refetchCatalog } = useExercises();
  const { exercises: personExercises, refetch: refetchPersonExercises } = usePersonExercises(activePersonId);
  const { programs } = usePrograms(activePersonId);
  const { run } = useGatedMutation();
  const queryClient = useQueryClient();

  const routineId = route?.routineId ?? null;
  // Below 0: a program's further copy of a listed one, before its first save (programDraft.js, `again`).
  const routine = routineId == null ? null : [...routines, ...(routineId < 0 ? draftRoutines(programDraft, listed) : [])].find((r) => r.id === routineId) ?? null;
  const usable = isUsableDraft(routineDraft);
  // Changing a routine of the person's own for the program being built. It is that program's copy that changes, with
  // the program's save, so nothing here goes to the server, and it is another draft than the routine's own.
  const forProgram = location.state?.fromProgram?.forProgram === true && isWaitingFor(programDraft, routineId);
  const draftHere = usable && routineDraft.routineId === routineId && (routineDraft.forProgram === true) === forProgram;
  const draftElsewhereDirty = usable && !draftHere && isDraftDirty(routineDraft);
  const draft = draftHere ? routineDraft : null;

  // Set on the way out (a save, a discard), so the seeding below doesn't start a fresh draft in the
  // render between clearing this one and the navigation landing.
  const leavingRef = useRef(false);

  // Whether this page is still on screen. A save takes a round trip, and someone who taps another
  // tab meanwhile must not be pulled back to the Routines list when it lands (the same guard as
  // BillingTab's onScreenRef).
  const onScreenRef = useRef(true);
  useEffect(() => {
    onScreenRef.current = true;
    return () => {
      onScreenRef.current = false;
    };
  }, []);

  // Opened again with nothing changed in it, it is the routine as it is today (ProgramBuilder.jsx, the same).
  const openingRef = useRef(true);

  // Start this page's draft when there isn't one for it: from the routine being edited (once the
  // list has it), or empty for a new one. A draft with changes for some OTHER routine is never
  // replaced here -- the page goes back to that draft instead (below).
  useEffect(() => {
    if (leavingRef.current || !route || draftHere || draftElsewhereDirty) return;
    if (routineId == null || routine) openingRef.current = false; // made from it just now
    if (routineId == null) setRoutineDraft(draftFromRoutine(null));
    else if (!routine) return;
    else if (forProgram) setRoutineDraft(programDraft.changed?.[routineId]?.draft ?? draftForProgram(routine));
    else setRoutineDraft(draftFromRoutine(routine));
  }, [route, draftHere, draftElsewhereDirty, routineId, routine, forProgram, programDraft, setRoutineDraft]);

  useEffect(() => {
    if (leavingRef.current || !draftElsewhereDirty) return;
    navigate(builderPath(routineDraft.routineId), { replace: true, state: builderState(routineDraft) });
  }, [draftElsewhereDirty, routineDraft, navigate]);

  useEffect(() => {
    if (!openingRef.current || !draft || !routine) return;
    openingRef.current = false;
    if (!forProgram && !isDraftDirty(draft)) setRoutineDraft(draftFromRoutine(routine));
  }, [draft, routine, forProgram, setRoutineDraft]);

  // An exercise made offline gets its real id when it is saved, and the catalog's row changes to it then: the
  // draft's row follows, or it loses its name and picture.
  useEffect(() => {
    if (draftHere && withSavedExercises(routineDraft) !== routineDraft) updateRoutineDraft(withSavedExercises);
  }, [draftHere, routineDraft, catalog, updateRoutineDraft]);

  // Opened from a list scrolled down, it would otherwise open part way down too, as a routine's page did.
  useLayoutEffect(() => {
    window.scrollTo(0, 0);
  }, []);

  const [nameError, setNameError] = useState(false);
  const [exercisesError, setExercisesError] = useState(null); // the sentence, or null
  const nameInputRef = useRef(null);

  // Checked BEFORE the gated save, so a missing name or exercise shows its message without the
  // button flashing its saving state first (lower test pass, Dec 4).
  function handleSave() {
    if (!draft.editable) return saveTargets(targetsRequest(draft, account?.defaultUnit));
    if (hasUnsavedExercise(draft)) {
      showToast('A new exercise in this routine is still being saved. Try again in a moment.');
      return;
    }
    const request = routineRequest(withSavedExercises(draft), account?.defaultUnit, exerciseOf);
    if (!request.name || request.exercises.length === 0) {
      setNameError(!request.name);
      setExercisesError(request.exercises.length === 0 ? 'Add at least one exercise.' : null);
      if (!request.name) nameInputRef.current?.focus();
      return;
    }
    // The add screen stops at the limit, but Duplicate can pass it. The server's own refusal read
    // "exercises cannot hold more than 100 exercises" (Duet, 2026-12-25).
    if (request.exercises.length > MAX_ROUTINE_EXERCISES) {
      showToast(routineFullMessage(request.exercises.length - MAX_ROUTINE_EXERCISES));
      return;
    }
    if (forProgram) {
      if (isDraftDirty(draft)) updateProgramDraft((d) => changeRoutine(d, heldEdit(withSavedExercises(draft), routine, account?.defaultUnit, exerciseOf)));
      leave();
      return;
    }
    return save(request);
  }

  // Back to the list at its top, where a new routine lands. The page kept the builder's scroll, so a
  // long list opened partway down with the routine just saved out of sight (Duet, Dec 13).
  function leaveForRoutines() {
    // Opened from the program being built: back to it, not to the list (ProgramBuilder.jsx). A program's own routine
    // is on no list, so that goes back to where it was opened too.
    if (location.state?.fromProgram || routine?.programId != null) {
      goBack();
      return;
    }
    keepRoutinesView(activePersonId, 'mine'); // where the routine is, whichever list was last open there
    navigate(ROUTINES_PATH, { replace: true });
    window.scrollTo(0, 0);
  }

  // What is saved now is read before every save, a second try too (ProgramBuilder.jsx).
  const save = run(
    async (request, { anyway = false } = {}) => {
      const isNew = draft.routineId == null;
      if (!isNew && !anyway) {
        const now = (await fetchRoutines(queryClient, activePersonId)).find((r) => r.id === draft.routineId);
        if (now && changedSinceOpened(draft, now)) {
          refetchRoutines(); // its page shows theirs after Cancel
          openConfirm('This routine changed since you opened it. Saving yours replaces those changes.', () => save(request, { anyway: true }), {
            title: 'Save yours anyway?',
            confirmLabel: 'Save mine',
            destructive: false,
          });
          return;
        }
      }
      const saved = isNew ? await createRoutine(activePersonId, request) : await updateRoutine(activePersonId, draft.routineId, request);
      changingHere();
      if (isNew) {
        // Made for a week of a program: it joins that week.
        const { weekKey } = location.state?.fromProgram ?? {};
        if (weekKey != null) updateProgramDraft((d) => addWorkouts(d, weekKey, [saved]));
      } else {
        if (isWaitingFor(programDraft, draft.routineId)) updateProgramDraft((d) => editedRoutine(d, draft.routineId));
        const replaced = replacedSteps(draft, saved, exerciseOf);
        // The program it was opened from may still hold each week's numbers under the old exercise.
        if (replaced.length > 0) updateProgramDraft((d) => carryReplaced(d, draft.routineId, replaced));
        // For Cancel there, which doesn't take this back.
        if (location.state?.fromProgram) updateProgramDraft((d) => ({ ...d, routinesSaved: [...new Set([...(d.routinesSaved ?? []), saved.name])] }));
      }
      leavingRef.current = true;
      clearRoutineDraft();
      refetchRoutines(saved);
      if (programs.some((p) => p.workouts.some((w) => w.routineId === saved.id))) refreshProgramLists(queryClient); // each workout says its routine's name
      queryClient.invalidateQueries({ queryKey: queryKeys.tags() }); // a tag made here joins the household's list
      showToast('Routine saved');
      if (onScreenRef.current) leaveForRoutines();
    },
    {
      offlineMessage: 'Saving a routine needs a connection.',
      errorMessage: "Couldn't save that routine.",
      // Phase 2a's and 3's refusals are written for people (Family or Timed not available here, or the
      // routine is now somebody else's to change); the client hides those cases, so these reach only a
      // stale page.
      showServerMessage: true,
    },
  );

  // A family routine somebody else manages: only this person's own targets are saved.
  const saveTargets = run(
    async (targets) => {
      const saved = await saveRoutineTargets(activePersonId, draft.routineId, targets);
      leavingRef.current = true;
      clearRoutineDraft();
      refetchRoutines(saved);
      showToast('Targets saved');
      if (onScreenRef.current) leaveForRoutines();
    },
    {
      offlineMessage: 'Saving targets needs a connection.',
      errorMessage: "Couldn't save those targets.",
      // A 403/409 here says why (the routine changed hands, or stopped being shared).
      showServerMessage: true,
    },
  );

  function leave() {
    leavingRef.current = true;
    clearRoutineDraft();
    goBack();
  }

  // Cancel never asks and never throws work away (Duet loop 5, N20): with changes, the draft stays and
  // the Routines list offers it back ("Unsaved changes", Continue / Discard), which is where
  // discarding happens. With nothing changed there is nothing to keep, so the draft goes.
  function handleBack() {
    if (!isDraftDirty(draft)) {
      leave();
      return;
    }
    leavingRef.current = true;
    goBack();
  }

  // `into` says where they go: { section, circuitId }, whose circuitId can also be a new one (NEW_CIRCUIT), or none, at
  // the end of the Workout (OWN).
  function openAddScreen(into = {}) {
    // `fromBuilder` says this entry was pushed from here, so leaving the add screen can pop back to
    // it instead of piling a second builder entry on top (RoutineExercisePicker#close).
    navigate(addExercisesPath(builderPath(routineId)), { state: { fromBuilder: true, fromProgram: location.state?.fromProgram, ...into } });
  }

  function closeAddScreen() {
    if (location.state?.fromBuilder) navigate(-1);
    else navigate(builderPath(routineId), { replace: true, state: { fromProgram: location.state?.fromProgram } });
  }

  // `groups`: [{ section, ids }], each exercise in the section it was ticked for. `into` is the Workout's circuit.
  function handleAdd(groups, into) {
    updateRoutineDraft((draftNow) =>
      groups.reduce((d, { section, ids }) => {
        const own = into === OWN || (into == null && !d.timed);
        const [next, circuitId] = section !== MAIN ? [d, null] : into === NEW_CIRCUIT ? addCircuit(d) : own ? plainEnd(d) : endOf(d, into);
        return withoutEmpty(appendExercises(next, ids, exerciseOf, section, circuitId));
      }, draftNow),
    );
    setExercisesError(null);
    closeAddScreen();
  }

  // Remove is in the step editor, undone from its toast (the hand-off): the row goes back where it was.
  function handleRemove(key, name) {
    const row = draft.rows.find((r) => r.key === key);
    if (!row) return;
    const [was, after] = [draft, removeRow(draft, key)];
    updateRoutineDraft((d) => removeRow(d, key));
    offerUndo(name, () => updateRoutineDraft((d) => putBack(d, was, [row], after)));
  }

  function handleRemoveCircuit(index, name) {
    const was = draft;
    updateRoutineDraft((d) => removeCircuit(d, index));
    offerUndo(name, () => updateRoutineDraft((d) => putBack(d, was, rowsInCircuit(was, index), removeCircuit(was, index))));
  }

  function offerUndo(name, onUndo) {
    showToast(`Removed ${name}`, {
      // Long enough to read a long name and reach Undo (Duet, Dec 11: the first tap missed it).
      durationMs: 8000,
      action: { label: 'Undo', onClick: onUndo },
    });
  }

  // Who else does an exercise at a step, for the line said when it stops being an alternative there: on a
  // family routine it stays theirs. From the lists this device already holds, so it can miss somebody and
  // never makes one up.
  function othersDoing(stepId, exerciseId) {
    if (stepId == null) return [];
    return (people ?? []).filter(
      (p) =>
        String(p.id) !== String(activePersonId) &&
        (queryClient.getQueryData(queryKeys.routines(p.id)) ?? []).some((r) =>
          r.exercises?.some((step) => step.id === stepId && writtenStep(step).chosen?.exerciseId === exerciseId),
        ),
    );
  }

  if (!route) return null;

  // The catalog holds every exercise the person can see, WITH its muscles and picture; their own list
  // only fills in one created moments ago that the catalog's refetch hasn't brought back yet. The
  // catalog row wins: a person row (PersonExerciseDto) carries neither muscles nor `imageKey`, so
  // letting it win blanked both for every library exercise the person had favorited or logged.
  const exerciseById = new Map([...personExercises, ...catalog].map((e) => [e.id, e]));
  const exerciseOf = (id) => exerciseById.get(id);

  const activePerson = people?.find((p) => String(p.id) === String(activePersonId));

  if (!draft) {
    // Editing a routine this device doesn't have (yet): still loading, or gone.
    if (routineId != null && !routinesLoading && !routine && !draftElsewhereDirty) {
      return (
        <section aria-label="Routine builder">
          <BackLink onClick={goBack}>&larr; Routines</BackLink>
          <p style={mutedStyle}>
            {(people?.length ?? 0) > 1 && activePerson
              ? `That routine isn’t in ${activePerson.name}’s routines. It may be someone else’s, or it may have been deleted.`
              : 'We couldn’t find that routine. It may have been deleted.'}
          </p>
        </section>
      );
    }
    return <Skeleton width="100%" height={180} radius={16} />;
  }

  if (route.adding) {
    return (
      <RoutineExercisePicker
        personId={activePersonId}
        routineName={draft.name}
        rowCount={draft.rows.length}
        showSections={hasEarlyAccess(account, EARLY_ACCESS.TIMED_ROUTINES) || hasSections(draft)}
        rounds={draft.timed ? roundsOf(draft) : 1}
        startIn={location.state}
        circuits={circuitChoices(draft, (row) => exerciseById.get(row.exerciseId)?.name, location.state?.circuitId)}
        catalog={catalog}
        loading={catalogLoading}
        unavailable={catalogUnavailable}
        personExercises={personExercises}
        onAdd={handleAdd}
        onCancel={closeAddScreen}
        // A new exercise is ticked at once; these bring its name into both lists for the page behind.
        onExerciseCreated={() => Promise.all([refetchCatalog(), refetchPersonExercises()])}
      />
    );
  }

  const familyRoutines = hasEarlyAccess(account, EARLY_ACCESS.FAMILY_ROUTINES);
  const timedRoutines = hasEarlyAccess(account, EARLY_ACCESS.TIMED_ROUTINES);
  const targetsLabel =
    selfPersonId == null || String(selfPersonId) === String(activePersonId) || !activePerson
      ? 'Your targets'
      : `${activePerson.name}'s targets`;
  const canShare = canShareWithFamily(account, people);
  // Where members can't see each other (a Pro practice on Private), Family is not offered; say why,
  // to whoever could change it, rather than leave the switch silently missing (Duet, Dec 11).
  const familyNeedsShared =
    familyRoutines && (people?.length ?? 0) >= 2 && account?.membersSeeEveryone === false && !draft.family;

  // Inside a program: whose, and the person's own routine that this leaves alone.
  const programName = forProgram ? programDraft.name.trim() || 'this program' : routine?.programId == null ? null : (programs.find((p) => p.id === routine.programId)?.name ?? null);
  const programLink = !forProgram && programs.find((p) => p.id === routine?.programId)?.editable ? programBuilderPath(routine.programId) : null;
  // Weeks with a weight of their own for an exercise replaced here: theirs goes with it, and is set there (Nate, 2027-01-01).
  const replacedIds = new Set(draft.rows.flatMap((row) => (row.stepId == null && row.replaces ? [row.replaces.stepId] : [])));
  const uses = forProgram ? programDraft.weeks.flatMap((w, i) => w.rows.map((r) => ({ ...r, week: i + 1 }))) : (programs.find((p) => p.id === routine?.programId)?.workouts ?? []);
  const needWeight = uses.filter((w) => w.routineId === routineId && w.targets?.some((t) => replacedIds.has(t.stepId) && (t.targetWeight != null || t.targetSets?.length > 0)));
  const original = programName && (forProgram ? routine : listed.find((r) => r.id === routine.listedRoutineId));

  return (
    <BuilderPage
      draft={draft}
      inProgram={programName && { name: programName, staysAsIs: original?.name ?? null, ownNumbersIn: programLink && location.state?.ownNumbersIn, link: programLink, needWeight: [...new Set(needWeight.map((w) => w.week))] }}
      copiedTo={programName || routineId == null ? [] : programs.filter((p) => routines.some((r) => r.programId === p.id && r.listedRoutineId === routineId)).map((p) => p.name)}
      saveLabel={forProgram ? 'Done' : 'Save'}
      targetsLabel={targetsLabel}
      // Already Family stays switchable off, wherever the household now stands.
      // Inside a program that is the program's.
      showFamilySwitch={draft.editable !== false && !programName && (canShare || !!draft.family)}
      // Already Timed stays switchable off, like Family.
      showTimedSwitch={draft.editable !== false && (timedRoutines || !!draft.timed)}
      familyNeedsShared={draft.editable !== false && !programName && familyNeedsShared}
      // Rounds and sections ride on the timed-routines early access (the hand-off: no new flag), and stay on a
      // routine that already has them. A self-paced one has a warm-up and cool-down too (Nate, 2026-12-28), and
      // supersets instead of rounds: its own from when it was timed stay hidden (Nate, Dec 13).
      canSection={draft.editable !== false && (timedRoutines || hasSections(draft))}
      vocab={accountVocab(account?.vocab)}
      defaultUnit={account?.defaultUnit ?? 'lb'}
      onFamily={(on) => updateRoutineDraft((d) => setDraftFamily(d, on))}
      onTimed={(on) => updateRoutineDraft((d) => setDraftTimed(d, on, exerciseOf))}
      onTags={updateRoutineDraft}
      onCircuit={(index, patch) => updateRoutineDraft((d) => setCircuit(d, index, patch))}
      onEvery={(at, patch) => updateRoutineDraft((d) => setEvery(d, at, patch))}
      onMoveCircuit={(index, dir) => updateRoutineDraft((d) => moveCircuit(d, index, dir))}
      onDuplicateCircuit={(index) => updateRoutineDraft((d) => duplicateCircuit(d, index))}
      onRemoveCircuit={handleRemoveCircuit}
      onStartCircuit={() => updateRoutineDraft(startCircuit)}
      onEmptyCircuit={(patch) => updateRoutineDraft((d) => (patch ? setEmptyCircuit(d, patch) : dropEmptyCircuit(d)))}
      onSets={(key, sets) => updateRoutineDraft((d) => setRowSets(d, key, sets))}
      onPlace={(key, to) => updateRoutineDraft((d) => placeRow(d, key, to))}
      onUngroup={(index) => updateRoutineDraft((d) => ungroupCircuit(d, index))}
      onSettings={(key, patch) => updateRoutineDraft((d) => setRowSettings(d, key, patch))}
      onCopyRest={(key) => {
        updateRoutineDraft((d) => copyRestToSection(d, key));
        return copyRestSummary(draft, key);
      }}
      onDuplicate={(key) => updateRoutineDraft((d) => duplicateRow(d, key))}
      onReplace={(key, id) => updateRoutineDraft((d) => replaceRowExercise(d, key, id, exerciseOf))}
      onTarget={(key, patch) => updateRoutineDraft((d) => setRowTarget(d, key, patch, account?.defaultUnit))}
      onSplitTargets={(key, on) => updateRoutineDraft((d) => setRowSplit(d, key, on))}
      onRange={(key, on) => updateRoutineDraft((d) => setRowRange(d, key, on))}
      onSetCount={(key, count) => updateRoutineDraft((d) => setRowSetCount(d, key, count))}
      onClearTarget={(key) => updateRoutineDraft((d) => clearRowTarget(d, key))}
      onRoundTarget={(key, index, patch) => updateRoutineDraft((d) => setRowRoundTarget(d, key, index, patch, account?.defaultUnit))}
      catalog={catalog}
      othersDoing={othersDoing}
      onChooseExercise={(key, id) => updateRoutineDraft((d) => chooseRowExercise(d, key, id, exerciseOf))}
      onAddAlternative={(key, id) => updateRoutineDraft((d) => addRowAlternative(d, key, id))}
      onRemoveAlternative={(key, id) => updateRoutineDraft((d) => removeRowAlternative(d, key, id))}
      onAlternativeNote={(key, id, note) => updateRoutineDraft((d) => setRowAlternativeNote(d, key, id, note))}
      exerciseById={exerciseById}
      nameInputRef={nameInputRef}
      nameError={nameError}
      exercisesError={exercisesError}
      onName={(name) => {
        updateRoutineDraft((d) => setDraftName(d, name));
        if (nameError) setNameError(false);
      }}
      onMove={(from, to) => updateRoutineDraft((d) => moveRow(d, from, to))}
      onMoveBetween={(key, index) => updateRoutineDraft((d) => moveRowBetween(d, key, index))}
      onMoveByOne={(index, dir, sections) => updateRoutineDraft((d) => moveRowByOne(d, index, dir, { sections }))}
      onRemove={handleRemove}
      onAdd={openAddScreen}
      onBack={handleBack}
      onSave={handleSave}
    />
  );
}

// The builder (the routine builder hand-off, Dec 2026). Laid out like the review screen: a compact list (no
// card per step), one box per section and circuit (BuilderBoxes.jsx). Tapping a step opens its editor, a
// bottom sheet. Cancel and Save sit in a bar at the top (Duet loop 5, N20); the total stays in a bar at the
// bottom of the page.
//
// `inProgram`: { name, staysAsIs } for a routine inside a program, which says what changing it changes.
function BuilderPage({
  draft,
  inProgram,
  copiedTo,
  saveLabel,
  targetsLabel,
  showFamilySwitch,
  familyNeedsShared,
  showTimedSwitch,
  canSection,
  vocab,
  defaultUnit,
  onFamily,
  onTimed,
  onTags,
  onCircuit,
  onEvery,
  onMoveCircuit,
  onDuplicateCircuit,
  onRemoveCircuit,
  onUngroup,
  onStartCircuit,
  onEmptyCircuit,
  onSets,
  onPlace,
  onSettings,
  onCopyRest,
  onDuplicate,
  onReplace,
  onTarget,
  onSplitTargets,
  onRoundTarget,
  onRange,
  onSetCount,
  onClearTarget,
  catalog,
  othersDoing,
  onChooseExercise,
  onAddAlternative,
  onRemoveAlternative,
  onAlternativeNote,
  exerciseById,
  nameInputRef,
  nameError,
  exercisesError,
  onName,
  onMove,
  onMoveBetween,
  onMoveByOne,
  onRemove,
  onAdd,
  onBack,
  onSave,
}) {
  const isEditing = draft.routineId != null;
  const locked = draft.editable === false;
  const timed = !!draft.timed;
  // A timed routine's steps as they will run and be saved: one with no settings yet (added while Timed
  // was off, or by an older build) shows its defaults, which routineRequest also sends.
  const rows = timed ? draft.rows.map((r) => withStepDefaults(r, exerciseById.get(r.exerciseId))) : draft.rows;
  // Whether a grip arrow at the end of a section goes on into the next, an empty one too.
  const structured = timed ? hasSections(draft, rows) : namesSections(rows);
  // The time sheet, open for one step's time or rest, or for a whole box's: { key, field } or { box, field }.
  // Local: a reload closing it loses nothing.
  const [timeSheet, setTimeSheet] = useState(null);
  const sheetRow = timeSheet?.key != null ? rows.find((r) => r.key === timeSheet.key) : null;
  const suggestion = suggestedType(draft, (id) => exerciseById.get(id));
  const ownTags = !locked && hasOwnTags(draft);
  const [tagsOpen, setTagsOpen] = useState(false);
  // The box whose sheet is open (boxOf), and the step open in the editor sheet. Local, like the time sheet.
  const [openBox, setOpenBox] = useState(null);
  const [editingKey, setEditingKey] = useState(null);
  const [activeKey, setActiveKey] = useState(null);
  const [liveMessage, setLiveMessage] = useState('');
  // A grip arrow that crosses a heading moves the row into another section's list, which mounts it
  // afresh, so the focus fell to the page and a second arrow did nothing (Duet, Dec 11). The moved
  // row's grip takes it back once it is drawn.
  const refocusKey = useRef(null);
  useEffect(() => {
    if (refocusKey.current == null) return;
    const key = refocusKey.current;
    refocusKey.current = null;
    document.querySelector(`[data-grip-key="${key}"]`)?.focus();
  });
  const [preview, setPreview] = useState(null);
  const sensors = useSensors(useSensor(PointerSensor, POINTER_SENSOR_OPTIONS));

  const nameOf = (row) => exerciseById.get(row.exerciseId)?.name ?? 'Exercise';
  const nameOfKey = (key) => {
    const row = rows.find((r) => r.key === key);
    return row ? nameOf(row) : 'Exercise';
  };
  // dnd-kit's own announcements name its ids ("Draggable item 4 was dropped over droppable area 4").
  // A drop is announced by announce below, in words, so the library says only the pick-up and a
  // cancel, by name.
  const accessibility = {
    ...dndAccessibility,
    announcements: {
      onDragStart: ({ active }) => `Picked up ${nameOfKey(active.id)}.`,
      onDragOver: () => undefined,
      onDragEnd: () => undefined,
      onDragCancel: ({ active }) => `${nameOfKey(active.id)} was not moved.`,
    },
  };

  // "or Knee Push-up, Incline Push-up", and on a routine somebody else manages the one this person does.
  function orLine(row) {
    const doing = checkedExerciseId(row);
    const nameById = (id) => exerciseById.get(id)?.name ?? 'Exercise';
    if (doing !== row.exerciseId) return `You do ${nameById(doing)}`;
    return alternativesLine({ alternatives: row.alternatives?.map((a) => ({ exerciseName: nameById(a.exerciseId) })) });
  }

  // Every box of the page, in order. `at` is where a draft puts a row, for one that has just moved.
  const groupsIn = (d) => groupsOf(d, d.rows, nameOf);
  const groups = groupsIn({ ...draft, rows });
  const groupAt = (box) => groups.find((g) => boxOf(g) === box);

  function announce(row, index, after) {
    const { name, section, loose } = groupsIn(after).find((g) => g.steps.some(({ step }) => step.key === row.key));
    const where = name && !loose ? ` in ${section === MAIN ? name : name.toLowerCase()}` : structured ? ` in ${SECTION_NAMES[section].toLowerCase()}` : '';
    setLiveMessage(`${nameOf(row)} moved to step ${index + 1} of ${rows.length}${where}.`);
  }

  function moveByKey(index, dir) {
    // The same rule the draft applies, worked out here first to say where the step went.
    const after = moveRowByOne({ ...draft, rows }, index, dir, { sections: structured });
    if (after.rows === rows) return;
    const row = rows[index];
    const to = after.rows.findIndex((r) => r.key === row.key);
    announce(row, to, after);
    refocusKey.current = row.key;
    onMoveByOne(index, dir, structured);
  }

  function handleDragEnd({ active, over }) {
    setActiveKey(null);
    if (!over || active.id === over.id) return;
    const from = rows.findIndex((r) => r.key === active.id);
    const between = droppedBetween(over.id);
    if (from !== -1 && between != null) {
      const after = moveRowBetween({ ...draft, rows }, active.id, between);
      announce(rows[from], after.rows.findIndex((r) => r.key === active.id), after);
      onMoveBetween(active.id, between);
      return;
    }
    if (from !== -1 && over.id === EMPTY_CIRCUIT) {
      const after = placeRow({ ...draft, rows }, active.id, NEW_CIRCUIT);
      announce(rows[from], after.rows.findIndex((r) => r.key === active.id), after);
      onPlace(active.id, NEW_CIRCUIT);
      return;
    }
    const to = rows.findIndex((r) => r.key === over.id);
    if (from === -1 || to === -1) return;
    const after = moveRow({ ...draft, rows }, from, to);
    announce(rows[from], after.rows.findIndex((r) => r.key === active.id), after);
    onMove(from, to);
  }

  const activeRow = rows.find((r) => r.key === activeKey);
  const editingIndex = rows.findIndex((r) => r.key === editingKey);
  const editingRow = editingIndex === -1 ? null : rows[editingIndex];
  // The same boxes, and the empty circuit where one waits.
  const shown = groupsWithEmpty({ ...draft, rows }, nameOf);
  const editingGroup = editingRow && shown.find((g) => g.steps.some(({ step }) => step.key === editingRow.key));
  const empty = shown.find((g) => g.empty);
  const sheetGroup = openBox == null ? null : shown.find((g) => boxOf(g) === openBox);
  const isEmpty = (index) => empty != null && index === empty.index;
  const changeCircuit = (index, patch) => (isEmpty(index) ? onEmptyCircuit(patch) : onCircuit(index, patch));
  const totals = timed && rows.length > 0 ? routineTotalLines(rows, draft) : null;

  // What this kind of routine has in use: circuits, or a superset. Its way in is then on the page.
  const grouped = groups.some((g) => g.circuit && !g.loose);
  const [revealed, setRevealed] = useState(0);
  useEffect(() => {
    if (revealed === 0) return;
    const box = document.querySelector('[data-empty-circuit]');
    box?.scrollIntoView?.({ block: 'center' });
    box?.querySelector('.circuit-add')?.focus({ preventScroll: true });
  }, [revealed]);
  function addCircuitHere() {
    onStartCircuit();
    setRevealed((n) => n + 1);
    setLiveMessage('Added an empty superset or circuit.');
  }
  const addAfter = () => onAdd({ circuitId: OWN });
  const addTo = (section, circuitId = null) => onAdd({ section, circuitId });
  const canAdd = !locked && (!timed || canSection);

  const hasTotal = !!(totals?.main || totals?.sub);
  const unused = { ...(canAdd && unusedExtras(groups, { sections: canSection })), tags: !ownTags && rows.length > 0 };
  const hasMore = !locked && Object.values(unused).some(Boolean);

  function stepRow(row, index, lastInBox) {
    const group = groups.find((g) => g.steps.some(({ step }) => step.key === row.key));
    const own = timed && group.loose ? group : null;
    const last = group.steps[group.steps.length - 1].step.key === row.key;
    return (
      <StepRow
        key={row.key}
        row={row}
        unit={defaultUnit}
        index={index}
        total={rows.length}
        rounds={roundsAt(draft, row)}
        exercise={exerciseById.get(row.exerciseId)}
        doing={exerciseById.get(checkedExerciseId(row))}
        orLine={orLine(row)}
        name={nameOf(row)}
        locked={locked}
        timed={timed}
        // No rest after the last step of a box, as after the last step of a routine.
        lastInSection={lastInBox}
        own={own}
        // On its own, the last one's rest is the one before what comes next, which its circuit has.
        onPickAfter={own && last && !group.last ? () => setTimeSheet({ box: group.index, field: 'after' }) : null}
        onOpen={setEditingKey}
        onPickTime={(key, field) => setTimeSheet({ key, field })}
        onMoveByKey={moveByKey}
      />
    );
  }

  return (
    <section aria-label="Routine builder" className="routine-builder">
      {/* The top bar (Duet loop 5, N20): Cancel, the title, Save, where a sheet-shaped page puts
          them. Cancel goes back to Routines and keeps the draft, as the back link did (the list
          offers Continue / Discard). Save's name keeps "Save routine" on a new one; the word on
          screen is the start of it. */}
      <div className="routine-builder-topbar">
        <button type="button" className="routine-builder-cancel pressable" onClick={onBack}>
          Cancel
        </button>
        <h2 className="routine-builder-title">{locked ? draft.name : isEditing ? 'Edit routine' : 'New routine'}</h2>
        <Button
          variant="primary"
          size="sm"
          onClick={onSave}
          className="routine-builder-save"
          aria-label={isEditing ? saveLabel : 'Save routine'}
        >
          {saveLabel}
        </Button>
      </div>

      {/* The routine's own settings: the name, Family and Timed, straight on the page (Nate,
          Dec 9: no card around them, and no "Name" label over the field). Locked, a line says who
          manages the routine instead. */}
      {locked ? (
        <div className="routine-builder-settings">
          <p className="routine-builder-managed">
            <span className="routine-family-mark">{capitalize(vocab.group)}</span>{' '}
            {draft.managedByName ? `${draft.managedByName} manages this routine.` : 'Someone else manages this routine.'}{' '}
            {`Open a step to set ${targetsLabel === 'Your targets' ? 'your' : targetsLabel.replace(/ targets$/, '')} targets${draft.rows.some((r) => r.alternatives?.length > 0) ? ', and to choose the exercise where there are alternatives' : ''}.`}
          </p>
        </div>
      ) : (
        <div className="routine-builder-settings">
          <Input
            id="routine-name"
            aria-label="Routine name"
            ref={nameInputRef}
            value={draft.name}
            onChange={(e) => onName(e.target.value)}
            placeholder="Routine name (e.g. Push Day)"
            maxLength={FIELD_LIMITS.routineName}
            error={nameError ? 'Give this routine a name.' : undefined}
            autoComplete="off"
          />
          {inProgram && (
            <p className="routine-builder-where">
              Changes every week of <strong>{inProgram.name}</strong>.
              {inProgram.staysAsIs && ` ${inProgram.staysAsIs} on your Routines tab stays as it is.`}
              {inProgram.needWeight.length > 0 && ` Week${inProgram.needWeight.length === 1 ? '' : 's'} ${namesText(inProgram.needWeight)} ${inProgram.needWeight.length === 1 ? 'has its' : 'have their'} own numbers: set the new weight there too.`}
              {inProgram.ownNumbersIn && inProgram.needWeight.length === 0 && (
                <>
                  {` Week ${inProgram.ownNumbersIn} has its own numbers: `}
                  <Link to={inProgram.link} className="help-inline-link">change those in the program</Link>.
                </>
              )}
            </p>
          )}
          {copiedTo.length > 0 && (
            <p className="routine-builder-where">
              <strong>{namesText(copiedTo)}</strong> {copiedTo.length === 1 ? 'has its' : 'have their'} own copy and {copiedTo.length === 1 ? 'stays as it is' : 'stay as they are'}.
            </p>
          )}
          {/* One card of rows (N20): its tags, once the person has some of their own (until then they are under
              More options), then the switches, each with its hint and the Switch on the right; the privacy
              line sits in it as muted text with an info icon. */}
          {(ownTags || showFamilySwitch || showTimedSwitch || familyNeedsShared) && (
            <div className="routine-builder-options">
              {ownTags && <TagsRow draft={draft} suggestion={suggestion} onOpen={() => setTagsOpen(true)} />}
              {showFamilySwitch && (
                <div className="routine-builder-switch-row">
                  <span>
                    {/* "Family", or "Group" on Pro: a trainer's clients are not a family (Nate, Dec 13). */}
                    <strong>{capitalize(vocab.group)}</strong>
                    <span id="routine-family-help" className="routine-builder-switch-hint">
                      {draft.family
                        ? `Everyone in the ${vocab.account} sees this routine and sets their own targets. Only you, the ${vocab.owner} and ${vocab.manager}s change its steps.`
                        : `Share it with everyone in the ${vocab.account}.`}
                    </span>
                  </span>
                  <Switch checked={!!draft.family} onChange={onFamily} label={capitalize(vocab.group)} />
                </div>
              )}
              {showTimedSwitch && (
                <div className="routine-builder-switch-row">
                  <span>
                    <strong>Timed</strong>
                    <span id="routine-timed-help" className="routine-builder-switch-hint">
                      Countdowns and rest between steps.
                    </span>
                  </span>
                  <Switch checked={timed} onChange={onTimed} label="Timed" />
                </div>
              )}
              {familyNeedsShared && (
                <p className="routine-builder-privacy">
                  <IconInfo size={16} />
                  <span>
                    {capitalize(vocab.group)} routines need {capitalize(vocab.member)} privacy set to Shared.
                  </span>
                </p>
              )}
            </div>
          )}
        </div>
      )}

      {/* Zero-sized and always mounted: a screen reader only announces changes WITHIN an existing
          live region. */}
      <div aria-live="polite" className="sr-only">
        {liveMessage}
      </div>

      {empty && exercisesError && <p className="field-error">{exercisesError}</p>}
      {rows.length === 0 && !empty ? (
        <>
          <SectionLabel className="routine-builder-section">{SECTION_NAMES[MAIN]}</SectionLabel>
          <p className={exercisesError ? 'field-error' : 'routine-builder-empty'}>
            {exercisesError ?? 'No exercises yet. Add some below.'}
          </p>
        </>
      ) : (
        <DndContext
          sensors={sensors}
          collisionDetection={closestCenter}
          accessibility={accessibility}
          onDragStart={(event) => setActiveKey(event.active.id)}
          onDragEnd={handleDragEnd}
          onDragCancel={() => setActiveKey(null)}
        >
          <SortableContext items={rows.map((r) => r.key)} strategy={verticalListSortingStrategy}>
            {timed ? (
              <TimedBoxes
                nameOf={nameOf}
                groups={shown}
                locked={locked}
                canRepeat={canSection}
                stepRow={stepRow}
                onRounds={(index, rounds) => changeCircuit(index, { rounds })}
                onOpen={setOpenBox}
                onRestAfter={(box) => setTimeSheet({ box, field: 'after' })}
                onAddTo={addTo}
                onAddAfter={canAdd ? addAfter : null}
              />
            ) : (
              <>
                {/* Nate, 2026-12-25: a "tasteful little note" that a self-paced routine with no targets
                    still fills in. Not on a timed one, whose player shows only the targets it has. */}
                <p className="routine-targets-note">
                  Sets, weight and reps are optional. Without them, Log fills in the weight and reps from last time.
                </p>
                <SelfPacedBoxes
                  groups={shown}
                  locked={locked}
                  stepRow={stepRow}
                  onRounds={(index, rounds) => changeCircuit(index, { rounds })}
                  onOpen={setOpenBox}
                  onAddTo={addTo}
                  onAddAfter={canAdd ? addAfter : null}
                />
              </>
            )}
          </SortableContext>
          {/* dnd-kit's own portal, above everything, so a row dragged near an edge is never clipped. */}
          <DragOverlay>
            {activeRow ? (
              <div className="routine-step routine-step--lifted">
                <span className="routine-step-grip" aria-hidden="true">
                  <IconGripVertical />
                </span>
                <ExerciseThumb exercise={exerciseById.get(activeRow.exerciseId)} />
                <span className="routine-step-name">{nameOf(activeRow)}</span>
              </div>
            ) : null}
          </DragOverlay>
        </DndContext>
      )}

      {/* Lists have their own, so this is for the first exercise. */}
      {!locked && rows.length === 0 && !empty && (
        <Button variant="secondary" fullWidth onClick={() => onAdd()} className="routine-builder-add">
          <IconPlus size={16} />
          Add exercises
        </Button>
      )}

      {/* The foot, under one line: what is about the whole routine, not the section above it (Nate, 2026-12-28). With a
          total it is always in reach. Save is in the top bar since N20. */}
      {(hasTotal || hasMore) && (
        <div className={`routine-builder-bar${hasTotal ? '' : ' routine-builder-bar--end'}`}>
          {hasTotal && (
            <div className="routine-builder-total">
              {totals.main && <strong>{totals.main}</strong>}
              {totals.sub && <span>{totals.main ? totals.sub : capitalize(totals.sub.replace(/^plus /, ''))}</span>}
            </div>
          )}
          {hasMore && (
            <MoreOptions
              unused={unused}
              tagsHint={tagsLine(draft, suggestion)}
              onAddCircuit={addCircuitHere}
              onAddTo={addTo}
              onTags={() => setTagsOpen(true)}
            />
          )}
        </div>
      )}

      {/* While About this exercise is open the step's sheet steps aside (one sheet at a time: both
          carry the exercise's name), and comes back when About closes. */}
      {editingRow && !preview && (
        <StepEditor
          row={editingRow}
          exercise={exerciseById.get(editingRow.exerciseId)}
          name={nameOf(editingRow)}
          context={stepContext(editingRow, editingIndex, shown, rows.length)}
          position={`${nameOf(editingRow)} (${editingIndex + 1} of ${rows.length})`}
          locked={locked}
          timed={timed}
          lastInSection={!rows[editingIndex + 1] || !sameBox(draft, rows[editingIndex + 1], editingRow)}
          split={splitTargets(editingRow, draft)}
          targetsLabel={targetsLabel}
          defaultUnit={defaultUnit}
          onSettings={onSettings}
          onCopyRest={onCopyRest}
          onTarget={onTarget}
          onSplitTargets={onSplitTargets}
          onRoundTarget={onRoundTarget}
          onRange={onRange}
          onSetCount={onSetCount}
          onClearTarget={onClearTarget}
          exerciseOf={(id) => exerciseById.get(id)}
          catalog={catalog}
          othersDoing={othersDoing}
          onChooseExercise={onChooseExercise}
          onAddAlternative={onAddAlternative}
          onRemoveAlternative={onRemoveAlternative}
          onAlternativeNote={onAlternativeNote}
          rounds={roundsAt(draft, editingRow)}
          perSet={editingGroup.circuit != null && countsSets(editingGroup.circuit, editingGroup.steps.length)}
          onPickTime={(key, field) => setTimeSheet({ key, field })}
          own={timed && editingGroup.loose ? editingGroup : null}
          onSets={canAdd ? onSets : null}
          onPickAfter={() => setTimeSheet({ box: editingGroup.index, field: 'after' })}
          onPickBetween={() => setTimeSheet({ box: editingGroup.index, field: 'round' })}
          places={canAdd && editingGroup.circuit && (grouped || empty) ? { now: editingGroup, circuits: shown.filter((g) => g.circuit && !g.loose) } : null}
          onPlace={onPlace}
          onReplace={onReplace}
          onDuplicate={(key) => {
            onDuplicate(key);
            setEditingKey(null);
          }}
          onRemove={(key) => {
            setEditingKey(null);
            onRemove(key, nameOf(editingRow));
          }}
          onPreview={(exercise) => setPreview(exercise)}
          onClose={() => setEditingKey(null)}
        />
      )}

      {preview && <ExercisePreviewSheet exerciseId={preview.id} exerciseName={preview.name} onClose={() => setPreview(null)} />}

      {/* The Log screen's own min:sec sheet, for a step's time or its rest (0:00 is none). A Countdown
          always has a time, so its sheet has no Clear, and 0:00 there keeps what it had. */}
      {sheetRow && (
        <DurationPickerSheet
          title={timeSheet.field === 'restAfterSeconds' ? 'Rest after' : 'Time'}
          valueSeconds={sheetRow[timeSheet.field] ?? (timeSheet.field === 'durationSeconds' ? COUNTDOWN_SECONDS : 0)}
          clearable={!timed || timeSheet.field === 'restAfterSeconds'}
          onChange={(seconds) => {
            if (timed && timeSheet.field === 'durationSeconds' && seconds == null) return;
            // Self-paced, a time is a Countdown for if Timed goes on, and no time is nothing chosen yet.
            const mode = timed ? null : { stepMode: seconds > 0 ? COUNTDOWN : null };
            onSettings(timeSheet.key, { [timeSheet.field]: seconds, ...mode });
          }}
          onClose={() => setTimeSheet(null)}
        />
      )}
      {tagsOpen && <TagsSheet draft={draft} suggestion={suggestion} onChange={onTags} onClose={() => setTagsOpen(false)} />}
      {sheetGroup && (
        <CircuitSheet
          group={sheetGroup}
          several={sheetGroup.count > 1 && sheetGroup.circuit != null && !sheetGroup.empty}
          timed={timed}
          nameOf={nameOf}
          onChange={changeCircuit}
          onPickTime={(field) => setTimeSheet({ box: openBox, field })}
          onMove={onMoveCircuit}
          onDuplicate={onDuplicateCircuit}
          onUngroup={onUngroup}
          onRemove={(index, name) => (isEmpty(index) ? onEmptyCircuit(null) : onRemoveCircuit(index, name))}
          onClose={() => setOpenBox(null)}
        />
      )}
      {timeSheet?.box != null && (
        <CircuitTimeSheet
          field={timeSheet.field}
          group={groupAt(timeSheet.box)}
          nextName={groupAt(timeSheet.box + 1) && nextName(groupAt(timeSheet.box + 1), nameOf)}
          nameOf={nameOf}
          onEvery={(patch) => onEvery(groupAt(timeSheet.box), patch)}
          onChange={onCircuit}
          onClose={() => setTimeSheet(null)}
        />
      )}
    </section>
  );
}

function capitalize(text) {
  return text.replace(/^./, (c) => c.toUpperCase());
}

// "Circuit 2 · step 1 of 3", "Warm-up · step 1 of 2", or on its own "Step 3 of 7". The same words for both kinds.
function stepContext(row, index, groups, total) {
  const group = groups.find((g) => g.steps.some(({ step }) => step.key === row.key));
  if (group.loose) return `Step ${index + 1} of ${total}`;
  const place = group.steps.findIndex(({ step }) => step.key === row.key) + 1;
  return `${titleOf(group)} · step\u00a0${place}\u00a0of\u00a0${group.steps.length}`;
}

// Where the add screen can put exercises while the Workout has a circuit, or is getting one (`asked`): each of them,
// or none, which is where was asked for or else the end. [{ id, name, own }]. One exercise stands in for the ones a new
// circuit will have.
function circuitChoices(draft, nameOf, asked) {
  const [next, id] = asked === NEW_CIRCUIT || draft.emptyCircuit ? addCircuit(draft) : [draft, null];
  const coming = id ? [{ key: 'new', section: MAIN, circuitId: id }] : [];
  const groups = groupsOf(next, [...next.rows, ...coming], nameOf).filter((g) => g.circuit);
  const circuits = groups.filter((g) => !g.loose).map((g) => ({ id: id && g.circuit.id === id ? NEW_CIRCUIT : g.circuit.id, name: titleOf(g) }));
  if (circuits.length === 0) return null;
  const here = groups.some((g) => g.loose && g.circuit.id === asked);
  return [...circuits, { id: here ? asked : OWN, name: 'On their own', own: true }];
}

// One step: a compact row (the hand-off: no card per step). The grip carries the drag
// (setActivatorNodeRef, never the row: this is a scrolling page, and a row-wide activator would fight
// every scroll) and the arrow keys. The rest of the row is ONE button that opens the step's editor,
// named "Details: {name} (3 of 7)" like the chevron it replaced. Under it, on a timed routine, the
// rest after the step once it has one ("Rest 0:15"; until then it is set from the sheets), inside the same list item so it moves with its step.
function StepRow({ row, unit, index, total, rounds, exercise, doing, orLine, name, locked, timed, lastInSection, own, onPickAfter, onOpen, onPickTime, onMoveByKey }) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({
    id: row.key,
    disabled: locked,
  });
  const style = {
    transform: CSS.Transform.toString(transform ? { ...transform, x: 0 } : transform),
    transition,
    opacity: isDragging ? 0.4 : 1,
  };
  // Two rows for one exercise are otherwise the same to a screen reader: the position tells them apart.
  const position = `${name} (${index + 1} of ${total})`;
  const setTime = timed && needsTime(row);
  const aimed = targetIn(aimedRow(row), unit);
  // "3 sets · 1:00 · rest 0:30 between", for one on its own.
  const [setCount, between] = own ? ownSets(rounds, roundRestOf(own.circuit)) : [];
  const target = timed ? stepSummary(aimed, doing, rounds) : (stepTargetText(aimed, doing, rounds) ?? (sectionOf(row) === MAIN ? optionalTargets(doing, rounds > 1) : null));
  const summary = [setCount, ...(target?.split(' · ') ?? []), between, row.note?.trim()].filter(Boolean);
  const after = onPickAfter ? restText(restAfterCircuit(own.circuit)) : timed && !lastInSection && row.restAfterSeconds > 0 ? formatRestTime(row.restAfterSeconds) : null;
  const rest = after && `Rest ${after.replace('Until', 'until')}`;

  function handleKeyDown(event) {
    if (event.key === 'ArrowUp') {
      event.preventDefault();
      onMoveByKey(index, -1);
    } else if (event.key === 'ArrowDown') {
      event.preventDefault();
      onMoveByKey(index, 1);
    }
  }

  return (
    <li ref={setNodeRef} style={style} className={locked ? 'routine-step routine-step--locked' : 'routine-step'}>
      <div className="routine-step-row">
        {!locked && (
          <IconButton
            {...attributes}
            {...listeners}
            ref={setActivatorNodeRef}
            onKeyDown={handleKeyDown}
            data-grip-key={row.key}
            icon={IconGripVertical}
            label={`Reorder: ${position}`}
            style={{ cursor: isDragging ? 'grabbing' : 'grab', touchAction: 'none' }}
          />
        )}
        <button type="button" className="routine-step-open pressable" aria-label={`Details: ${position}`} onClick={() => onOpen(row.key)}>
          <ExerciseThumb exercise={exercise} />
          <span className="routine-step-text">
            <span className="routine-step-name">{name}</span>
            {orLine && <span className="routine-step-or">{orLine}</span>}
            {(summary.length > 0 || setTime) && (
              <span className="routine-step-summary">
                <Facts parts={[setTime && <span key="no-time" className="routine-step-set-time">No time set</span>, ...summary]} />
              </span>
            )}
          </span>
          <IconChevronRight size={18} className="routine-step-chevron" />
        </button>
      </div>
      {rest &&
        (locked ? (
          <p className="routine-step-rest">{rest}</p>
        ) : (
          <button
            type="button"
            className="routine-step-rest pressable"
            aria-label={`${rest} after ${position}`}
            onClick={onPickAfter ?? (() => onPickTime(row.key, 'restAfterSeconds'))}
          >
            {rest}
          </button>
        ))}
    </li>
  );
}

// The step editor (the hand-off): a bottom sheet with the picture, the full name and where the step
// sits, then on a timed routine Countdown or Until done and its time, then Your targets, Rest after
// (with "Use for all steps"), the step note, and Duplicate, Remove and Done. Remove lives here, not as
// a red X on every row, and is undone from its toast. Moving a step to another section is a drag,
// so there is no section control here.
function StepEditor({
  row,
  exercise,
  name,
  context,
  position,
  locked,
  timed,
  lastInSection,
  split,
  targetsLabel,
  rounds,
  perSet,
  defaultUnit,
  onSettings,
  onCopyRest,
  onTarget,
  onSplitTargets,
  onRoundTarget,
  onRange,
  onSetCount,
  onClearTarget,
  onPickTime,
  own,
  onSets,
  onPickAfter,
  onPickBetween,
  places,
  onPlace,
  onDuplicate,
  onReplace,
  onRemove,
  onPreview,
  onClose,
  exerciseOf,
  catalog,
  othersDoing,
  onChooseExercise,
  onAddAlternative,
  onRemoveAlternative,
  onAlternativeNote,
}) {
  // The targets are for the exercise this person does here, which the check above them says.
  const doing = checkedExerciseId(row);
  const doingExercise = doing === row.exerciseId ? exercise : exerciseOf(doing);
  const targetsFor = doing === row.exerciseId ? targetsLabel : `${targetsLabel} for ${doingExercise?.name ?? 'this exercise'}`;
  const [stillDoing, setStillDoing] = useState(null);
  // Where it is when the sheet opens, so adding the first doesn't move what is being looked at. With none chosen the
  // targets come first on a self-paced routine: more people want those (Nate, 2027-01-01).
  const [alternativesFirst] = useState(() => timed || row.alternatives?.length > 0);
  const alternatives = (
    <StepAlternatives
      row={row}
      position={position}
      locked={locked}
      exerciseOf={exerciseOf}
      catalog={catalog}
      stillDoing={stillDoing}
      onChoose={onChooseExercise}
      onAdd={(key, id) => {
        setStillDoing(null);
        onAddAlternative(key, id);
      }}
      onRemove={(key, id, other) => {
        const names = othersDoing(row.stepId, id).map((p) => p.name);
        const kept = names.length > 0 ? `${names.join(' and ')} still ${names.length === 1 ? 'does' : 'do'} ${other}.` : null;
        setStillDoing(kept ?? (doing === id ? `You still do ${other}.` : null));
        onRemoveAlternative(key, id);
      }}
      onNote={onAlternativeNote}
    />
  );
  const muscles = exerciseMuscles(exercise);
  const muscleLine = [...muscles.primary, ...muscles.secondary].map(muscleName).filter(Boolean).join(', ');
  return (
    <Modal align="bottom" width={STEP_SHEET_WIDTH} title={name} onClose={onClose}>
      <StepSheetHead
        exercise={exercise}
        context={context}
        end={
          !locked && (
            <ReplaceExercise row={row} exercise={exercise} catalog={catalog} name={name} position={position} timed={timed} onReplace={onReplace} />
          )
        }
      >
        <span className="routine-step-muscles">{muscleLine || 'No muscles listed for this exercise.'}</span>
      </StepSheetHead>
      {!timed && locked && row.note && <p className="routine-step-setting-line routine-step-setting-note">{row.note}</p>}
      {timed && (
        <StepSettings
          row={row}
          exercise={exercise}
          position={position}
          locked={locked}
          lastInSection={lastInSection}
          onSettings={onSettings}
          onCopyRest={onCopyRest}
          onPickTime={onPickTime}
          own={own}
          onSets={onSets}
          onPickAfter={onPickAfter}
          onPickBetween={onPickBetween}
        />
      )}
      {places && <StepPlace name={name} position={position} {...places} onPlace={(to) => onPlace(row.key, to)} />}
      {alternativesFirst && alternatives}
      {timed ? (
        <TimedTargets
          key={doing}
          row={row}
          exercise={doingExercise}
          position={position}
          label={targetsFor}
          rounds={rounds}
          noun={perSet ? 'set' : 'round'}
          split={split}
          defaultUnit={defaultUnit}
          onTarget={onTarget}
          onSplitTargets={onSplitTargets}
          onRoundTarget={onRoundTarget}
          onRange={onRange}
          onClearTarget={onClearTarget}
        />
      ) : (
        <SetTargets
          key={doing}
          row={row}
          exercise={doingExercise}
          position={position}
          label={targetsFor}
          rounds={rounds}
          noun={perSet || rounds < 2 ? 'set' : 'round'}
          split={split}
          defaultUnit={defaultUnit}
          onTarget={onTarget}
          onSplitTargets={onSplitTargets}
          onRoundTarget={onRoundTarget}
          onRange={onRange}
          onSetCount={onSetCount}
          onClearTarget={onClearTarget}
        />
      )}
      {!alternativesFirst && alternatives}
      {!timed && <StepTime row={row} exercise={exercise} position={position} locked={locked} onPickTime={onPickTime} />}
      {!locked && <StepNote row={row} position={position} onSettings={onSettings} />}
      {exercise && (
        <Button variant="ghost" size="sm" className="routine-step-about" onClick={() => onPreview({ id: exercise.id, name: exercise.name })}>
          About this exercise
        </Button>
      )}
      {!locked && (
        <div className="step-editor-buttons">
          <Button variant="secondary" onClick={() => onDuplicate(row.key)} aria-label={`Duplicate: ${position}`}>
            Duplicate
          </Button>
          <Button variant="secondary" className="step-editor-remove" onClick={() => onRemove(row.key)} aria-label={`Remove: ${position}`}>
            Remove
          </Button>
        </div>
      )}
      <div className="when-foot">
        <Button variant="primary" onClick={onClose} className="step-editor-done">
          Done
        </Button>
      </div>
    </Modal>
  );
}

// The same place in the routine with another exercise in it.
function ReplaceExercise({ row, exercise, catalog, name, position, timed, onReplace }) {
  const [choosing, setChoosing] = useState(false);
  return (
    <>
      <Button variant="ghost" size="sm" className="review-swap" aria-label={`Replace: ${position}`} onClick={() => setChoosing(true)}>
        <IconSwap size={16} />
        Replace
      </Button>
      {choosing && (
        <Modal align="bottom" width={480} title={`Replace ${name}`} onClose={() => setChoosing(false)} initialFocus="dialog">
          <p className="exercise-options-hint">{timed ? 'Its place, time, rest and note stay' : 'Its place, sets and reps stay'}.{row.targetWeight != null && ' The weight you planned doesn\u2019t.'}</p>
          <OtherExercises
            exercise={exercise}
            catalog={catalog}
            leaveOut={[row.exerciseId]}
            onPick={({ exerciseId }) => {
              onReplace(row.key, exerciseId);
              setChoosing(false);
            }}
          />
        </Modal>
      )}
    </>
  );
}

// A timed step's shared settings: Countdown or Until done, its time and the rest after it. What
// everyone doing the step sees, so only whoever manages the routine changes them; locked, they read
// as text. A Countdown's time is three pills: 0:30, 1:00 and Custom, which opens the time sheet and
// then shows the time picked (Nate: "it replaces the 'custom' pill with the time selected").
function StepSettings({ row, exercise, position, locked, lastInSection, onSettings, onCopyRest, onPickTime, own, onSets, onPickAfter, onPickBetween }) {
  const countdown = row.stepMode === COUNTDOWN;
  // What "Use for all steps" just did, said in the sheet: a toast would play out under it (Modal
  // paints over toasts). Shown while this step's rest is still the one copied, so changing it
  // again clears the line with no effect to run.
  const [copied, setCopied] = useState(null);
  const copiedLine = copied && copied.rest === row.restAfterSeconds ? copied.text : '';
  const rest = row.restAfterSeconds > 0 ? formatRestTime(row.restAfterSeconds) : 'None';
  if (locked) {
    return (
      <div className="routine-step-settings">
        <p className="routine-step-setting-line">
          {countdown ? (row.durationSeconds > 0 ? `Countdown ${formatRestTime(row.durationSeconds)}` : 'Countdown, no time set') : 'Until done'}
          {!lastInSection && row.restAfterSeconds > 0 ? ` · rest ${rest}` : ''}
        </p>
        <LockedNote row={row} />
      </div>
    );
  }
  const seconds = row.durationSeconds > 0 ? row.durationSeconds : null;
  const custom = seconds != null && !QUICK_TIMES.includes(seconds);
  return (
    <div className="routine-step-settings" role="group" aria-label={`Step settings: ${position}`}>
      <SegmentedToggle
        fill
        ariaLabel={`Step kind: ${position}`}
        value={countdown ? COUNTDOWN : UNTIL_DONE}
        onChange={(stepMode) => onSettings(row.key, { stepMode })}
        options={[
          { label: 'Countdown', value: COUNTDOWN },
          { label: 'Until done', value: UNTIL_DONE },
        ]}
      />
      <p className="routine-step-setting-hint">
        {countdown
          ? 'Counts down and moves on by itself.'
          : `Shows the target and waits for a tap${exercise?.trackingType === 'duration' ? ', however long it takes' : ''}.`}
      </p>
      {countdown && (
        <div className="routine-time-pills" role="group" aria-label={`Step time: ${position}`}>
          {QUICK_TIMES.map((t) => (
            <button
              key={t}
              type="button"
              className="routine-time-pill pressable"
              aria-pressed={seconds === t}
              onClick={() => onSettings(row.key, { durationSeconds: t })}
            >
              {formatRestTime(t)}
            </button>
          ))}
          <button
            type="button"
            className="routine-time-pill pressable"
            aria-pressed={custom}
            aria-label={custom ? `Custom time ${formatRestTime(seconds)}` : 'Custom time'}
            onClick={() => onPickTime(row.key, 'durationSeconds')}
          >
            {custom ? formatRestTime(seconds) : 'Custom'}
          </button>
          {seconds == null && <p className="routine-step-set-time routine-step-set-time--hint">Pick a time for this countdown.</p>}
        </div>
      )}
      {own && onSets && (
        <div className="routine-step-setting routine-step-sets">
          <span>Sets</span>
          <div className="routine-rounds-stepper" role="group" aria-label={`Sets: ${position}`}>
            <IconButton icon={IconMinus} label="Fewer sets" disabled={own.rounds < 2} onClick={() => onSets(row.key, own.rounds - 1)} />
            <span className="routine-rounds-value" aria-live="polite">
              {own.rounds}
            </span>
            <IconButton icon={IconPlus} label="More sets" disabled={own.rounds >= CIRCUIT_ROUNDS_MAX} onClick={() => onSets(row.key, own.rounds + 1)} />
          </div>
        </div>
      )}
      {own?.rounds > 1 && (
        <SettingButton label="Rest between sets" ariaLabel={`Rest between sets: ${position}`} value={restText(roundRestOf(own.circuit)) ?? 'None'} onClick={onPickBetween} />
      )}
      {own && lastInSection && !own.last && (
        <SettingButton label="Rest after" ariaLabel={`Rest after: ${position}`} value={restText(restAfterCircuit(own.circuit)) ?? 'None'} onClick={onPickAfter} />
      )}
      {!lastInSection && (
        <div className="routine-rest-after">
          <SettingButton label="Rest after" ariaLabel={`Rest after: ${position}`} value={rest} onClick={() => onPickTime(row.key, 'restAfterSeconds')} />
          {row.restAfterSeconds > 0 && (
            <Button variant="ghost" size="sm" onClick={() => setCopied({ rest: row.restAfterSeconds, text: onCopyRest(row.key) })}>
              Use for all steps
            </Button>
          )}
        </div>
      )}
      {!lastInSection && (
        <p className="routine-rest-copied" role="status">
          {copiedLine}
        </p>
      )}
    </div>
  );
}

// Which circuit an exercise is in, and the way into another or out of them all, for whoever doesn't drag. One quiet
// "Add" while it is in none, like everything unused here. Only between circuits the routine has, an empty one too:
// More options is the one place that makes one (Nate, 2026-12-28).
function StepPlace({ name, position, now, circuits, onPlace }) {
  const [open, setOpen] = useState(false);
  const label = SUPERSET_OR_CIRCUIT;
  const inOne = !now.loose;
  const places = [
    { to: OWN, title: 'On its own', hint: 'Not in a superset or circuit', here: !inOne },
    ...circuits.map((g) => ({
      to: g.empty ? NEW_CIRCUIT : g.circuit.id,
      title: titleOf(g),
      hint: g.empty ? 'Empty' : repeatsText(g.circuit, g.steps.length),
      here: g.index === now.index,
    })),
  ];
  return (
    <>
      {inOne ? (
        <div className="routine-step-place">
          <SettingButton label={label} ariaLabel={`${label}: ${position}`} value={titleOf(now)} onClick={() => setOpen(true)} />
        </div>
      ) : (
        <AddRow label={label} ariaLabel={`Add to a superset or circuit: ${position}`} onClick={() => setOpen(true)} />
      )}
      {open && (
        <Modal align="bottom" width={STEP_SHEET_WIDTH} title={`Where ${name} goes`} initialFocus="dialog" onClose={() => setOpen(false)}>
          <div className="builder-more-list">
            {places.map(({ to, title, hint, here }) => (
              <button
                key={to ?? 'only'}
                type="button"
                className="builder-more-row pressable"
                aria-pressed={here}
                onClick={() => {
                  setOpen(false);
                  if (!here) onPlace(to);
                }}
              >
                <span>
                  <strong>{title}</strong>
                  <span>{hint}</span>
                </span>
                {here && <IconCheck size={18} />}
              </button>
            ))}
          </div>
        </Modal>
      )}
    </>
  );
}

// The pills beside Custom.
const QUICK_TIMES = [30, 60];

const STEP_SHEET_WIDTH = 480;

function LockedNote({ row }) {
  return row.note ? <p className="routine-step-setting-line routine-step-setting-note">{row.note}</p> : null;
}

// How long to do a time exercise in a self-paced routine, where Log's timer opens (timedSteps.js#holdSeconds). The
// same time a timed routine counts down from, so turning Timed on or off keeps it. Each set's length, so there is
// nothing to choose between here: a Countdown or Until done is the player's.
function StepTime({ row, exercise, position, locked, onPickTime }) {
  if (!isTimeExercise(exercise)) return null;
  const seconds = holdSeconds(row, exercise);
  if (locked) return seconds != null && <p className="routine-step-setting-line">Time {formatRestTime(seconds)}</p>;
  const pick = () => onPickTime(row.key, 'durationSeconds');
  if (seconds == null) return <AddRow label="Time" ariaLabel={`Add a time: ${position}`} onClick={pick} />;
  return <SettingButton label="Time" ariaLabel={`Time: ${position}`} value={formatRestTime(seconds)} onClick={pick} />;
}

// The step note (V143): one line everyone doing the step sees ("Easy pace", "Incline 6", "Left
// side"), in both kinds of routine (Nate, 2026-12-28). Not the exercise note or a session note, so it is never called just "Note" (coaching.md's
// note table). Open while the sheet is, once there is or was one.
function StepNote({ row, position, onSettings }) {
  const [open, setOpen] = useState(!!row.note);
  if (!open) return <AddRow label="Step note" ariaLabel={`Add a step note: ${position}`} onClick={() => setOpen(true)} />;
  return (
    <label className="routine-step-target routine-step-note">
      <span>Step note</span>
      <Input
        autoFocus={!row.note}
        value={row.note ?? ''}
        aria-label={`Step note: ${position}`}
        placeholder="e.g. Easy pace"
        maxLength={STEP_NOTE_MAX}
        autoComplete="off"
        onChange={(e) => onSettings(row.key, { note: e.target.value === '' ? null : e.target.value })}
      />
      {/* Near the limit, how near: the field stops at STEP_NOTE_MAX, and in one line the end of a long
          note is out of sight, so it read as cut off for no reason (Duet, Dec 11). */}
      {(row.note?.length ?? 0) >= STEP_NOTE_MAX - 40 && (
        <span className="routine-step-note-count" aria-live="polite">
          {row.note.length} / {STEP_NOTE_MAX}
        </span>
      )}
    </label>
  );
}

const dndAccessibility = dragInstructions('exercise');

const mutedStyle = { color: 'var(--color-muted)', fontSize: 'var(--text-base)', marginTop: 'var(--space-5)' };
