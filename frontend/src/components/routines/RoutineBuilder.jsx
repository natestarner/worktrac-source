import { useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { DndContext, DragOverlay, PointerSensor, closestCenter, useSensor, useSensors } from '@dnd-kit/core';
import { SortableContext, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { useAppState } from '../../context/AppStateContext';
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
import { isBodyweightLoad, loadTypeOf } from '../../utils/exerciseLoad';
import {
  COUNTDOWN,
  STEP_NOTE_MAX,
  UNTIL_DONE,
  formatRoutineTotal,
  needsTime,
  restAfter,
  stepSummary,
  targetFieldsFor,
  withStepDefaults,
} from '../../utils/timedSteps';
import BackLink from '../shared/BackLink';
import Button from '../shared/Button';
import Card from '../shared/Card';
import ExerciseThumb from '../shared/ExerciseThumb';
import IconButton from '../shared/IconButton';
import Input from '../shared/Input';
import SectionLabel from '../shared/SectionLabel';
import SegmentedToggle from '../shared/SegmentedToggle';
import Skeleton from '../shared/Skeleton';
import DurationPickerSheet from '../shared/DurationPickerSheet';
import { IconChevronDown, IconClose, IconGripVertical, IconPlus } from '../shared/icons';
import { ExercisePreviewSheet } from '../exercise/ExercisePreview';
import RoutineExercisePicker from './RoutineExercisePicker';
import {
  appendExercises,
  draftFromRoutine,
  duplicateRow,
  isDraftDirty,
  isUsableDraft,
  moveRow,
  removeRow,
  routineRequest,
  setDraftFamily,
  setDraftName,
  setDraftTimed,
  setRowSettings,
  setRowTarget,
  showsTargets,
  targetsRequest,
} from './routineDraft';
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
  const { openConfirm, showToast } = useUI();
  const { routines, loading: routinesLoading, refetch: refetchRoutines } = useRoutines(activePersonId);
  const { exercises: catalog, loading: catalogLoading, unavailable: catalogUnavailable, refetch: refetchCatalog } = useExercises();
  const { exercises: personExercises, refetch: refetchPersonExercises } = usePersonExercises(activePersonId);
  const { run } = useGatedMutation();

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

  const [nameError, setNameError] = useState(false);
  const [exercisesError, setExercisesError] = useState(false);
  const nameInputRef = useRef(null);

  // Checked BEFORE the gated save, so a missing name or exercise shows its message without the
  // button flashing its saving state first (lower test pass, Dec 4).
  function handleSave() {
    if (!draft.editable) return saveTargets(targetsRequest(draft, account?.defaultUnit));
    const request = routineRequest(draft, account?.defaultUnit, exerciseOf);
    if (!request.name || request.exercises.length === 0) {
      setNameError(!request.name);
      setExercisesError(request.exercises.length === 0);
      if (!request.name) nameInputRef.current?.focus();
      return;
    }
    return save(request);
  }

  const save = run(
    async (request) => {
      if (draft.routineId == null) await createRoutine(activePersonId, request);
      else await updateRoutine(activePersonId, draft.routineId, request);
      leavingRef.current = true;
      clearRoutineDraft();
      refetchRoutines();
      showToast('Routine saved');
      if (onScreenRef.current) navigate(ROUTINES_PATH, { replace: true });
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
      if (onScreenRef.current) navigate(ROUTINES_PATH, { replace: true });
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

  // Ask before throwing changes away (Nate, Dec 3); with nothing changed, just go.
  function handleBack() {
    if (!isDraftDirty(draft)) {
      leave();
      return;
    }
    openConfirm('Your changes to this routine will be lost.', leave, {
      title: 'Discard changes?',
      confirmLabel: 'Discard',
    });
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

  function handleAdd(exerciseIds) {
    updateRoutineDraft((d) => appendExercises(d, exerciseIds, exerciseOf));
    setExercisesError(false);
    closeAddScreen();
  }

  if (!route) return null;

  // The catalog holds every exercise the person can see, WITH its muscles and picture; their own list
  // only fills in one created moments ago that the catalog's refetch hasn't brought back yet. The
  // catalog row wins: a person row (PersonExerciseDto) carries neither muscles nor `imageKey`, so
  // letting it win blanked both for every library exercise the person had favorited or logged.
  const exerciseById = new Map([...personExercises, ...catalog].map((e) => [e.id, e]));
  const exerciseOf = (id) => exerciseById.get(id);

  if (!draft) {
    // Editing a routine this device doesn't have (yet): still loading, or gone.
    if (routineId != null && !routinesLoading && !routine && !draftElsewhereDirty) {
      return (
        <section aria-label="Routine builder">
          <BackLink onClick={goBack}>&larr; Routines</BackLink>
          <p style={mutedStyle}>We couldn&rsquo;t find that routine. It may have been deleted.</p>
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
  // Everyone's own targets, on a timed routine only (routineDraft.js#showsTargets).
  const showTargets = showsTargets(draft);
  const activePerson = people?.find((p) => String(p.id) === String(activePersonId));
  const targetsLabel =
    selfPersonId == null || String(selfPersonId) === String(activePersonId) || !activePerson
      ? 'Your targets'
      : `${activePerson.name}'s targets`;
  const canShare = familyRoutines && (people?.length ?? 0) >= 2 && account?.membersSeeEveryone !== false;

  return (
    <BuilderPage
      draft={draft}
      showTargets={showTargets}
      targetsLabel={targetsLabel}
      // Already Family stays switchable off, wherever the household now stands.
      showFamilySwitch={draft.editable !== false && (canShare || !!draft.family)}
      // Already Timed stays switchable off, like Family.
      showTimedSwitch={draft.editable !== false && (timedRoutines || !!draft.timed)}
      vocab={accountVocab(account?.vocab)}
      defaultUnit={account?.defaultUnit ?? 'lb'}
      onFamily={(on) => updateRoutineDraft((d) => setDraftFamily(d, on))}
      onTimed={(on) => updateRoutineDraft((d) => setDraftTimed(d, on, exerciseOf))}
      onSettings={(key, patch) => updateRoutineDraft((d) => setRowSettings(d, key, patch))}
      onDuplicate={(key) => updateRoutineDraft((d) => duplicateRow(d, key))}
      onTarget={(key, patch) => updateRoutineDraft((d) => setRowTarget(d, key, patch, account?.defaultUnit))}
      exerciseById={exerciseById}
      nameInputRef={nameInputRef}
      nameError={nameError}
      exercisesError={exercisesError}
      onName={(name) => {
        updateRoutineDraft((d) => setDraftName(d, name));
        if (nameError) setNameError(false);
      }}
      onMove={(from, to) => updateRoutineDraft((d) => moveRow(d, from, to))}
      onRemove={(key) => updateRoutineDraft((d) => removeRow(d, key))}
      onAddExercises={openAddScreen}
      onBack={handleBack}
      onSave={handleSave}
    />
  );
}

function BuilderPage({
  draft,
  showTargets,
  targetsLabel,
  showFamilySwitch,
  showTimedSwitch,
  vocab,
  defaultUnit,
  onFamily,
  onTimed,
  onSettings,
  onDuplicate,
  onTarget,
  exerciseById,
  nameInputRef,
  nameError,
  exercisesError,
  onName,
  onMove,
  onRemove,
  onAddExercises,
  onBack,
  onSave,
}) {
  const isEditing = draft.routineId != null;
  const locked = draft.editable === false;
  const timed = !!draft.timed;
  // A timed routine's steps as they will run and be saved: one with no settings yet (added while Timed
  // was off, or by an older build) shows its defaults, which routineRequest also sends.
  const rows = timed ? draft.rows.map((r) => withStepDefaults(r, exerciseById.get(r.exerciseId))) : draft.rows;
  // The time sheet, open for one step's time or rest: { key, field }. Local: a reload closing it
  // loses nothing (the sheet's value is a draft until Done anyway).
  const [timeSheet, setTimeSheet] = useState(null);
  const sheetRow = timeSheet ? rows.find((r) => r.key === timeSheet.key) : null;
  // Which rows are open. Local: a reload closing them loses nothing.
  const [expanded, setExpanded] = useState(() => new Set());
  const [activeKey, setActiveKey] = useState(null);
  const [liveMessage, setLiveMessage] = useState('');
  const [preview, setPreview] = useState(null);
  const sensors = useSensors(useSensor(PointerSensor, POINTER_SENSOR_OPTIONS));
  const listRef = useRef(null);
  const addButtonRef = useRef(null);
  const focusAfterRemove = useRef(null);

  const nameOf = (row) => exerciseById.get(row.exerciseId)?.name ?? 'Exercise';
  const nameOfKey = (key) => {
    const row = rows.find((r) => r.key === key);
    return row ? nameOf(row) : 'Exercise';
  };
  // dnd-kit's own announcements name its ids ("Draggable item 4 was dropped over droppable area 4").
  // A drop is announced by announceMove below, in words, so the library says only the pick-up and a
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

  // After a remove, its button is gone and focus would fall to <body>: focus the row that took its
  // place (or the one before it), and "+ Add exercises" once the list is empty -- never a text field,
  // which would raise the phone keyboard.
  useEffect(() => {
    const pending = focusAfterRemove.current;
    if (pending == null) return;
    focusAfterRemove.current = null;
    const removes = listRef.current?.querySelectorAll('[data-row-remove]') ?? [];
    const next = removes[Math.min(pending, removes.length - 1)];
    (next ?? addButtonRef.current)?.focus({ preventScroll: true });
  }, [rows]);

  function announceMove(row, newIndex) {
    setLiveMessage(`${nameOf(row)} moved to step ${newIndex + 1} of ${rows.length}.`);
  }

  function moveByKey(index, dir) {
    const to = index + dir;
    if (to < 0 || to >= rows.length) return;
    announceMove(rows[index], to);
    onMove(index, to);
  }

  function handleDragEnd({ active, over }) {
    setActiveKey(null);
    if (!over || active.id === over.id) return;
    const from = rows.findIndex((r) => r.key === active.id);
    const to = rows.findIndex((r) => r.key === over.id);
    if (from === -1 || to === -1) return;
    announceMove(rows[from], to);
    onMove(from, to);
  }

  function remove(key) {
    focusAfterRemove.current = rows.findIndex((r) => r.key === key);
    onRemove(key);
  }

  function toggle(key) {
    setExpanded((open) => {
      const next = new Set(open);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }

  const activeRow = rows.find((r) => r.key === activeKey);

  return (
    <section aria-label="Routine builder" className="routine-builder">
      <BackLink onClick={onBack}>&larr; Routines</BackLink>
      <h2 className={timed ? 'routine-builder-title routine-builder-title--timed' : 'routine-builder-title'}>
        {locked ? draft.name : isEditing ? 'Edit routine' : 'New routine'}
      </h2>
      {/* A timed routine's length (the plan's "Total time in the header"). */}
      {timed && rows.length > 0 && <p className="routine-builder-total">{formatRoutineTotal(rows)}</p>}

      {/* The routine's own settings: the name and (phase 2a) the Family switch, and Phase 3's Timed
          switch beside it -- one card, so the page never gets rebuilt. Locked, the card says who
          manages the routine instead. */}
      {locked ? (
        <Card className="routine-builder-settings">
          <p className="routine-builder-managed">
            <span className="routine-family-mark">Family</span>{' '}
            {draft.managedByName ? `${draft.managedByName} manages this routine.` : 'Someone else manages this routine.'}
            {showTargets ? ` Open a step to set ${targetsLabel === 'Your targets' ? 'your' : targetsLabel.replace(/ targets$/, '')} targets.` : ''}
          </p>
        </Card>
      ) : (
        <Card className="routine-builder-settings">
          <label htmlFor="routine-name" className="routine-builder-label">
            Name
          </label>
          <Input
            id="routine-name"
            ref={nameInputRef}
            value={draft.name}
            onChange={(e) => onName(e.target.value)}
            placeholder="Routine name (e.g. Push Day)"
            maxLength={FIELD_LIMITS.routineName}
            error={nameError ? 'Give this routine a name.' : undefined}
            autoComplete="off"
          />
          {showFamilySwitch && (
            <label className="routine-builder-toggle">
              <input
                type="checkbox"
                checked={!!draft.family}
                onChange={(e) => onFamily(e.target.checked)}
                aria-label="Family"
                aria-describedby="routine-family-help"
              />
              <span>
                <strong>Family</strong>
                <br />
                <span id="routine-family-help">
                  Everyone in the {vocab.account} sees this routine and sets their own targets. Only you, the {vocab.owner}{' '}
                  and {vocab.manager}s change its steps.
                </span>
              </span>
            </label>
          )}
          {showTimedSwitch && (
            <label className="routine-builder-toggle">
              <input
                type="checkbox"
                checked={timed}
                onChange={(e) => onTimed(e.target.checked)}
                aria-label="Timed"
                aria-describedby="routine-timed-help"
              />
              <span>
                <strong>Timed</strong>
                <br />
                <span id="routine-timed-help">Countdowns, rest between steps, and everyone&rsquo;s own targets.</span>
              </span>
            </label>
          )}
        </Card>
      )}

      <SectionLabel className="routine-builder-section">Exercises</SectionLabel>

      {/* Zero-sized and always mounted: a screen reader only announces changes WITHIN an existing
          live region. */}
      <div aria-live="polite" className="sr-only">
        {liveMessage}
      </div>

      {rows.length === 0 ? (
        <p className={exercisesError ? 'field-error' : 'routine-builder-empty'}>
          {exercisesError ? 'Add at least one exercise.' : 'No exercises yet. Add some below.'}
        </p>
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
            <ol ref={listRef} className="routine-steps">
              {rows.map((row, idx) => (
                <StepRow
                  key={row.key}
                  row={row}
                  index={idx}
                  total={rows.length}
                  exercise={exerciseById.get(row.exerciseId)}
                  name={nameOf(row)}
                  open={expanded.has(row.key)}
                  locked={locked}
                  timed={timed}
                  restSeconds={timed ? restAfter(row, idx, rows.length) : 0}
                  isLast={idx === rows.length - 1}
                  onSettings={onSettings}
                  onDuplicate={onDuplicate}
                  onPickTime={(key, field) => setTimeSheet({ key, field })}
                  showTargets={showTargets}
                  targetsLabel={targetsLabel}
                  defaultUnit={defaultUnit}
                  onTarget={onTarget}
                  onToggle={toggle}
                  onRemove={remove}
                  onMoveByKey={moveByKey}
                  onPreview={setPreview}
                />
              ))}
            </ol>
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
        <Button ref={addButtonRef} variant="secondary" fullWidth onClick={onAddExercises} className="routine-builder-add">
          <IconPlus size={16} />
          Add exercises
        </Button>
      )}

      {/* Locked with no targets to set, there is nothing to save. */}
      {(!locked || showTargets) && (
        <Button variant="primary" fullWidth onClick={onSave} className="routine-builder-save">
          {isEditing ? 'Save' : 'Save routine'}
        </Button>
      )}

      {preview && <ExercisePreviewSheet exerciseId={preview.id} exerciseName={preview.name} onClose={() => setPreview(null)} />}

      {/* The Log screen's own min:sec sheet, for a step's time or its rest (0:00 is none). */}
      {sheetRow && (
        <DurationPickerSheet
          title={timeSheet.field === 'restAfterSeconds' ? 'Rest after' : 'Step time'}
          valueSeconds={sheetRow[timeSheet.field] ?? 0}
          onChange={(seconds) => onSettings(timeSheet.key, { [timeSheet.field]: seconds })}
          onClose={() => setTimeSheet(null)}
        />
      )}
    </section>
  );
}

// One step. The grip carries the drag (setActivatorNodeRef, never the row: this is a scrolling
// page, and a row-wide activator would fight every scroll) and the arrow keys. The chevron opens the
// step's details: its muscles and About, and on a timed routine its settings (phase 3).
//
// On a timed routine the row also says what the step does in one line under its name, and a step
// with rest after it is followed by its own "Rest 1:00" row inside the same list item, so the rest
// moves with its step when dragged. A tap on the name or that line opens the step too (the chevron is
// the keyboard's and the screen reader's way: one control with one name, so the row adds no second
// button for tests or assistive tech to tell apart).
function StepRow({
  row,
  index,
  total,
  exercise,
  name,
  open,
  locked,
  timed,
  restSeconds,
  isLast,
  onSettings,
  onDuplicate,
  onPickTime,
  showTargets,
  targetsLabel,
  defaultUnit,
  onTarget,
  onToggle,
  onRemove,
  onMoveByKey,
  onPreview,
}) {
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
  const detailsId = `routine-step-${row.key}`;
  const muscles = exerciseMuscles(exercise);
  const muscleLine = [...muscles.primary, ...muscles.secondary].map(muscleName).filter(Boolean).join(', ');
  const summary = timed ? stepSummary(row, exercise) : '';
  const setTime = timed && needsTime(row);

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
    <li ref={setNodeRef} style={style} className="routine-step">
      <div className={locked ? 'routine-step-row routine-step-row--locked' : 'routine-step-row'}>
        {!locked && (
          <IconButton
            {...attributes}
            {...listeners}
            ref={setActivatorNodeRef}
            onKeyDown={handleKeyDown}
            icon={IconGripVertical}
            label={`Reorder: ${position}`}
            style={{ cursor: isDragging ? 'grabbing' : 'grab', touchAction: 'none' }}
          />
        )}
        <ExerciseThumb exercise={exercise} />
        {timed ? (
          // eslint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-static-element-interactions -- the chevron is the keyboard's control
          <div className="routine-step-heading" onClick={() => onToggle(row.key)}>
            <span className="routine-step-name">{name}</span>
            {(summary || setTime) && (
              <span className="routine-step-summary">
                {setTime && <span className="routine-step-set-time">Set time</span>}
                {setTime && summary ? ' · ' : ''}
                {summary}
              </span>
            )}
          </div>
        ) : (
          <span className="routine-step-name">{name}</span>
        )}
        <IconButton
          icon={IconChevronDown}
          label={`Details: ${position}`}
          aria-expanded={open}
          aria-controls={detailsId}
          onClick={() => onToggle(row.key)}
          className={open ? 'routine-step-chevron routine-step-chevron--open' : 'routine-step-chevron'}
        />
        {!locked && (
          <IconButton icon={IconClose} label={`Remove: ${position}`} tone="danger" onClick={() => onRemove(row.key)} data-row-remove="" />
        )}
      </div>
      {open && (
        <div id={detailsId} className={timed ? 'routine-step-details routine-step-details--timed' : 'routine-step-details'}>
          {timed && (
            <StepSettings
              row={row}
              exercise={exercise}
              position={position}
              locked={locked}
              isLast={isLast}
              onSettings={onSettings}
              onPickTime={onPickTime}
            />
          )}
          {showTargets && (
            <StepTargets
              row={row}
              exercise={exercise}
              position={position}
              label={targetsLabel}
              defaultUnit={defaultUnit}
              onTarget={onTarget}
            />
          )}
          {timed && !locked && (
            <StepNote row={row} position={position} onSettings={onSettings} />
          )}
          <p className="routine-step-muscles">{muscleLine || 'No muscles listed for this exercise.'}</p>
          <div className="routine-step-actions">
            {exercise && (
              <Button variant="ghost" size="sm" className="routine-step-about" onClick={() => onPreview({ id: exercise.id, name: exercise.name })}>
                About this exercise
              </Button>
            )}
            {timed && !locked && (
              <Button variant="ghost" size="sm" onClick={() => onDuplicate(row.key)} aria-label={`Duplicate: ${position}`}>
                Duplicate
              </Button>
            )}
          </div>
        </div>
      )}
      {/* Rest is stored on the step and drawn as its own row (the plan: it reads like an interval app). */}
      {restSeconds > 0 &&
        (locked ? (
          <p className="routine-step-rest">Rest {formatRestTime(restSeconds)}</p>
        ) : (
          <button
            type="button"
            className="routine-step-rest pressable"
            aria-label={`Rest ${formatRestTime(restSeconds)} after ${position}`}
            onClick={() => onPickTime(row.key, 'restAfterSeconds')}
          >
            Rest {formatRestTime(restSeconds)}
          </button>
        ))}
    </li>
  );
}

// A timed step's shared settings: Countdown or Until done, its time and the rest after it. What
// everyone doing the step sees, so only whoever manages the routine changes them; locked, they read
// as text. The step note is StepNote, under the targets.
function StepSettings({ row, exercise, position, locked, isLast, onSettings, onPickTime }) {
  const countdown = row.stepMode === COUNTDOWN;
  const rest = row.restAfterSeconds > 0 ? formatRestTime(row.restAfterSeconds) : 'None';
  if (locked) {
    return (
      <div className="routine-step-settings">
        <p className="routine-step-setting-line">
          {countdown ? (row.durationSeconds > 0 ? `Countdown ${formatRestTime(row.durationSeconds)}` : 'Countdown, no time set') : 'Until done'}
          {!isLast && row.restAfterSeconds > 0 ? ` · rest ${rest}` : ''}
        </p>
        {row.note && <p className="routine-step-setting-line routine-step-setting-note">{row.note}</p>}
      </div>
    );
  }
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
        <SettingButton
          label="Time"
          ariaLabel={`Step time: ${position}`}
          value={row.durationSeconds > 0 ? formatRestTime(row.durationSeconds) : 'Set time'}
          warning={!(row.durationSeconds > 0)}
          onClick={() => onPickTime(row.key, 'durationSeconds')}
        />
      )}
      {!isLast && (
        <SettingButton
          label="Rest after"
          ariaLabel={`Rest after: ${position}`}
          value={rest}
          onClick={() => onPickTime(row.key, 'restAfterSeconds')}
        />
      )}
    </div>
  );
}

// A setting whose value is picked on the time sheet: the label on the left, the value on the right.
function SettingButton({ label, ariaLabel, value, warning = false, onClick }) {
  return (
    <button type="button" className="routine-step-setting pressable" aria-label={`${ariaLabel} ${value}`} onClick={onClick}>
      <span>{label}</span>
      <span className={warning ? 'routine-step-setting-value routine-step-set-time' : 'routine-step-setting-value'}>{value}</span>
    </button>
  );
}

// The step note (V143): one line everyone doing the step sees ("Easy pace", "Incline 6"). Not the
// exercise note or a session note, so it is never called just "Note" (coaching.md's note table).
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
    </label>
  );
}

// One person's own targets for one step ("Your targets", phase 2a; shown on a timed routine). The
// draft holds numbers; each field keeps its own text so "12." can be typed on the way to "12.5".
// Nothing half-typed is ever saved: a value that isn't a number yet leaves the draft as it was.
function StepTargets({ row, exercise, position, label, defaultUnit, onTarget }) {
  const unit = row.targetUnit ?? defaultUnit;
  // Which fields this exercise asks for (utils/timedSteps.js#targetFieldsFor): a rep exercise both,
  // a weighted Time exercise (a carry) the weight, any other Time exercise neither. Unknown (a
  // catalog still loading) asks both, as before.
  const fields = exercise ? targetFieldsFor(exercise) : { weight: true, reps: true };
  const inherited = fields.reps && row.targetReps == null && row.inheritedReps != null;
  if (!fields.weight && !fields.reps) return null;
  return (
    <div className="routine-step-targets" role="group" aria-label={`${label}: ${position}`}>
      <span className="routine-builder-label">{label}</span>
      <div className="routine-step-target-fields">
        {fields.weight && (
          <TargetField
            label={isBodyweightLoad(loadTypeOf(exercise)) ? `Added (${unit})` : `Weight (${unit})`}
            ariaLabel={`Target weight: ${position}`}
            value={row.targetWeight}
            decimal
            onCommit={(targetWeight) => onTarget(row.key, { targetWeight })}
          />
        )}
        {fields.reps && (
          <TargetField
            label="Reps"
            ariaLabel={`Target reps: ${position}`}
            value={row.targetReps}
            placeholder={inherited ? String(row.inheritedReps) : undefined}
            onCommit={(targetReps) => onTarget(row.key, { targetReps })}
          />
        )}
      </div>
      {inherited && <p className="routine-step-hint">Until you set your own, the routine&rsquo;s {row.inheritedReps} reps show.</p>}
    </div>
  );
}

function parseTarget(text, decimal) {
  const trimmed = text.trim();
  if (trimmed === '') return null;
  if (decimal ? !/^\d+(\.\d*)?$/.test(trimmed) : !/^\d+$/.test(trimmed)) return undefined;
  const value = Number(trimmed);
  if (!decimal && value < 1) return undefined;
  return value;
}

function TargetField({ label, ariaLabel, value, decimal = false, placeholder, onCommit }) {
  const [text, setText] = useState(value == null ? '' : String(value));
  // Follow the draft when it changes from elsewhere (a discard, a reload of the routine), adjusted
  // during render rather than in an effect (React's "storing information from previous renders").
  const [seen, setSeen] = useState(value);
  if (seen !== value) {
    setSeen(value);
    if (parseTarget(text, decimal) !== (value ?? null)) setText(value == null ? '' : String(value));
  }
  return (
    <label className="routine-step-target">
      <span>{label}</span>
      <Input
        value={text}
        inputMode={decimal ? 'decimal' : 'numeric'}
        aria-label={ariaLabel}
        placeholder={placeholder}
        maxLength={decimal ? 7 : 3}
        autoComplete="off"
        onChange={(e) => {
          setText(e.target.value);
          const parsed = parseTarget(e.target.value, decimal);
          if (parsed !== undefined && parsed !== (value ?? null)) onCommit(parsed);
        }}
      />
    </label>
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
