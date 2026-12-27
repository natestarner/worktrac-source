import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import TagsRow from './TagsRow';
import TargetField from './TargetField';
import { useLocation, useNavigate } from 'react-router-dom';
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
import { EARLY_ACCESS, hasEarlyAccess } from '../../utils/earlyAccess';
import { accountVocab } from '../../utils/accountVocab';
import { FIELD_LIMITS } from '../../utils/fieldLimits';
import { exerciseMuscles, muscleName } from '../../utils/muscles';
import { formatRestTime } from '../../utils/datetime';
import { exerciseCount } from '../../utils/routineCard';
import { loadTypeOf, weightLabel } from '../../utils/exerciseLoad';
import {
  COUNTDOWN,
  MAIN,
  ROUNDS_MAX,
  SECTIONS,
  SECTION_NAMES,
  SETS_MAX,
  STEP_NOTE_MAX,
  UNTIL_DONE,
  hasSections,
  needsTime,
  roundsOf,
  routineTotalLines,
  sectionOf,
  setCountOf,
  stepSummary,
  stepTarget,
  stepTargetText,
  targetFieldsFor,
  withStepDefaults,
} from '../../utils/timedSteps';
import BackLink from '../shared/BackLink';
import Button from '../shared/Button';
import Switch from '../shared/Switch';
import ExerciseThumb from '../shared/ExerciseThumb';
import IconButton from '../shared/IconButton';
import Input from '../shared/Input';
import SectionLabel from '../shared/SectionLabel';
import SegmentedToggle from '../shared/SegmentedToggle';
import Skeleton from '../shared/Skeleton';
import DurationPickerSheet from '../shared/DurationPickerSheet';
import Modal from '../shared/Modal';
import { IconChevronRight, IconGripVertical, IconInfo, IconMinus, IconPlus } from '../shared/icons';
import { RoundHeadings, RoundLine, RoundSwitch } from './RoundLines';
import { RoundRestLine, RoutineSection, StepSheetHead } from './RoutineParts';
import { ExercisePreviewSheet } from '../exercise/ExercisePreview';
import StepAlternatives from './StepAlternatives';
import { MAX_ROUTINE_EXERCISES, routineFullMessage } from './routineLimits';
import RoutineExercisePicker from './RoutineExercisePicker';
import {
  addRowAlternative,
  appendExercises,
  checkedExerciseId,
  chooseRowExercise,
  clearRowTarget,
  copyRestSummary,
  copyRestToSection,
  draftFromRoutine,
  duplicateRow,
  isDraftDirty,
  isUsableDraft,
  moveRow,
  moveRowByOne,
  removeRow,
  removeRowAlternative,
  restoreRow,
  routineRequest,
  setDraftFamily,
  setRowAlternativeNote,
  setDraftName,
  setDraftRoundRest,
  setDraftRounds,
  setDraftTimed,
  setRowRoundTarget,
  setRowSetCount,
  setRowSettings,
  setRowSplit,
  setRowTarget,
  splitTargets,
  targetUnitOf,
  targetsRequest,
} from './routineDraft';
import { suggestedType } from '../../utils/workoutType';
import { ROUTINES_PATH, addExercisesPath, builderPath, builderRouteFromPath } from './routineRoutes';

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
// Saving is Tier-3 (createRoutine/updateRoutine are not idempotent, so never queued), through
// useGatedMutation. A refused or failed save keeps the page and the draft exactly as they were.
export default function RoutineBuilder() {
  const location = useLocation();
  const navigate = useNavigate();
  const goBack = useGoBack(ROUTINES_PATH);
  const route = builderRouteFromPath(location.pathname);
  const { activePersonId, routineDraft, setRoutineDraft, updateRoutineDraft, clearRoutineDraft } = useAppState();
  const { account, people } = useAuth();
  const { selfPersonId } = useAccountAccess();
  const { showToast } = useUI();
  const { routines, loading: routinesLoading, refetch: refetchRoutines } = useRoutines(activePersonId);
  const { exercises: catalog, loading: catalogLoading, unavailable: catalogUnavailable, refetch: refetchCatalog } = useExercises();
  const { exercises: personExercises, refetch: refetchPersonExercises } = usePersonExercises(activePersonId);
  const { run } = useGatedMutation();
  const queryClient = useQueryClient();

  const routineId = route?.routineId ?? null;
  const routine = routineId == null ? null : routines.find((r) => r.id === routineId) ?? null;
  const usable = isUsableDraft(routineDraft);
  const draftHere = usable && routineDraft.routineId === routineId;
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

  // Start this page's draft when there isn't one for it: from the routine being edited (once the
  // list has it), or empty for a new one. A draft with changes for some OTHER routine is never
  // replaced here -- the page goes back to that draft instead (below).
  useEffect(() => {
    if (leavingRef.current || !route || draftHere || draftElsewhereDirty) return;
    if (routineId == null) setRoutineDraft(draftFromRoutine(null));
    else if (routine) setRoutineDraft(draftFromRoutine(routine));
  }, [route, draftHere, draftElsewhereDirty, routineId, routine, setRoutineDraft]);

  useEffect(() => {
    if (leavingRef.current || !draftElsewhereDirty) return;
    navigate(builderPath(routineDraft.routineId), { replace: true });
  }, [draftElsewhereDirty, routineDraft, navigate]);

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
    const request = routineRequest(draft, account?.defaultUnit, exerciseOf);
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
    return save(request);
  }

  // Back to the list at its top, where a new routine lands. The page kept the builder's scroll, so a
  // long list opened partway down with the routine just saved out of sight (Duet, Dec 13).
  function leaveForRoutines() {
    navigate(ROUTINES_PATH, { replace: true });
    window.scrollTo(0, 0);
  }

  const save = run(
    async (request) => {
      if (draft.routineId == null) await createRoutine(activePersonId, request);
      else await updateRoutine(activePersonId, draft.routineId, request);
      leavingRef.current = true;
      clearRoutineDraft();
      refetchRoutines();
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
      await saveRoutineTargets(activePersonId, draft.routineId, targets);
      leavingRef.current = true;
      clearRoutineDraft();
      refetchRoutines();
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

  function openAddScreen() {
    // `fromBuilder` says this entry was pushed from here, so leaving the add screen can pop back to
    // it instead of piling a second builder entry on top (RoutineExercisePicker#close).
    navigate(addExercisesPath(builderPath(routineId)), { state: { fromBuilder: true } });
  }

  function closeAddScreen() {
    if (location.state?.fromBuilder) navigate(-1);
    else navigate(builderPath(routineId), { replace: true });
  }

  function handleAdd(exerciseIds, section) {
    updateRoutineDraft((d) => appendExercises(d, exerciseIds, exerciseOf, section));
    setExercisesError(null);
    closeAddScreen();
  }

  // Remove is in the step editor, undone from its toast (the hand-off): the row goes back where it was.
  function handleRemove(key, name) {
    const index = draft.rows.findIndex((r) => r.key === key);
    if (index === -1) return;
    const row = draft.rows[index];
    updateRoutineDraft((d) => removeRow(d, key));
    showToast(`Removed ${name}`, {
      // Long enough to read a long name and reach Undo (Duet, Dec 11: the first tap missed it).
      durationMs: 8000,
      action: { label: 'Undo', onClick: () => updateRoutineDraft((d) => restoreRow(d, row, index)) },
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
        // Sections play only in the timed player, so only a Timed routine offers them (Nate, Dec 13:
        // a standard routine runs on the Log page, which has none).
        showSections={!!draft.timed && (hasEarlyAccess(account, EARLY_ACCESS.TIMED_ROUTINES) || hasSections(draft))}
        rounds={roundsOf(draft)}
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
  const canShare = familyRoutines && (people?.length ?? 0) >= 2 && account?.membersSeeEveryone !== false;
  // Where members can't see each other (a Pro practice on Private), Family is not offered; say why,
  // to whoever could change it, rather than leave the switch silently missing (Duet, Dec 11).
  const familyNeedsShared =
    familyRoutines && (people?.length ?? 0) >= 2 && account?.membersSeeEveryone === false && !draft.family;

  return (
    <BuilderPage
      draft={draft}
      targetsLabel={targetsLabel}
      // Already Family stays switchable off, wherever the household now stands.
      showFamilySwitch={draft.editable !== false && (canShare || !!draft.family)}
      // Already Timed stays switchable off, like Family.
      showTimedSwitch={draft.editable !== false && (timedRoutines || !!draft.timed)}
      familyNeedsShared={draft.editable !== false && familyNeedsShared}
      // Rounds ride on the timed-routines early access (the hand-off: no new flag), and stay on a
      // routine that already has rounds or sections. A TIMED routine only: a standard one runs on the
      // Log page, which plays no rounds (Nate, Dec 13). Timed off keeps them, hidden.
      showRounds={draft.editable !== false && !!draft.timed && (timedRoutines || hasSections(draft))}
      vocab={accountVocab(account?.vocab)}
      defaultUnit={account?.defaultUnit ?? 'lb'}
      onFamily={(on) => updateRoutineDraft((d) => setDraftFamily(d, on))}
      onTimed={(on) => updateRoutineDraft((d) => setDraftTimed(d, on, exerciseOf))}
      onTags={updateRoutineDraft}
      onRounds={(n) => updateRoutineDraft((d) => setDraftRounds(d, n))}
      onRoundRest={(patch) => updateRoutineDraft((d) => setDraftRoundRest(d, patch))}
      onSettings={(key, patch) => updateRoutineDraft((d) => setRowSettings(d, key, patch))}
      onCopyRest={(key) => {
        updateRoutineDraft((d) => copyRestToSection(d, key));
        return copyRestSummary(draft, key);
      }}
      onDuplicate={(key) => updateRoutineDraft((d) => duplicateRow(d, key))}
      onTarget={(key, patch) => updateRoutineDraft((d) => setRowTarget(d, key, patch, account?.defaultUnit))}
      onSplitTargets={(key, on) => updateRoutineDraft((d) => setRowSplit(d, key, on))}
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
      onMoveByOne={(index, dir, sections) => updateRoutineDraft((d) => moveRowByOne(d, index, dir, { sections }))}
      onRemove={handleRemove}
      onAddExercises={openAddScreen}
      onBack={handleBack}
      onSave={handleSave}
    />
  );
}

// The builder (the routine builder hand-off, Dec 2026). Laid out like the review screen: a compact
// list (no card per step), one container per section with its heading above it, and on a routine
// that repeats, the Workout container gets the accent border, a "Repeats 3 times" strip and the rest
// between rounds at its foot. A plain routine (one round, no warm-up or cool-down) is one container
// under "Exercises", as before. Tapping a step opens its editor, a bottom sheet. Cancel and Save sit
// in a bar at the top (Duet loop 5, N20); the total stays in a bar at the bottom of the page.
function BuilderPage({
  draft,
  targetsLabel,
  showFamilySwitch,
  familyNeedsShared,
  showTimedSwitch,
  showRounds,
  vocab,
  defaultUnit,
  onFamily,
  onTimed,
  onTags,
  onRounds,
  onRoundRest,
  onSettings,
  onCopyRest,
  onDuplicate,
  onTarget,
  onSplitTargets,
  onRoundTarget,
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
  onMoveByOne,
  onRemove,
  onAddExercises,
  onBack,
  onSave,
}) {
  const isEditing = draft.routineId != null;
  const locked = draft.editable === false;
  const timed = !!draft.timed;
  const rounds = roundsOf(draft);
  // A timed routine's steps as they will run and be saved: one with no settings yet (added while Timed
  // was off, or by an older build) shows its defaults, which routineRequest also sends.
  const rows = timed ? draft.rows.map((r) => withStepDefaults(r, exerciseById.get(r.exerciseId))) : draft.rows;
  // Headings only on a timed routine, the one kind that plays them (standard ones keep theirs, hidden).
  const structured = timed && hasSections(draft, rows);
  // The time sheet, open for one step's time or rest, or the rest between rounds: { key, field } or
  // { round: true }. Local: a reload closing it loses nothing.
  const [timeSheet, setTimeSheet] = useState(null);
  const sheetRow = timeSheet?.key != null ? rows.find((r) => r.key === timeSheet.key) : null;
  // The step open in the editor sheet. Local, like the time sheet.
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

  function announce(row, index, section) {
    const where = structured ? ` in ${SECTION_NAMES[section].toLowerCase()}` : '';
    setLiveMessage(`${nameOf(row)} moved to step ${index + 1} of ${rows.length}${where}.`);
  }

  function moveByKey(index, dir) {
    // The same rule the draft applies, worked out here first to say where the step went.
    const moved = moveRowByOne({ rows }, index, dir, { sections: structured }).rows;
    if (moved === rows) return;
    const row = rows[index];
    const to = moved.findIndex((r) => r.key === row.key);
    const crosses = sectionOf(moved[to]) !== sectionOf(row);
    announce(row, to, sectionOf(moved[to]));
    if (crosses) refocusKey.current = row.key;
    onMoveByOne(index, dir, structured);
  }

  function handleDragEnd({ active, over }) {
    setActiveKey(null);
    if (!over || active.id === over.id) return;
    const from = rows.findIndex((r) => r.key === active.id);
    const to = rows.findIndex((r) => r.key === over.id);
    if (from === -1 || to === -1) return;
    announce(rows[from], to, sectionOf(rows[to]));
    onMove(from, to);
  }

  const activeRow = rows.find((r) => r.key === activeKey);
  const editingIndex = rows.findIndex((r) => r.key === editingKey);
  const editingRow = editingIndex === -1 ? null : rows[editingIndex];
  const groups = SECTIONS.map((section) => ({
    section,
    rows: rows.map((row, index) => ({ row, index })).filter(({ row }) => sectionOf(row) === section),
  })).filter((g) => g.rows.length > 0);
  const totals = timed && rows.length > 0 ? routineTotalLines(rows, draft) : null;

  function stepRow({ row, index }, posInSection, sectionCount) {
    return (
      <StepRow
        key={row.key}
        row={row}
        index={index}
        total={rows.length}
        rounds={rounds}
        exercise={exerciseById.get(row.exerciseId)}
        doing={exerciseById.get(checkedExerciseId(row))}
        orLine={orLine(row)}
        name={nameOf(row)}
        locked={locked}
        timed={timed}
        // No rest after the last step of a section, as after the last step of a routine.
        lastInSection={posInSection === sectionCount - 1}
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
          aria-label={isEditing ? 'Save' : 'Save routine'}
        >
          Save
        </Button>
      </div>

      {/* The routine's own settings: the name, Family, Timed and Rounds, straight on the page (Nate,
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
          {/* One card of rows (N20): its tags, then the switches, each with its hint and the Switch on the
              right; the privacy line sits in it as muted text with an info icon. */}
          <div className="routine-builder-options">
            <TagsRow draft={draft} suggestion={suggestedType(draft, (id) => exerciseById.get(id))} onChange={onTags} />
            {showFamilySwitch && (
              <div className="routine-builder-switch-row">
                <span>
                  {/* "Family", or "Group" on Pro: a trainer's clients are not a family (Nate, Dec 13). */}
                  <strong>{capitalize(vocab.group)}</strong>
                  <span id="routine-family-help" className="routine-builder-switch-hint">
                    Everyone in the {vocab.account} sees this routine and sets their own targets. Only you,
                    the {vocab.owner} and {vocab.manager}s change its steps.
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
          {showRounds && (
            <div className="routine-rounds">
              <span>
                <strong>Rounds</strong>
                <br />
                <span className="routine-rounds-help">{rounds > 1 ? `The workout repeats ${rounds} times` : 'Repeat the workout steps'}</span>
              </span>
              <div className="routine-rounds-stepper" role="group" aria-label="Rounds">
                <IconButton icon={IconMinus} label="Fewer rounds" disabled={rounds <= 1} onClick={() => onRounds(rounds - 1)} />
                <span className="routine-rounds-value" aria-live="polite">
                  {rounds}
                </span>
                <IconButton icon={IconPlus} label="More rounds" disabled={rounds >= ROUNDS_MAX} onClick={() => onRounds(rounds + 1)} />
              </div>
            </div>
          )}
        </div>
      )}

      {/* Zero-sized and always mounted: a screen reader only announces changes WITHIN an existing
          live region. */}
      <div aria-live="polite" className="sr-only">
        {liveMessage}
      </div>

      {rows.length === 0 ? (
        <>
          <SectionLabel className="routine-builder-section">Exercises</SectionLabel>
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
            {!structured ? (
              <>
                <SectionLabel className="routine-builder-section">Exercises</SectionLabel>
                {/* Nate, 2026-12-25: a "tasteful little note" that a self-paced routine with no targets
                    still fills in. Not on a timed one, whose player shows only the targets it has. */}
                {!timed && (
                  <p className="routine-targets-note">
                    Targets are optional. Without them, Log fills in the weight and reps from last time.
                  </p>
                )}
                <div className="routine-list">
                  <ol className="routine-steps">{rows.map((row, index) => stepRow({ row, index }, index, rows.length))}</ol>
                </div>
              </>
            ) : (
              groups.map(({ section, rows: sectionRows }) => {
                const repeats = section === MAIN && rounds > 1;
                return (
                  <RoutineSection
                    key={section}
                    heading={SECTION_NAMES[section]}
                    repeats={repeats}
                    rounds={rounds}
                    count={exerciseCount({ exercises: sectionRows.map(({ row }) => row) })}
                    footer={
                      repeats && timed && <RoundRestRow draft={draft} locked={locked} onOpen={() => setTimeSheet({ round: true })} />
                    }
                  >
                    {sectionRows.map((item, i) => stepRow(item, i, sectionRows.length))}
                  </RoutineSection>
                );
              })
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

      {!locked && (
        <Button variant="secondary" fullWidth onClick={onAddExercises} className="routine-builder-add">
          <IconPlus size={16} />
          Add exercises
        </Button>
      )}

      {/* The bottom bar: the total, always in reach. Save is in the top bar since N20. */}
      {totals && (totals.main || totals.sub) && (
        <div className="routine-builder-bar">
          <div className="routine-builder-total">
            {totals?.main && <strong>{totals.main}</strong>}
            {totals?.sub && <span>{totals.main ? totals.sub : capitalize(totals.sub.replace(/^plus /, ''))}</span>}
          </div>
        </div>
      )}

      {/* While About this exercise is open the step's sheet steps aside (one sheet at a time: both
          carry the exercise's name), and comes back when About closes. */}
      {editingRow && !preview && (
        <StepEditor
          row={editingRow}
          exercise={exerciseById.get(editingRow.exerciseId)}
          name={nameOf(editingRow)}
          context={stepContext(editingRow, rows, editingIndex, structured, rounds)}
          position={`${nameOf(editingRow)} (${editingIndex + 1} of ${rows.length})`}
          locked={locked}
          timed={timed}
          lastInSection={!rows[editingIndex + 1] || sectionOf(rows[editingIndex + 1]) !== sectionOf(editingRow)}
          split={splitTargets(editingRow, draft)}
          targetsLabel={targetsLabel}
          defaultUnit={defaultUnit}
          onSettings={onSettings}
          onCopyRest={onCopyRest}
          onTarget={onTarget}
          onSplitTargets={onSplitTargets}
          onRoundTarget={onRoundTarget}
          onSetCount={onSetCount}
          onClearTarget={onClearTarget}
          exerciseOf={(id) => exerciseById.get(id)}
          catalog={catalog}
          othersDoing={othersDoing}
          onChooseExercise={onChooseExercise}
          onAddAlternative={onAddAlternative}
          onRemoveAlternative={onRemoveAlternative}
          onAlternativeNote={onAlternativeNote}
          rounds={rounds}
          onPickTime={(key, field) => setTimeSheet({ key, field })}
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
          valueSeconds={sheetRow[timeSheet.field] ?? 0}
          clearable={timeSheet.field === 'restAfterSeconds'}
          onChange={(seconds) => {
            if (timeSheet.field === 'durationSeconds' && seconds == null) return;
            onSettings(timeSheet.key, { [timeSheet.field]: seconds });
          }}
          onClose={() => setTimeSheet(null)}
        />
      )}
      {/* The rest between rounds: the same sheet, with "Until ready" above the wheel. */}
      {timeSheet?.round && (
        <RoundRestSheet draft={draft} onRoundRest={onRoundRest} onClose={() => setTimeSheet(null)} />
      )}
    </section>
  );
}

// The rest between rounds: a time on the wheel, or Until ready. Both are this sheet's own until Done,
// like the wheel on every other time sheet (the X keeps neither), and picking a time unticks Until
// ready at once, as the hand-off says (Duet, Dec 11: it stayed ticked until Done). The time is kept
// under Until ready, hidden, as the stored value is.
function RoundRestSheet({ draft, onRoundRest, onClose }) {
  const [untilReady, setUntilReady] = useState(draft.roundRestUntilReady === true);
  const [picked, setPicked] = useState(false);
  return (
    <DurationPickerSheet
      title="Rest between rounds"
      valueSeconds={draft.roundRestSeconds ?? 0}
      onDraftChange={(seconds) => {
        setPicked(true);
        if (seconds > 0) setUntilReady(false);
      }}
      onChange={(seconds) => {
        // Done with the wheel untouched keeps the time as it was.
        const time = picked ? (seconds > 0 ? seconds : null) : draft.roundRestSeconds > 0 ? draft.roundRestSeconds : null;
        onRoundRest({ seconds: time, untilReady });
      }}
      onClose={onClose}
    >
      <label className="routine-builder-toggle routine-round-ready">
        <input type="checkbox" checked={untilReady} onChange={(e) => setUntilReady(e.target.checked)} aria-label="Until ready" />
        <span>
          <strong>Until ready</strong>
          <br />
          <span>Waits for a tap before the next round.</span>
        </span>
      </label>
    </DurationPickerSheet>
  );
}

function capitalize(text) {
  return text.replace(/^./, (c) => c.toUpperCase());
}

// "Workout · every round · step 3", or on a plain routine "Step 3 of 7".
function stepContext(row, rows, index, structured, rounds) {
  if (!structured) return `Step ${index + 1} of ${rows.length}`;
  const section = sectionOf(row);
  const inSection = rows.slice(0, index + 1).filter((r) => sectionOf(r) === section).length;
  const plays = section === MAIN && rounds > 1 ? 'every round' : 'plays once';
  return `${SECTION_NAMES[section]} · ${plays} · step ${inSection}`;
}

function roundRestText(draft) {
  if (draft.roundRestUntilReady === true) return 'Until ready';
  return draft.roundRestSeconds > 0 ? formatRestTime(draft.roundRestSeconds) : 'None';
}

// The foot of the repeating Workout container: the rest after each round but the last.
function RoundRestRow({ draft, locked, onOpen }) {
  const value = roundRestText(draft);
  if (locked) return <RoundRestLine value={value} />;
  return (
    <button type="button" className="routine-round-rest pressable" aria-label={`Rest between rounds ${value}`} onClick={onOpen}>
      <span>Rest between rounds</span>
      <span className="routine-round-rest-value">
        {value}
        <IconChevronRight size={14} />
      </span>
    </button>
  );
}

// One step: a compact row (the hand-off: no card per step). The grip carries the drag
// (setActivatorNodeRef, never the row: this is a scrolling page, and a row-wide activator would fight
// every scroll) and the arrow keys. The rest of the row is ONE button that opens the step's editor,
// named "Details: {name} (3 of 7)" like the chevron it replaced. Under it, on a timed routine, the
// rest after the step ("Rest 0:15" / "No rest"), inside the same list item so it moves with its step.
function StepRow({ row, index, total, rounds, exercise, doing, orLine, name, locked, timed, lastInSection, onOpen, onPickTime, onMoveByKey }) {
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
  const summary = [timed ? stepSummary(row, doing, rounds) : stepTargetText(row, doing), row.note?.trim() ?? ''].filter(Boolean).join(' · ');
  const rest = timed && !lastInSection ? (row.restAfterSeconds > 0 ? row.restAfterSeconds : 0) : null;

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
            {(summary || setTime) && (
              <span className="routine-step-summary">
                {setTime && <span className="routine-step-set-time">No time set</span>}
                {setTime && summary ? ' · ' : ''}
                {summary}
              </span>
            )}
          </span>
          <IconChevronRight size={18} className="routine-step-chevron" />
        </button>
      </div>
      {rest != null &&
        (locked ? (
          rest > 0 && <p className="routine-step-rest">Rest {formatRestTime(rest)}</p>
        ) : (
          <button
            type="button"
            className="routine-step-rest pressable"
            aria-label={rest > 0 ? `Rest ${formatRestTime(rest)} after ${position}` : `No rest after ${position}`}
            onClick={() => onPickTime(row.key, 'restAfterSeconds')}
          >
            {rest > 0 ? `Rest ${formatRestTime(rest)}` : 'No rest'}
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
  defaultUnit,
  onSettings,
  onCopyRest,
  onTarget,
  onSplitTargets,
  onRoundTarget,
  onSetCount,
  onClearTarget,
  onPickTime,
  onDuplicate,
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
  const muscles = exerciseMuscles(exercise);
  const muscleLine = [...muscles.primary, ...muscles.secondary].map(muscleName).filter(Boolean).join(', ');
  return (
    <Modal align="bottom" width={STEP_SHEET_WIDTH} title={name} onClose={onClose}>
      <StepSheetHead exercise={exercise} context={context}>
        <span className="routine-step-muscles">{muscleLine || 'No muscles listed for this exercise.'}</span>
      </StepSheetHead>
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
        />
      )}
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
      {timed ? (
        <TimedTargets
          key={doing}
          row={row}
          exercise={doingExercise}
          position={position}
          label={targetsFor}
          rounds={rounds}
          split={split}
          defaultUnit={defaultUnit}
          onTarget={onTarget}
          onSplitTargets={onSplitTargets}
          onRoundTarget={onRoundTarget}
        />
      ) : (
        <SetTargets
          key={doing}
          row={row}
          exercise={doingExercise}
          position={position}
          label={targetsFor}
          split={split}
          defaultUnit={defaultUnit}
          onTarget={onTarget}
          onSplitTargets={onSplitTargets}
          onRoundTarget={onRoundTarget}
          onSetCount={onSetCount}
          onClearTarget={onClearTarget}
        />
      )}
      {timed && !locked && <StepNote row={row} position={position} onSettings={onSettings} />}
      {exercise && (
        <Button variant="ghost" size="sm" className="routine-step-about" onClick={() => onPreview({ id: exercise.id, name: exercise.name })}>
          About this exercise
        </Button>
      )}
      <div className="step-editor-buttons">
        {timed && !locked && (
          <Button variant="secondary" onClick={() => onDuplicate(row.key)} aria-label={`Duplicate: ${position}`}>
            Duplicate
          </Button>
        )}
        {!locked && (
          <Button variant="secondary" className="step-editor-remove" onClick={() => onRemove(row.key)} aria-label={`Remove: ${position}`}>
            Remove
          </Button>
        )}
        <Button variant="primary" onClick={onClose} className="step-editor-done">
          Done
        </Button>
      </div>
    </Modal>
  );
}

// A timed step's shared settings: Countdown or Until done, its time and the rest after it. What
// everyone doing the step sees, so only whoever manages the routine changes them; locked, they read
// as text. A Countdown's time is three pills: 0:30, 1:00 and Custom, which opens the time sheet and
// then shows the time picked (Nate: "it replaces the 'custom' pill with the time selected").
function StepSettings({ row, exercise, position, locked, lastInSection, onSettings, onCopyRest, onPickTime }) {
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
        {row.note && <p className="routine-step-setting-line routine-step-setting-note">{row.note}</p>}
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
      {!lastInSection && (
        <div className="routine-rest-after">
          <SettingButton label="Rest after" ariaLabel={`Rest after: ${position}`} value={rest} onClick={() => onPickTime(row.key, 'restAfterSeconds')} />
          <Button variant="ghost" size="sm" onClick={() => setCopied({ rest: row.restAfterSeconds, text: onCopyRest(row.key) })}>
            Use for all steps
          </Button>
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

// The pills beside Custom.
const QUICK_TIMES = [30, 60];

const STEP_SHEET_WIDTH = 480;

// A setting whose value is picked on the time sheet: the label on the left, the value on the right.
function SettingButton({ label, ariaLabel, value, onClick }) {
  return (
    <button type="button" className="routine-step-setting pressable" aria-label={`${ariaLabel} ${value}`} onClick={onClick}>
      <span>{label}</span>
      <span className="routine-step-setting-value">{value}</span>
    </button>
  );
}

// The step note (V143): one line everyone doing the step sees ("Easy pace", "Incline 6", "Left
// side"). Not the exercise note or a session note, so it is never called just "Note" (coaching.md's
// note table).
function StepNote({ row, position, onSettings }) {
  return (
    <label className="routine-step-target routine-step-note">
      <span>Step note</span>
      <Input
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

// Which numbers a target asks for (utils/timedSteps.js#targetFieldsFor): a rep exercise both, a weighted
// Time exercise (a carry) the weight, any other Time exercise neither. Unknown (a catalog still loading)
// asks both.
function fieldsOf(exercise) {
  return exercise ? targetFieldsFor(exercise) : { weight: true, reps: true };
}

// One person's own targets for one step of a timed routine ("Your targets", phase 2a). A step that repeats
// can have a target per round (V176): the switch above the numbers turns its one "Every round" line into a
// line each. Weight and reps go together, so a Time exercise has no switch.
function TimedTargets({ row, exercise, position, label, rounds, split, onSplitTargets, ...lines }) {
  const fields = fieldsOf(exercise);
  if (!fields.weight && !fields.reps) return null;
  const repeats = rounds > 1 && sectionOf(row) === MAIN;
  const canSplit = repeats && fields.weight && fields.reps;
  const each = canSplit ? split : null;
  const inherited = !each && fields.reps && row.targetReps == null && row.inheritedReps != null;
  return (
    <div className="routine-step-targets" role="group" aria-label={`${label}: ${position}`}>
      <span className="routine-builder-label">{label}</span>
      {canSplit && (
        <RoundSwitch label="Different weight and reps each round" checked={each != null} onChange={(on) => onSplitTargets(row.key, on)} />
      )}
      <TargetLines {...lines} row={row} exercise={exercise} position={position} each={each} noun="round" all={repeats ? 'Every round' : 'Target'} />
      {/* A family routine hands someone with no reps of their own the creator's (RoutineExerciseDto),
          but the player and review never use them (playSteps.js; Duet, Dec 8), so neither does this:
          no grey number, and the hint says what playing shows instead (Duet, Dec 11). */}
      {inherited && <p className="routine-step-hint">Until you set your own, the player shows a dash here.</p>}
    </div>
  );
}

// The same for a self-paced routine, where a target also says how many sets (V180). Optional, so an
// exercise without one is a single quiet row (Nate, Dec 6: fields on every step were "one more thing to
// look past"). A hold's target is its number of sets alone.
function SetTargets({ row, exercise, position, label, split, onSplitTargets, onSetCount, onClearTarget, ...lines }) {
  const fields = fieldsOf(exercise);
  // Open while the sheet is, once there is or was a target: emptying the last box must not take the
  // boxes away from under the keyboard.
  const [open, setOpen] = useState(() => stepTarget(row, exercise) != null);
  // Add and Clear replace each other, so each hands the focus to what took its place.
  const focusRef = useRef(null);
  const [toggled, setToggled] = useState(false);
  useEffect(() => {
    if (toggled) focusRef.current?.focus();
  }, [open, toggled]);
  const toggle = (next) => {
    setOpen(next);
    setToggled(true);
  };
  if (!open) {
    return (
      <button
        type="button"
        ref={focusRef}
        className="routine-step-setting routine-targets-add pressable"
        aria-label={`Add ${label.replace(/^Your/, 'your')}: ${position}`}
        onClick={() => {
          onSetCount(row.key);
          toggle(true);
        }}
      >
        <span>{label}</span>
        <span className="routine-step-setting-value">Add</span>
      </button>
    );
  }
  const count = setCountOf(row);
  const canSplit = count > 1 && fields.weight && fields.reps;
  return (
    <div className="routine-step-targets" role="group" aria-label={`${label}: ${position}`} tabIndex={-1} ref={focusRef}>
      <div className="routine-targets-head">
        <span className="routine-builder-label">{label}</span>
        <button
          type="button"
          className="routine-targets-clear pressable"
          onClick={() => {
            onClearTarget(row.key);
            toggle(false);
          }}
        >
          Clear targets
        </button>
      </div>
      <div className="routine-targets-sets">
        <span>Sets</span>
        <div className="routine-rounds-stepper" role="group" aria-label="Sets">
          <IconButton icon={IconMinus} label="Fewer sets" disabled={!(count > 1)} onClick={() => onSetCount(row.key, count - 1)} />
          <span className="routine-rounds-value" aria-live="polite">
            {count ?? '–'}
          </span>
          <IconButton icon={IconPlus} label="More sets" disabled={count >= SETS_MAX} onClick={() => onSetCount(row.key, (count ?? 0) + 1)} />
        </div>
      </div>
      {canSplit && (
        <RoundSwitch label="Different weight and reps each set" checked={split != null} onChange={(on) => onSplitTargets(row.key, on)} />
      )}
      <TargetLines {...lines} row={row} exercise={exercise} position={position} each={canSplit ? split : null} noun="set" all={count === 1 ? 'Target' : 'Every set'} />
      {fields.weight && <p className="routine-step-hint">Leave the weight blank to start from last time.</p>}
    </div>
  );
}

// The boxes: one line for all of them, or one each. The draft holds numbers; each field keeps its own text
// so "12." can be typed on the way to "12.5". Nothing half-typed is ever saved: a value that isn't a number
// yet leaves the draft as it was.
function TargetLines({ row, exercise, position, each, noun, all, defaultUnit, onTarget, onRoundTarget }) {
  const fields = fieldsOf(exercise);
  if (!fields.weight && !fields.reps) return null;
  const unit = targetUnitOf(row, defaultUnit);
  const boxes = (target, name, onCommit) => ({
    weight: fields.weight && (
      <TargetField
        ariaLabel={`Target weight${name}: ${position}`}
        value={target.targetWeight}
        decimal
        onCommit={(targetWeight) => onCommit({ targetWeight })}
      />
    ),
    reps: fields.reps && (
      <TargetField ariaLabel={`Target reps${name}: ${position}`} value={target.targetReps} onCommit={(targetReps) => onCommit({ targetReps })} />
    ),
  });
  return (
    <>
      <RoundHeadings
        weight={fields.weight && weightLabel(loadTypeOf(exercise), unit)}
        reps={fields.reps && 'Reps'}
      />
      {each ? (
        each.map((target, i) => (
          <RoundLine
            key={i}
            label={`${noun === 'set' ? 'Set' : 'Round'} ${i + 1}`}
            {...boxes(target, `, ${noun} ${i + 1}`, (patch) => onRoundTarget(row.key, i, patch))}
          />
        ))
      ) : (
        <RoundLine label={all} {...boxes(row, '', (patch) => onTarget(row.key, patch))} />
      )}
    </>
  );
}

// Hoisted: useSensor memoizes on this object's identity, so a fresh literal every render rebuilds
// the sensor and reattaches dnd-kit's document listeners.
const POINTER_SENSOR_OPTIONS = { activationConstraint: { distance: 4 } };

// dnd-kit's default text describes its own keyboard sensor, which is deliberately not registered.
const dndAccessibility = {
  screenReaderInstructions: {
    draggable:
      'To reorder this exercise, press and drag its grip handle with a mouse or touch. Or, with the handle focused, press the up or down arrow key to move it one position at a time.',
  },
};

const mutedStyle = { color: 'var(--color-muted)', fontSize: 'var(--text-base)', marginTop: 'var(--space-5)' };
