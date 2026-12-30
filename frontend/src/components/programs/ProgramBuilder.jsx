import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { DndContext, DragOverlay, PointerSensor, closestCenter, useSensor, useSensors } from '@dnd-kit/core';
import { SortableContext, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { createProgram, updateProgram } from '../../api/programs';
import { useAppState } from '../../context/AppStateContext';
import { useAuth } from '../../context/AuthContext';
import { useUI } from '../../context/UIContext';
import { useExercises } from '../../hooks/useExercises';
import { useGatedMutation } from '../../hooks/useGatedMutation';
import { useGoBack } from '../../hooks/useGoBack';
import { holdProgram, usePrograms } from '../../hooks/usePrograms';
import { useRoutines } from '../../hooks/useRoutines';
import { FIELD_LIMITS } from '../../utils/fieldLimits';
import { builtLengthText, pictureStep, weekTitle } from '../../utils/programWords';
import BackLink from '../shared/BackLink';
import Button from '../shared/Button';
import ExerciseThumb from '../shared/ExerciseThumb';
import IconButton from '../shared/IconButton';
import Input from '../shared/Input';
import Modal from '../shared/Modal';
import SectionLabel from '../shared/SectionLabel';
import SheetTitle from '../shared/SheetTitle';
import Skeleton from '../shared/Skeleton';
import TextArea from '../shared/TextArea';
import { POINTER_SENSOR_OPTIONS, dragInstructions } from '../shared/dragRows';
import { IconChevronRight, IconEllipsis, IconGripVertical, IconMinus, IconPlus } from '../shared/icons';
import { ROUTINES_PATH } from '../routines/routineRoutes';
import { useOpenBuilder } from '../routines/useOpenBuilder';
import AddWorkouts from './AddWorkouts';
import { MenuRow } from './ProgramSheets';
import RoutinePickList from './RoutinePickList';
import WorkoutNumbers from './WorkoutNumbers';
import {
  MAX_PROGRAM_WEEKS,
  MAX_PROGRAM_WORKOUTS,
  MAX_TIMES_AROUND,
  addWeek,
  addWorkouts,
  canDuplicate,
  draftFromProgram,
  dropRow,
  duplicateWeek,
  filledWeeks,
  hasOwnTargets,
  isProgramDraftDirty,
  isUsableProgramDraft,
  moveToWeek,
  moveWeek,
  placeOfRow,
  programRequest,
  putBackWeek,
  putBackWorkout,
  removeWeek,
  removeWorkout,
  rowOf,
  setTimesAround,
  setWeekWords,
  setWorkoutTargets,
  stepRow,
  swapRow,
  workoutCount,
} from './programDraft';
import { addWorkoutsPath, programBuilderFromPath, programBuilderPath, programPath } from './programRoutes';

const FULL = `A program holds up to ${MAX_PROGRAM_WORKOUTS} routines.`;

// Making or editing a program: weeks of routines, and how many times to go around. The routine builder's page
// (RoutineBuilder.jsx) with weeks for boxes: the same top bar, rows, grips and add screen, and the same promise.
// Everything on it is the person's DRAFT (programDraft.js, in AppStateContext), so nothing is lost to a refused
// save, a reload or another tab; the Routines list offers it back. Saving needs a connection.
export default function ProgramBuilder() {
  const location = useLocation();
  const navigate = useNavigate();
  const goBack = useGoBack(ROUTINES_PATH);
  const route = programBuilderFromPath(location.pathname);
  const { activePersonId, programDraft, setProgramDraft, updateProgramDraft, clearProgramDraft } = useAppState();
  const { programs, loading } = usePrograms(activePersonId);
  const { routines, everyRoutine } = useRoutines(activePersonId);
  const { openBuilder } = useOpenBuilder(everyRoutine);
  const { showToast } = useUI();
  const { run } = useGatedMutation();
  const queryClient = useQueryClient();

  const programId = route?.programId ?? null;
  const program = programId == null ? null : (programs.find((p) => p.id === programId) ?? null);
  const usable = isUsableProgramDraft(programDraft);
  const draft = usable && programDraft.programId === programId ? programDraft : null;
  const elsewhere = !draft && isProgramDraftDirty(programDraft); // changes to another program are never replaced here

  // On the way out: the render before the navigation lands must not start a fresh draft.
  const leavingRef = useRef(false);
  const onScreenRef = useRef(true);
  useEffect(() => {
    onScreenRef.current = true;
    return () => {
      onScreenRef.current = false;
    };
  }, []);

  useEffect(() => {
    if (leavingRef.current || !route || draft) return;
    if (elsewhere) navigate(programBuilderPath(programDraft.programId), { replace: true });
    else if (programId == null) setProgramDraft(draftFromProgram(null));
    else if (program?.editable) setProgramDraft(draftFromProgram(program));
  }, [route, draft, elsewhere, programDraft, programId, program, setProgramDraft, navigate]);

  useLayoutEffect(() => {
    window.scrollTo(0, 0);
  }, []);

  const [errors, setErrors] = useState({}); // { name, workouts }: the sentences
  const nameRef = useRef(null);

  const save = run(
    async (request) => {
      const saved = programId == null ? await createProgram(activePersonId, request) : await updateProgram(activePersonId, programId, request);
      leavingRef.current = true;
      clearProgramDraft();
      await holdProgram(queryClient, activePersonId, saved);
      showToast('Program saved');
      if (!onScreenRef.current) return;
      if (programId == null) navigate(programPath(saved.id), { replace: true, state: { from: 'routines' } });
      else goBack();
    },
    { offlineMessage: 'Saving a program needs a connection.', errorMessage: "Couldn't save that program.", showServerMessage: true },
  );

  if (!route) return null;
  if (!draft) {
    if (programId == null || loading || elsewhere || program?.editable) return <Skeleton width="100%" height={180} radius={16} />;
    return (
      <section aria-label="Program builder">
        <BackLink onClick={goBack}>&larr; Routines</BackLink>
        <p className="program-builder-none">
          {program ? 'Only whoever manages this program can change it.' : 'We couldn’t find that program. It may have been deleted.'}
        </p>
      </section>
    );
  }

  // The week the add screen was opened for; the last one when that isn't known any more.
  const addingTo = Math.max(0, location.state?.weekKey == null ? draft.weeks.length - 1 : draft.weeks.findIndex((w) => w.key === location.state.weekKey));

  function openAdd(weekKey) {
    if (workoutCount(draft) >= MAX_PROGRAM_WORKOUTS) showToast(FULL);
    else navigate(addWorkoutsPath(programId), { state: { fromBuilder: true, weekKey } });
  }

  function closeAdd() {
    if (location.state?.fromBuilder) navigate(-1);
    else navigate(programBuilderPath(programId), { replace: true });
  }

  function add(picked) {
    updateProgramDraft((d) => addWorkouts(d, draft.weeks[addingTo].key, picked));
    setErrors((e) => ({ ...e, workouts: undefined }));
  }

  if (route.adding) {
    return (
      <AddWorkouts
        weekNumber={addingTo + 1}
        routines={routines}
        room={MAX_PROGRAM_WORKOUTS - workoutCount(draft)}
        onFull={() => showToast(FULL)}
        onAdd={(picked) => {
          add(picked);
          closeAdd();
        }}
        // In place of this screen, so saving it comes back to the program. What was ticked so far joins now.
        onMakeNew={(picked) =>
          openBuilder(null, { replace: true, state: { fromProgram: { weekKey: draft.weeks[addingTo].key } } }, () => add(picked))
        }
        onCancel={closeAdd}
      />
    );
  }

  return (
    <BuilderPage
      draft={draft}
      routineById={new Map(everyRoutine.map((r) => [r.id, r]))}
      routines={routines}
      errors={errors}
      nameRef={nameRef}
      onChange={updateProgramDraft}
      onName={(name) => {
        updateProgramDraft((d) => ({ ...d, name }));
        if (errors.name) setErrors((e) => ({ ...e, name: undefined }));
      }}
      onAdd={openAdd}
      onEditRoutine={(id) => openBuilder(id, { state: { fromProgram: {} } })}
      // Undone from its toast, whatever else has changed since.
      onRemove={(name, remove, putBack) => {
        updateProgramDraft(remove);
        showToast(`Removed ${name}`, { durationMs: 8000, action: { label: 'Undo', onClick: () => updateProgramDraft((d) => putBack(d, draft)) } });
      }}
      onCancel={() => {
        // Cancel keeps what changed: the Routines list offers it back, and that is where it is discarded.
        leavingRef.current = true;
        if (!isProgramDraftDirty(draft)) clearProgramDraft();
        goBack();
      }}
      onSave={() => {
        const request = programRequest(draft);
        if (request.name && request.workouts.length > 0) return save(request);
        setErrors({
          name: request.name ? undefined : 'Give this program a name.',
          workouts: request.workouts.length > 0 ? undefined : 'Add at least one routine.',
        });
        if (!request.name) nameRef.current?.focus();
        return undefined;
      }}
    />
  );
}

function BuilderPage({ draft, routineById, routines, errors, nameRef, onChange, onName, onAdd, onEditRoutine, onRemove, onCancel, onSave }) {
  const { account } = useAuth();
  const { exercises } = useExercises();
  const exerciseById = new Map((exercises ?? []).map((e) => [e.id, e]));
  const [open, setOpen] = useState(null); // { week } | { row } | { swap } | { move } | { targets }: whose sheet, by key
  const [noteOpen, setNoteOpen] = useState(false);
  const [activeKey, setActiveKey] = useState(null);
  const [liveMessage, setLiveMessage] = useState('');
  const sensors = useSensors(useSensor(PointerSensor, POINTER_SENSOR_OPTIONS));
  const close = () => setOpen(null);

  // A row that crosses into another week is drawn afresh there, and its grip takes the focus back.
  const refocusKey = useRef(null);
  useEffect(() => {
    if (refocusKey.current == null) return;
    const key = refocusKey.current;
    refocusKey.current = null;
    document.querySelector(`[data-grip-key="${key}"]`)?.focus();
  });

  const several = draft.weeks.length > 1;
  const nameOf = (row) => routineById.get(row.routineId)?.name ?? row.name ?? 'Routine';
  const pictureOf = (row) => {
    const step = pictureStep(routineById.get(row.routineId));
    return step ? (exerciseById.get(step.exerciseId) ?? { name: step.exerciseName }) : null;
  };
  const nameOfKey = (key) => nameOf(rowOf(draft, key) ?? {});

  function move(key, change) {
    const after = change(draft);
    if (after === draft) return;
    const from = placeOfRow(draft, key);
    const to = placeOfRow(after, key);
    setLiveMessage(`${nameOfKey(key)} moved to ${several ? `week ${to.week + 1}, ` : ''}routine ${to.row + 1}.`);
    if (to.week !== from.week) refocusKey.current = key;
    onChange(change);
  }

  const accessibility = {
    ...dndAccessibility,
    announcements: {
      onDragStart: ({ active }) => `Picked up ${nameOfKey(active.id)}.`,
      onDragOver: () => undefined,
      onDragEnd: () => undefined, // said in words by `move`
      onDragCancel: ({ active }) => `${nameOfKey(active.id)} was not moved.`,
    },
  };

  const activeRow = activeKey == null ? null : rowOf(draft, activeKey);
  const weekAt = open?.week == null ? -1 : draft.weeks.findIndex((w) => w.key === open.week);
  const row = open == null ? null : rowOf(draft, open.row ?? open.swap ?? open.move ?? open.targets);
  const rowWeek = row && placeOfRow(draft, row.key).week;
  const rowRoutine = row && routineById.get(row.routineId);
  const showNote = noteOpen || draft.note !== '';
  const weeks = filledWeeks(draft);

  return (
    <section aria-label="Program builder" className="routine-builder">
      <div className="routine-builder-topbar">
        <button type="button" className="routine-builder-cancel pressable" onClick={onCancel}>
          Cancel
        </button>
        <h2 className="routine-builder-title">{draft.programId == null ? 'New program' : 'Edit program'}</h2>
        <Button variant="primary" size="sm" className="routine-builder-save" aria-label={draft.programId == null ? 'Save program' : 'Save'} onClick={onSave}>
          Save
        </Button>
      </div>
      <Input
        id="program-name"
        aria-label="Program name"
        ref={nameRef}
        value={draft.name}
        onChange={(e) => onName(e.target.value)}
        placeholder="Program name (e.g. Strong at Home)"
        maxLength={FIELD_LIMITS.programName}
        error={errors.name}
        autoComplete="off"
      />
      <div aria-live="polite" className="sr-only">
        {liveMessage}
      </div>

      {/* What a program is, until it has something in it (Nate, 2026-12-30). Here a routine is added; "workout" is
          the word for doing one. */}
      {weeks === 0 && <p className="program-builder-what">A program is a series of routines, week by week.</p>}

      <DndContext
        sensors={sensors}
        collisionDetection={closestCenter}
        accessibility={accessibility}
        onDragStart={({ active }) => setActiveKey(active.id)}
        onDragEnd={({ active, over }) => {
          setActiveKey(null);
          if (over) move(active.id, (d) => dropRow(d, active.id, over.id));
        }}
        onDragCancel={() => setActiveKey(null)}
      >
        {/* One list through every week, so a workout can be dragged from one into another. */}
        <SortableContext items={draft.weeks.flatMap((w) => w.rows.map((r) => r.key))} strategy={verticalListSortingStrategy}>
          {draft.weeks.map((week, i) => (
            <div key={week.key} className="program-builder-week" role="group" aria-label={`Week ${i + 1}`}>
              <div className="program-builder-week-head">
                <SectionLabel>{weekTitle({ number: i + 1, name: week.name?.trim() })}</SectionLabel>
                {(several || week.rows.length > 0) && (
                  <IconButton icon={IconEllipsis} label={`Week ${i + 1} options`} onClick={() => setOpen({ week: week.key })} />
                )}
              </div>
              {week.note?.trim() && <p className="program-week-note">{week.note}</p>}
              <div className="routine-list">
                {week.rows.length > 0 && (
                  <ol className="routine-steps">
                    {week.rows.map((r, place) => (
                      <WorkoutRow
                        key={r.key}
                        row={r}
                        routine={routineById.get(r.routineId)}
                        name={nameOf(r)}
                        position={`${nameOf(r)} (${several ? `week ${i + 1}, ` : ''}${place + 1} of ${week.rows.length})`}
                        exercise={pictureOf(r)}
                        onOpen={() => setOpen({ row: r.key })}
                        onStep={(dir) => move(r.key, (d) => stepRow(d, r.key, dir))}
                      />
                    ))}
                  </ol>
                )}
                <button type="button" className="circuit-add pressable" aria-label={several ? `Add routines to week ${i + 1}` : undefined} onClick={() => onAdd(week.key)}>
                  <IconPlus size={16} />
                  Add routines
                </button>
              </div>
              {errors.workouts && i === 0 && <div className="field-error">{errors.workouts}</div>}
            </div>
          ))}
        </SortableContext>
        <DragOverlay>
          {activeRow ? (
            <div className="routine-step routine-step--lifted">
              <span className="routine-step-grip" aria-hidden="true">
                <IconGripVertical />
              </span>
              <ExerciseThumb exercise={pictureOf(activeRow)} />
              <span className="routine-step-name">{nameOf(activeRow)}</span>
            </div>
          ) : null}
        </DragOverlay>
      </DndContext>

      {draft.weeks.length < MAX_PROGRAM_WEEKS && workoutCount(draft) > 0 && (
        <Button variant="ghost" fullWidth className="program-builder-add-week" onClick={() => onChange(addWeek)}>
          <IconPlus size={16} />
          Add a week
        </Button>
      )}

      <div className="program-builder-times">
        <div>
          <strong>Do it all</strong>
          <span>{weeks === 0 ? 'How many times through.' : builtLengthText(weeks, draft.timesAround)}</span>
        </div>
        <div className="routine-rounds-stepper" role="group" aria-label="Times through the program">
          <IconButton icon={IconMinus} label="Fewer times" disabled={draft.timesAround <= 1} onClick={() => onChange((d) => setTimesAround(d, d.timesAround - 1))} />
          <span className="routine-rounds-value" aria-live="polite">
            {draft.timesAround}×
          </span>
          <IconButton icon={IconPlus} label="More times" disabled={draft.timesAround >= MAX_TIMES_AROUND} onClick={() => onChange((d) => setTimesAround(d, d.timesAround + 1))} />
        </div>
      </div>

      {showNote ? (
        <TextArea
          id="program-note"
          aria-label="Note"
          rows={3}
          autoFocus={noteOpen}
          value={draft.note}
          onChange={(e) => {
            const note = e.target.value;
            setNoteOpen(true);
            onChange((d) => ({ ...d, note }));
          }}
          placeholder="What it’s for, or how hard it should feel."
          maxLength={FIELD_LIMITS.programNote}
        />
      ) : (
        <Button variant="ghost" fullWidth onClick={() => setNoteOpen(true)}>
          <IconPlus size={16} />
          Add a note
        </Button>
      )}

      {weekAt !== -1 && (
        <WeekOptions
          draft={draft}
          at={weekAt}
          onClose={close}
          onChange={onChange}
          onRemove={() => onRemove(`week ${weekAt + 1}`, (d) => removeWeek(d, open.week), (d, was) => putBackWeek(d, was, open.week))}
        />
      )}
      {row && open.row != null && (
        <Modal title={nameOf(row)} onClose={close} align="bottom" width={480}>
          <div className="routine-menu" role="group" aria-label={`Options for ${nameOf(row)}`}>
            <MenuRow
              label="Swap for another routine"
              hint={hasOwnTargets(row, rowRoutine) ? 'Its own targets are removed.' : null}
              onClick={() => setOpen({ swap: row.key })}
            />
            {several && <MenuRow label="Move to another week" onClick={() => setOpen({ move: row.key })} />}
            {rowRoutine?.exercises.length > 0 && (several || hasOwnTargets(row, rowRoutine)) && (
              <MenuRow label={`Targets for week ${rowWeek + 1}`} hint="Sets, reps and weight, only here." onClick={() => setOpen({ targets: row.key })} />
            )}
            {rowRoutine && rowRoutine.editable !== false && (
              <MenuRow label="Edit this routine" hint="It changes everywhere it comes up." onClick={() => onEditRoutine(row.routineId)} />
            )}
            <MenuRow
              label="Remove"
              danger
              onClick={() => {
                close();
                onRemove(nameOf(row), (d) => removeWorkout(d, row.key), (d, was) => putBackWorkout(d, was, row.key));
              }}
            />
          </div>
        </Modal>
      )}
      {row && open.targets != null && rowRoutine && (
        <WorkoutNumbers
          title={nameOf(row)}
          weekName={`week ${rowWeek + 1}`}
          routine={rowRoutine}
          targets={row.targets}
          plan={row.planned}
          exerciseOf={(id) => exerciseById.get(id)}
          defaultUnit={account?.defaultUnit}
          onChange={(targets) => onChange((d) => setWorkoutTargets(d, row.key, targets))}
          onClose={close}
        />
      )}
      {row && open.move != null && (
        <Modal title="Move to another week" onClose={close} align="bottom" width={480}>
          <div className="routine-menu" role="group" aria-label="Move to another week">
            {draft.weeks.map((w, i) => (
              <MenuRow
                key={w.key}
                label={weekTitle({ number: i + 1, name: w.name?.trim() })}
                checked={w.rows.includes(row)}
                onClick={() => {
                  close();
                  move(row.key, (d) => moveToWeek(d, row.key, w.key));
                }}
              />
            ))}
          </div>
        </Modal>
      )}
      {row && open.swap != null && (
        <Modal title={`Swap ${nameOf(row)}`} onClose={close} align="bottom" width={480} initialFocus="dialog">
          <RoutinePickList
            routines={routines.filter((r) => r.id !== row.routineId)}
            onSelect={(routine) => {
              close();
              onChange((d) => swapRow(d, row.key, routine));
            }}
          />
        </Modal>
      )}
    </section>
  );
}

// One workout: the routine builder's compact row. The grip carries the drag and the arrow keys; the rest of the
// row is one button.
function WorkoutRow({ row, routine, name, position, exercise, onOpen, onStep }) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({ id: row.key });
  return (
    <li
      ref={setNodeRef}
      className="routine-step"
      style={{ transform: CSS.Transform.toString(transform ? { ...transform, x: 0 } : transform), transition, opacity: isDragging ? 0.4 : 1 }}
    >
      <div className="routine-step-row">
        <IconButton
          {...attributes}
          {...listeners}
          ref={setActivatorNodeRef}
          onKeyDown={(event) => {
            const dir = { ArrowUp: -1, ArrowDown: 1 }[event.key];
            if (!dir) return;
            event.preventDefault();
            onStep(dir);
          }}
          data-grip-key={row.key}
          icon={IconGripVertical}
          label={`Reorder: ${position}`}
          style={{ cursor: isDragging ? 'grabbing' : 'grab', touchAction: 'none' }}
        />
        <button type="button" className="routine-step-open pressable" aria-label={`Details: ${position}`} onClick={onOpen}>
          <ExerciseThumb exercise={exercise} />
          <span className="routine-step-text">
            <span className="routine-step-name">{name}</span>
            {hasOwnTargets(row, routine) && <span className="routine-step-summary">Its own targets</span>}
          </span>
          <IconChevronRight size={18} className="routine-step-chevron" />
        </button>
      </div>
    </li>
  );
}

function WeekOptions({ draft, at, onChange, onRemove, onClose }) {
  const titleId = useId();
  const { key, name = '', note = '', rows } = draft.weeks[at];
  const [noteOpen, setNoteOpen] = useState(note !== '');
  const pick = (action) => () => {
    onClose();
    action();
  };
  const title = weekTitle({ number: at + 1, name: name.trim() });
  return (
    <Modal
      title={
        <SheetTitle
          id={titleId}
          title={title}
          value={name}
          placeholder={`Name week ${at + 1}, like Easy week`}
          maxLength={FIELD_LIMITS.programWeekName}
          onRename={(to) => onChange((d) => setWeekWords(d, key, { name: to ?? '' }))}
        />
      }
      labelledBy={titleId}
      initialFocus="dialog"
      onClose={onClose}
      align="bottom"
      width={480}
    >
      {noteOpen ? (
        <TextArea
          id="program-week-note"
          aria-label="Note for this week"
          rows={2}
          autoFocus={note === ''}
          value={note}
          onChange={(e) => {
            const text = e.target.value;
            onChange((d) => setWeekWords(d, key, { note: text }));
          }}
          placeholder="How it should feel, or what changes."
          maxLength={FIELD_LIMITS.programWeekNote}
        />
      ) : null}
      <div className="routine-menu" role="group" aria-label={`Options for week ${at + 1}`}>
        {!noteOpen && <MenuRow label="Add a note" hint="Shown under the week’s name." onClick={() => setNoteOpen(true)} />}
        {rows.length > 0 && (
          <MenuRow
            label="Duplicate"
            hint={`Adds week ${at + 2} with the same routines.`}
            disabled={!canDuplicate(draft, key)}
            title={draft.weeks.length < MAX_PROGRAM_WEEKS ? FULL : `A program holds up to ${MAX_PROGRAM_WEEKS} weeks.`}
            onClick={pick(() => onChange((d) => duplicateWeek(d, key)))}
          />
        )}
        {at > 0 && <MenuRow label="Move up" onClick={pick(() => onChange((d) => moveWeek(d, key, -1)))} />}
        {at < draft.weeks.length - 1 && <MenuRow label="Move down" onClick={pick(() => onChange((d) => moveWeek(d, key, 1)))} />}
        {draft.weeks.length > 1 && <MenuRow label="Remove" danger onClick={pick(onRemove)} />}
      </div>
    </Modal>
  );
}

const dndAccessibility = dragInstructions('routine');
