import { useEffect, useRef, useState } from 'react';
import SectionLabel from '../shared/SectionLabel';
import { DndContext, DragOverlay, PointerSensor, closestCenter, useSensor, useSensors } from '@dnd-kit/core';
import { SortableContext, arrayMove, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { createRoutine, updateRoutine } from '../../api/routines';
import { useGatedMutation } from '../../hooks/useGatedMutation';
import AddEditExerciseModal from '../settings/AddEditExerciseModal';
import Modal from '../shared/Modal';
import { cancelButtonStyle } from '../shared/ConfirmDialog';
import Button from '../shared/Button';
import IconButton from '../shared/IconButton';
import { IconClose, IconGripVertical } from '../shared/icons';
import ExerciseSearchResults from '../shared/ExerciseSearchResults';
import { searchExercises } from '../../utils/exerciseSearch';
import { FIELD_LIMITS } from '../../utils/fieldLimits';
import BackLink from '../shared/BackLink';
import { ExercisePreviewContent } from '../exercise/ExercisePreview';
import { savedRoutineType, stepSettingsOf } from '../../utils/timedRoutine';

// Same favorites/logged-first-then-search model as the Log picker: the "Add exercise to
// routine" pool defaults to the person's own list (personExercises); typing a search reveals
// the whole catalog. Adding to a routine auto-favorites on the backend, so it also shows in
// the picker.
//
// The same exercise may appear in a routine more than once -- a routine is meant to walk you
// through a whole workout, and plenty of workouts cycle back (bench, row, bench). That is why
// the routine's contents are a list of OCCURRENCES ({ key, exerciseId }) rather than a set of
// exercise ids: every operation below (remove, reorder, React keys) has to address one
// position, not "every row for this exercise". Nothing on the backend ever restricted this --
// routine_exercises has no unique index on (routine_id, exercise_id) and sort_order is assigned
// by list position -- the whole restriction was the picker filter this used to apply.
//
// Reordering has two independent input paths that both funnel into the same setRows: dragging a
// row's grip handle (mouse, touch or pen, via dnd-kit's PointerSensor) and pressing an arrow key
// while a handle is focused (hand-rolled, NOT dnd-kit's own KeyboardSensor -- that sensor derives
// the "next" slot from measured DOM rects, which jsdom never lays out, so a keyboard reorder
// driven by it would be unwritable as a unit test; calling the same moveExercise the old up/down
// buttons used keeps this path both real and testable). Only ONE sensor (Pointer) is registered
// on DndContext, so dnd-kit's own listeners never attach a keydown handler to the handle and
// there is nothing for our onKeyDown to collide with.
//
// `showTargetInputs` is OFF by default: the per-row weight/reps target fields are hidden until the
// feature is finished, and no caller turns them on yet. Hiding them hides the INPUTS only -- a
// target already on a routine (written before they were hidden, or through the API) still rides
// along on its row and goes back unchanged on save, so editing a routine can't wipe one.
export default function RoutineFormModal({ personId, routine, personExercises, catalog, defaultUnit, showTargetInputs = false, onClose, onSaved, onExerciseCreated }) {
  const isEditing = !!routine;
  const [name, setName] = useState(routine?.name || '');
  // Always mounted (unlike either error message, which renders only once its own error state is
  // true), so it's a safe scroll target the instant validation fails -- targeting an error
  // message's own ref would still be null on the render that first sets it. It sits directly
  // above both error messages, so scrolling it into view surfaces whichever fired.
  const nameInputRef = useRef(null);
  // Monotonic, modal-local, and never reused: a row's key has to survive reordering and stay
  // distinct from the other copies of the same exercise, so it can't be derived from the
  // exercise id or the index. It also doubles as the dnd-kit sortable id.
  // The unit a target is ENTERED in, stamped onto the row so it travels with the number -- the same
  // contract workout_sets and routine_exercises have. Changing the account default later must never
  // reinterpret a target that was already written.
  //
  // A PROP rather than useAuth(): this component is rendered bare by its own test, and a new
  // context dependency would make every one of those tests need a provider to exercise reordering.
  const targetUnit = defaultUnit || 'lb';
  const nextRowKey = useRef(0);
  // After a row is removed, its Remove button is gone and the focus would fall to <body> (1.5 test
  // pass). The list convention: focus the row that took its place (or the one before, if it was the
  // last), and the dialog itself once the list is empty -- never a text field, which would raise the
  // phone keyboard.
  const listRef = useRef(null);
  const focusAfterRemove = useRef(null);
  const [rows, setRows] = useState(() =>
    // ⚠️ The prescribed target rides along on the row, unread by this modal and sent straight back
    // on save. The routine request is the WHOLE truth about the routine, so a builder that dropped
    // these would silently wipe a trainer's prescribed numbers every time somebody renamed the
    // routine or dragged one exercise -- see api/routines.js.
    routine
      ? routine.exercises.map((e) => ({
          key: (nextRowKey.current += 1),
          exerciseId: e.exerciseId,
          targetWeight: e.targetWeight ?? null,
          targetReps: e.targetReps ?? null,
          targetUnit: e.targetUnit ?? null,
          // The timed step settings (V128) ride along the same way. See stepSettingsOf.
          ...stepSettingsOf(e),
        }))
      : [],
  );
  const [exerciseFilter, setExerciseFilter] = useState('');
  const [addingExercise, setAddingExercise] = useState(false);
  const [locallyCreated, setLocallyCreated] = useState([]);
  const [nameError, setNameError] = useState(false);
  const [exercisesError, setExercisesError] = useState(false);
  // dnd-kit's own DragOverlay content, and nothing else -- which row (if any) is mid-drag.
  const [activeId, setActiveId] = useState(null);
  // A single sr-only live region, updated by BOTH reorder paths below, so a screen-reader user
  // hears the same wording regardless of whether the move came from a drag or an arrow key.
  const [liveMessage, setLiveMessage] = useState('');
  // The search result whose muscles and video are showing, in place of the form (see below).
  const [preview, setPreview] = useState(null);
  const { run } = useGatedMutation();

  /**
   * Sets one half of one row's target.
   *
   * ⚠️ An empty field is NULL, not zero. "No target" and "a target of zero" are different
   * prescriptions -- zero weight is a legitimate bodyweight target -- and reading a cleared field as
   * 0 would silently prescribe one.
   *
   * Keyed by row key rather than by exercise id: the same exercise can appear twice in a routine at
   * different numbers, and keying by id would move both.
   */
  function setRowTarget(rowKey, field, rawValue) {
    const value = rawValue === '' ? null : Number(rawValue);
    setRows((current) => current.map((row) => (
      row.key === rowKey ? { ...row, [field]: Number.isNaN(value) ? null : value } : row
    )));
  }

  // A small activation distance -- not zero -- so a tap that lands on the handle but isn't
  // really a drag (a fat-fingered touch that moves a pixel or two) doesn't register as one.
  // The options object is hoisted (POINTER_SENSOR_OPTIONS below) rather than a literal here --
  // useSensor keys its memoization off THIS object's identity, so a fresh literal on every
  // render of a modal that re-renders on every keystroke made it rebuild the sensor, and with it
  // tear down and reattach dnd-kit's document-level pointer listeners, on every render.
  const sensors = useSensors(useSensor(PointerSensor, POINTER_SENSOR_OPTIONS));

  // Names resolve against the full catalog (plus anything just created in this modal) so a
  // selected exercise always renders, whatever list it came from.
  const exerciseById = new Map([...catalog, ...locallyCreated].map((e) => [e.id, e]));
  const term = exerciseFilter.trim().toLowerCase();
  const searching = term.length > 0;

  // Mirrors the Log picker: default view is the person's list split into "Favorites" and
  // "Previously Logged"; typing a search reveals the whole catalog, ranked. Already-added
  // exercises deliberately STAY in these lists -- tapping one again adds a second occurrence.
  const searchResults = searching ? searchExercises(catalog, exerciseFilter) : [];
  const favorites = personExercises.filter((e) => e.isFavorite);
  const otherLogged = personExercises.filter((e) => !e.isFavorite);
  const groups = [];
  if (favorites.length > 0) groups.push({ id: 'favorites', name: 'Favorites', items: favorites });
  if (otherLogged.length > 0) groups.push({ id: 'other', name: 'Previously Logged', items: otherLogged });

  function addExercise(id) {
    setRows((list) => [...list, { key: (nextRowKey.current += 1), exerciseId: id }]);
    setExercisesError(false);
    setExerciseFilter('');
  }
  // By row key, not exercise id -- filtering on the id would drop every copy at once.
  function removeExercise(key) {
    focusAfterRemove.current = {
      index: rows.findIndex((row) => row.key === key),
      dialog: document.activeElement?.closest('[role="dialog"]') ?? null,
    };
    setRows((list) => list.filter((row) => row.key !== key));
  }
  useEffect(() => {
    const pending = focusAfterRemove.current;
    if (!pending) return;
    focusAfterRemove.current = null;
    const removes = listRef.current?.querySelectorAll('[data-row-remove]') ?? [];
    const next = removes[Math.min(pending.index, removes.length - 1)];
    (next ?? pending.dialog)?.focus({ preventScroll: true });
  }, [rows]);
  // The keyboard path: one step at a time, same semantics as the old dedicated up/down buttons.
  function moveExercise(index, dir) {
    setRows((list) => {
      const j = index + dir;
      if (j < 0 || j >= list.length) return list;
      const arr = [...list];
      [arr[index], arr[j]] = [arr[j], arr[index]];
      announceMove(arr[j].exerciseId, j, arr.length);
      return arr;
    });
  }
  function announceMove(exerciseId, newIndex, total) {
    const exerciseName = exerciseById.get(exerciseId)?.name;
    setLiveMessage(`${exerciseName} moved to position ${newIndex + 1} of ${total}.`);
  }

  // The pointer/touch path: dnd-kit reports the row dropped ON (`over`), which can be more than
  // one position away from where the drag started.
  function handleDragEnd(event) {
    const { active, over } = event;
    setActiveId(null);
    if (!over || active.id === over.id) return;
    setRows((list) => {
      const oldIndex = list.findIndex((row) => row.key === active.id);
      const newIndex = list.findIndex((row) => row.key === over.id);
      if (oldIndex === -1 || newIndex === -1) return list;
      const next = arrayMove(list, oldIndex, newIndex);
      announceMove(list[oldIndex].exerciseId, newIndex, next.length);
      return next;
    });
  }

  async function handleExerciseCreated(created) {
    setLocallyCreated((list) => [...list, created]);
    addExercise(created.id);
    setAddingExercise(false);
    if (onExerciseCreated) await onExerciseCreated();
  }

  // Routine CRUD is Tier-3 (online-gated): createRoutine/updateRoutine are not idempotent, so they
  // must never be queued for replay. Previously this had no error path at all -- Button swallows a
  // rejected onClick by design, so a failed save just stopped with the modal open and no message.
  const handleSave = run(
    async () => {
      const trimmed = name.trim();
      const hasExercises = rows.length > 0;
      if (!trimmed || !hasExercises) {
        setNameError(!trimmed);
        setExercisesError(!hasExercises);
        // The panel scrolls independently (Modal's maxHeight), and browsing the exercise
        // list can scroll the name field -- and with it whichever error just appeared -- off the
        // top, which otherwise reads as the save silently doing nothing.
        nameInputRef.current?.scrollIntoView?.({ behavior: 'smooth', block: 'center' });
        if (!trimmed) nameInputRef.current?.focus({ preventScroll: true });
        return;
      }
      // Duplicates are preserved in order -- the backend stores one routine_exercises row per
      // position, numbered by sort_order, and matches targets by position for the same reason.
      const exercises = rows.map((row) => ({
        exerciseId: row.exerciseId,
        targetWeight: row.targetWeight ?? null,
        targetReps: row.targetReps ?? null,
        // ⚠️ A weight with no unit is uninterpretable, and the database refuses the pairing
        // outright (CK_routine_exercises_target_unit). A row loaded from the server keeps the unit
        // it was WRITTEN in; a newly typed one takes the account's current default. Never
        // recomputed, so changing the account default does not reinterpret an existing target.
        targetUnit: row.targetWeight == null ? null : (row.targetUnit ?? targetUnit),
        ...stepSettingsOf(row),
      }));
      // ⚠️ routineType is what tells the server this save is the whole truth about the step
      // settings. A routine read from a list cached before the field existed has no type, and then
      // NOTHING is sent: the server keeps the routine's type and every step's settings rather than
      // flattening a timed routine because this device's copy of it was old (savedRoutineType).
      const routineType = savedRoutineType(routine);
      if (isEditing) {
        await updateRoutine(personId, routine.id, { name: trimmed, exercises, routineType });
      } else {
        await createRoutine(personId, { name: trimmed, exercises, routineType });
      }
      onSaved();
    },
    {
      offlineMessage: 'Saving a routine needs a connection.',
      errorMessage: "Couldn't save that routine.",
    },
  );

  const activeRow = rows.find((row) => row.key === activeId);

  // "Preview exercise" on a search result shows that exercise's muscles and video IN this dialog,
  // in place of the form, rather than as a sheet over it: a sheet over a dialog is two scrims and
  // two focus traps (the reason EditSetModal draws its duration wheel inline). Everything the form
  // holds is this component's state, so it is all still there on the way back. Not a route, so the
  // back link closes the preview rather than going back in history (useGoBack).
  //
  // ⚠️ The header's X and Escape close the PREVIEW, not the routine. The preview has its own title,
  // so it reads as its own sheet, and the X is what people reach for to leave it; wired to the
  // routine's onClose it threw the half-built routine away. Every other preview (Log search,
  // History, PRs) is a sheet whose X returns to where it was opened, and this matches them.
  if (preview) {
    return (
      <Modal width={420} onClose={() => setPreview(null)} title={preview.name}>
        <BackLink onClick={() => setPreview(null)}>&larr; Back to the routine</BackLink>
        <ExercisePreviewContent exerciseId={preview.id} exerciseName={preview.name} />
      </Modal>
    );
  }

  return (
    <Modal width={420} onClose={onClose} title={isEditing ? 'Edit routine' : 'New routine'}>
      <input
        ref={nameInputRef}
        value={name}
        onChange={(e) => {
          setName(e.target.value);
          if (nameError) setNameError(false);
        }}
        placeholder="Routine name (e.g. Push Day)"
        maxLength={FIELD_LIMITS.routineName}
        style={{
          width: '100%',
          boxSizing: 'border-box',
          padding: 14,
          border: `1px solid ${nameError ? 'var(--color-danger)' : 'var(--color-border)'}`,
          borderRadius: 'var(--radius-md)',
          fontSize: 16,
          marginBottom: nameError ? 6 : 16,
        }}
      />
      {nameError && <div style={errorTextStyle}>Give this routine a name.</div>}

      {rows.length === 0 && exercisesError && <div style={{ ...errorTextStyle, marginBottom: 18 }}>Add at least one exercise.</div>}

      {/* Zero-sized and always mounted, per RefreshIndicator's pattern -- a screen reader only
          announces changes WITHIN an existing live region, so this can't be mounted on demand. */}
      <div aria-live="polite" className="sr-only">
        {liveMessage}
      </div>

      {rows.length > 0 && (
        <>
          <SectionLabel>In this routine</SectionLabel>
          <DndContext
            sensors={sensors}
            collisionDetection={closestCenter}
            accessibility={dndAccessibility}
            onDragStart={(event) => setActiveId(event.active.id)}
            onDragEnd={handleDragEnd}
            onDragCancel={() => setActiveId(null)}
          >
            <SortableContext items={rows.map((row) => row.key)} strategy={verticalListSortingStrategy}>
              <div ref={listRef} style={{ display: 'flex', flexDirection: 'column', gap: 8, marginBottom: 18 }}>
                {rows.map((row, idx) => (
                  <SortableRoutineRow
                    key={row.key}
                    row={row}
                    index={idx}
                    total={rows.length}
                    exerciseName={exerciseById.get(row.exerciseId)?.name}
                    targetUnit={targetUnit}
                    showTargetInputs={showTargetInputs}
                    onTargetChange={setRowTarget}
                    onRemove={removeExercise}
                    onMoveByKey={moveExercise}
                  />
                ))}
              </div>
            </SortableContext>
            {/* Rendered through dnd-kit's own portal, above everything -- including the modal's
                sticky header -- so a row dragged near either edge of the panel's own scroll area
                is never clipped by it. */}
            <DragOverlay>
              {activeRow ? (
                <div style={{ ...rowStyle, boxShadow: 'var(--shadow-4), var(--elevation-hairline)', cursor: 'grabbing' }}>
                  <span style={gripIconWrapperStyle} aria-hidden="true">
                    <IconGripVertical />
                  </span>
                  <span style={{ fontSize: 14, fontWeight: 600, flex: 1, minWidth: 0 }}>{exerciseById.get(activeRow.exerciseId)?.name}</span>
                </div>
              ) : null}
            </DragOverlay>
          </DndContext>
        </>
      )}

      <SectionLabel>Add exercise to routine</SectionLabel>
      {/* fontSize must stay >=16px -- below that, iOS Safari auto-zooms on focus and doesn't
          reliably zoom back out (see ExercisePicker.jsx's search input for the full story). */}
      <input
        value={exerciseFilter}
        onChange={(e) => setExerciseFilter(e.target.value)}
        placeholder="Search all exercises"
        style={{ width: '100%', boxSizing: 'border-box', padding: 12, border: '1px solid var(--color-border)', borderRadius: 'var(--radius-md)', fontSize: 16, marginBottom: 14 }}
      />

      {searching ? (
        <ExerciseSearchResults
          results={searchResults}
          term={exerciseFilter}
          onSelect={addExercise}
          onPreview={(ex) => setPreview({ id: ex.id, name: ex.name })}
          emptyMessage={`No exercises match "${exerciseFilter}".`}
        />
      ) : groups.length === 0 ? (
        <div style={hintStyle}>Your favorited and logged exercises appear here. Search above to add any other exercise.</div>
      ) : (
        groups.map((group) => (
          <div key={group.id} style={{ marginBottom: 14 }}>
            <SectionLabel style={{ marginBottom: 'var(--space-2)' }}>{group.name}</SectionLabel>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
              {group.items.map((ex) => (
                <button key={ex.id} onClick={() => addExercise(ex.id)} style={addChipStyle}>
                  + {ex.name}
                </button>
              ))}
            </div>
          </div>
        ))
      )}

      <button onClick={() => setAddingExercise(true)} style={addOwnButtonStyle}>
        + Add your own exercise
      </button>

      <div style={{ display: 'flex', gap: 10, marginTop: 18 }}>
        <button onClick={onClose} style={cancelButtonStyle}>
          Cancel
        </button>
        <Button
          onClick={handleSave}
          style={{ flex: 1, padding: 14, background: 'var(--color-accent)', color: '#fff', border: 'none', borderRadius: 'var(--radius-md)', fontSize: 15, fontWeight: 700, cursor: 'pointer' }}
        >
          {isEditing ? 'Save' : 'Save routine'}
        </Button>
      </div>

      {addingExercise && (
        <AddEditExerciseModal
          exercise={null}
          personId={personId}
          initialName={exerciseFilter.trim()}
          requireSyncedExercise
          onClose={() => setAddingExercise(false)}
          onSaved={handleExerciseCreated}
        />
      )}
    </Modal>
  );
}

const POINTER_SENSOR_OPTIONS = { activationConstraint: { distance: 4 } };

// dnd-kit's default instructions describe ITS OWN keyboard sensor's pick-up/move/drop model.
// This modal deliberately doesn't register that sensor (see the file header comment), so the
// default text would describe a space-bar interaction that doesn't exist here -- override it
// with what a handle actually does.
const screenReaderInstructions = {
  draggable:
    "To reorder this exercise, press and drag its grip handle with a mouse or touch. Or, with the handle focused, press the up or down arrow key to move it one position at a time.",
};
// Passed to DndContext's `accessibility` prop. Hoisted so its identity is stable across
// RoutineFormModal's re-renders (every keystroke, every reorder) rather than a fresh object
// each time.
const dndAccessibility = { screenReaderInstructions };

// One row in the "In this routine" list. `setNodeRef`/`transform`/`transition` position the
// whole row as dnd-kit reorders the list; `attributes`/`listeners` (the drag activators) go on
// the handle ALONE, not the row -- otherwise the exercise name and the remove button would start
// a drag too, instead of just being read or tapped.
function SortableRoutineRow({ row, index, total, exerciseName, targetUnit, showTargetInputs, onTargetChange, onRemove, onMoveByKey }) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({ id: row.key });
  // The x component is dropped -- this list only ever reorders vertically, and a slightly
  // diagonal drag shouldn't nudge the row sideways too.
  const style = {
    ...rowStyle,
    transform: CSS.Transform.toString(transform ? { ...transform, x: 0 } : transform),
    transition,
    // The dragged row's own place in the list becomes a faint placeholder -- the "real" copy is
    // the one following the pointer in the DragOverlay above.
    opacity: isDragging ? 0.4 : 1,
  };
  // Two rows for the same exercise are otherwise indistinguishable to a screen reader -- the
  // position is the only thing that separates them.
  const position = `${exerciseName} (${index + 1} of ${total})`;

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
    <div ref={setNodeRef} style={style}>
      <IconButton
        {...attributes}
        {...listeners}
        ref={setActivatorNodeRef}
        onKeyDown={handleKeyDown}
        icon={IconGripVertical}
        label={`Reorder: ${position}`}
        style={{ cursor: isDragging ? 'grabbing' : 'grab', touchAction: 'none' }}
      />
      {/* Only the name and the targets wrap, inside this body -- the grip and the remove button sit
          outside it, so they hold the row's two ends at any width. When the whole row wrapped, a
          390px phone dropped the X alone onto a line of its own. */}
      <div style={rowBodyStyle}>
        {/* With the target fields hidden the name owns the whole body, out to the remove button, and
            wraps inside it -- minWidth 0 plus overflowWrap so even one long unbroken word wraps
            rather than pushing the X off the row. The 110px floor only exists to force the targets
            onto their own line before they squeeze the name to nothing. */}
        <span style={{ fontSize: 14, fontWeight: 600, flex: 1, minWidth: showTargetInputs ? 110 : 0, overflowWrap: 'anywhere' }}>{exerciseName}</span>
        {/* Optional, and blank by default: most routines prescribe nothing, and a routine somebody
            builds for themselves usually never will. Both fields are independent -- "135 lb, as many
            as you get" and "5 reps at whatever you can manage" are real prescriptions, which is why
            formatTarget renders each half on its own.

            ⚠️ NOT gated on Pro. A target is useful to anyone who writes a routine, and gating it
            would mean a family member's own plan could not carry the numbers they meant to hit. What
            Pro sells is ASSIGNING a routine to somebody else, not the existence of a number.

            Grouped so the pair wraps together: weight and reps are one prescription, and splitting
            them across two lines reads as two unrelated fields. */}
        {showTargetInputs && (
          <div style={{ display: 'flex', gap: 4 }}>
            <input
              type="number"
              inputMode="decimal"
              value={row.targetWeight ?? ''}
              onChange={(event) => onTargetChange(row.key, 'targetWeight', event.target.value)}
              placeholder={targetUnit}
              aria-label={`Target weight: ${position}`}
              style={targetInputStyle}
            />
            <input
              type="number"
              inputMode="numeric"
              value={row.targetReps ?? ''}
              onChange={(event) => onTargetChange(row.key, 'targetReps', event.target.value)}
              placeholder="reps"
              aria-label={`Target reps: ${position}`}
              style={targetInputStyle}
            />
          </div>
        )}
      </div>
      <IconButton icon={IconClose} label={`Remove: ${position}`} tone="danger" onClick={() => onRemove(row.key)} data-row-remove="" />
    </div>
  );
}

// Never wraps: the grip and the remove button are the row's fixed ends. The wrapping happens one
// level in, in rowBodyStyle.
const rowStyle = {
  display: 'flex',
  alignItems: 'center',
  gap: 4,
  padding: '6px 6px 6px 10px',
  borderRadius: 'var(--radius-md)',
  border: '1px solid var(--color-border)',
  background: 'var(--color-highlight-bg)',
};

// Wraps so the target pair drops under the exercise name at phone width rather than squeezing it
// to nothing -- this modal is used on a 390px screen. minWidth 0 lets it shrink below its content,
// which is what makes the wrap happen instead of pushing the remove button off the row.
const rowBodyStyle = {
  display: 'flex',
  alignItems: 'center',
  flexWrap: 'wrap',
  gap: 4,
  flex: 1,
  minWidth: 0,
};

// 16px font, or iOS Safari zooms the viewport on focus -- the rule every input in this app follows
// (frontend-core.md). Narrow enough that the pair fits beside a short name on a tablet; on a phone
// it wraps under the name instead (rowBodyStyle).
const targetInputStyle = {
  width: 62,
  minHeight: 40,
  padding: '0 6px',
  textAlign: 'center',
  fontSize: 'var(--text-md)',
  color: 'var(--color-text)',
  background: 'var(--color-surface)',
  border: '1px solid var(--color-border)',
  borderRadius: 'var(--radius-sm)',
};

// Matches the 40x40 footprint of the IconButton the DragOverlay clone stands in for, so the
// "lifted" card is the same size as the row it was picked up from.
const gripIconWrapperStyle = {
  display: 'inline-flex',
  alignItems: 'center',
  justifyContent: 'center',
  width: 40,
  height: 40,
  flexShrink: 0,
  color: 'var(--color-muted)',
};


const hintStyle = { padding: '10px 2px 18px', color: 'var(--color-muted)', fontSize: 14 };

const addOwnButtonStyle = {
  width: '100%',
  marginTop: 4,
  marginBottom: 4,
  padding: 12,
  background: 'var(--color-subtle-bg)',
  color: 'var(--color-text)',
  border: 'none',
  borderRadius: 'var(--radius-md)',
  fontSize: 13,
  fontWeight: 700,
  cursor: 'pointer',
};

const errorTextStyle = {
  fontSize: 12,
  fontWeight: 600,
  color: 'var(--color-danger)',
  marginBottom: 16,
};

const addChipStyle = {
  padding: '9px 14px',
  borderRadius: 999,
  border: '1px solid var(--color-border)',
  background: 'var(--color-surface)',
  color: 'var(--color-text)',
  fontSize: 13,
  fontWeight: 600,
  cursor: 'pointer',
};
