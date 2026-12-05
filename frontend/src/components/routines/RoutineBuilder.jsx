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
import { createRoutine, updateRoutine } from '../../api/routines';
import { FIELD_LIMITS } from '../../utils/fieldLimits';
import { exerciseMuscles, muscleName } from '../../utils/muscles';
import BackLink from '../shared/BackLink';
import Button from '../shared/Button';
import Card from '../shared/Card';
import ExerciseThumb from '../shared/ExerciseThumb';
import IconButton from '../shared/IconButton';
import Input from '../shared/Input';
import SectionLabel from '../shared/SectionLabel';
import Skeleton from '../shared/Skeleton';
import { IconChevronDown, IconClose, IconGripVertical, IconPlus } from '../shared/icons';
import { ExercisePreviewSheet } from '../exercise/ExercisePreview';
import RoutineExercisePicker from './RoutineExercisePicker';
import {
  appendExercises,
  draftFromRoutine,
  isDraftDirty,
  isUsableDraft,
  moveRow,
  removeRow,
  routineRequest,
  setDraftName,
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
// that step's settings. Today the card holds the name and the expanded row the exercise's muscles.
//
// Saving is Tier-3 (createRoutine/updateRoutine are not idempotent, so never queued), through
// useGatedMutation. A refused or failed save keeps the page and the draft exactly as they were.
export default function RoutineBuilder() {
  const location = useLocation();
  const navigate = useNavigate();
  const goBack = useGoBack(ROUTINES_PATH);
  const route = builderRouteFromPath(location.pathname);
  const { activePersonId, routineDraft, setRoutineDraft, updateRoutineDraft, clearRoutineDraft } = useAppState();
  const { account } = useAuth();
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
    const request = routineRequest(draft, account?.defaultUnit);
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
    updateRoutineDraft((d) => appendExercises(d, exerciseIds));
    setExercisesError(false);
    closeAddScreen();
  }

  if (!route) return null;

  // The catalog holds every exercise the person can see, WITH its muscles and picture; their own list
  // only fills in one created moments ago that the catalog's refetch hasn't brought back yet. The
  // catalog row wins: a person row (PersonExerciseDto) carries neither muscles nor `imageKey`, so
  // letting it win blanked both for every library exercise the person had favorited or logged.
  const exerciseById = new Map([...personExercises, ...catalog].map((e) => [e.id, e]));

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

  return (
    <BuilderPage
      draft={draft}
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

function BuilderPage({ draft, exerciseById, nameInputRef, nameError, exercisesError, onName, onMove, onRemove, onAddExercises, onBack, onSave }) {
  const isEditing = draft.routineId != null;
  const rows = draft.rows;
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
      <h2 className="routine-builder-title">{isEditing ? 'Edit routine' : 'New routine'}</h2>

      {/* The routine's own settings. Phase 2 adds the Family switch and Your targets here, Phase 3
          the Timed switch: one card, so the page never gets rebuilt. */}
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
      </Card>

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

      <Button ref={addButtonRef} variant="secondary" fullWidth onClick={onAddExercises} className="routine-builder-add">
        <IconPlus size={16} />
        Add exercises
      </Button>

      <Button variant="primary" fullWidth onClick={onSave} className="routine-builder-save">
        {isEditing ? 'Save' : 'Save routine'}
      </Button>

      {preview && <ExercisePreviewSheet exerciseId={preview.id} exerciseName={preview.name} onClose={() => setPreview(null)} />}
    </section>
  );
}

// One step. The grip carries the drag (setActivatorNodeRef, never the row: this is a scrolling
// page, and a row-wide activator would fight every scroll) and the arrow keys. The chevron opens the
// step's details, where Phase 3's step settings will go.
function StepRow({ row, index, total, exercise, name, open, onToggle, onRemove, onMoveByKey, onPreview }) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({ id: row.key });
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
      <div className="routine-step-row">
        <IconButton
          {...attributes}
          {...listeners}
          ref={setActivatorNodeRef}
          onKeyDown={handleKeyDown}
          icon={IconGripVertical}
          label={`Reorder: ${position}`}
          style={{ cursor: isDragging ? 'grabbing' : 'grab', touchAction: 'none' }}
        />
        <ExerciseThumb exercise={exercise} />
        <span className="routine-step-name">{name}</span>
        <IconButton
          icon={IconChevronDown}
          label={`Details: ${position}`}
          aria-expanded={open}
          aria-controls={detailsId}
          onClick={() => onToggle(row.key)}
          className={open ? 'routine-step-chevron routine-step-chevron--open' : 'routine-step-chevron'}
        />
        <IconButton icon={IconClose} label={`Remove: ${position}`} tone="danger" onClick={() => onRemove(row.key)} data-row-remove="" />
      </div>
      {open && (
        <div id={detailsId} className="routine-step-details">
          <p className="routine-step-muscles">{muscleLine || 'No muscles listed for this exercise.'}</p>
          {exercise && (
            <Button variant="ghost" size="sm" className="routine-step-about" onClick={() => onPreview({ id: exercise.id, name: exercise.name })}>
              About this exercise
            </Button>
          )}
        </div>
      )}
    </li>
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
