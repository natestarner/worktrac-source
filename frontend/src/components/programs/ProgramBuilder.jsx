import { Fragment, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { DndContext, DragOverlay, PointerSensor, useSensor, useSensors } from '@dnd-kit/core';
import { SortableContext, verticalListSortingStrategy } from '@dnd-kit/sortable';
import { createProgram, listPrograms, updateProgram } from '../../api/programs';
import { useAppState } from '../../context/AppStateContext';
import { useAuth } from '../../context/AuthContext';
import { useUI } from '../../context/UIContext';
import { useExercises } from '../../hooks/useExercises';
import { useGatedMutation } from '../../hooks/useGatedMutation';
import { useGoBack } from '../../hooks/useGoBack';
import { holdProgram, refreshProgramLists, usePrograms } from '../../hooks/usePrograms';
import { useRoutines } from '../../hooks/useRoutines';
import { keepRoutinesView } from '../../lib/routinesView';
import { changingHere } from '../../lib/routineSeen';
import { FIELD_LIMITS } from '../../utils/fieldLimits';
import { namesText } from '../../utils/groupRun';
import { useSomebodyElse } from '../../hooks/useSomebodyElse';
import { ENTRY, planOf } from '../../utils/programPlan';
import { ownNumbersText } from '../../utils/programNumbers';
import { count, pictureStep, sharedNames, weeksFromTo } from '../../utils/programWords';
import BackLink from '../shared/BackLink';
import Button from '../shared/Button';
import IconButton from '../shared/IconButton';
import Input from '../shared/Input';
import Skeleton from '../shared/Skeleton';
import TextArea from '../shared/TextArea';
import { POINTER_SENSOR_OPTIONS, dragInstructions } from '../shared/dragRows';
import { IconChevronRight, IconCopy, IconMinus, IconPlus } from '../shared/icons';
import { ROUTINES_PATH } from '../routines/routineRoutes';
import { isDraftDirty } from '../routines/routineDraft';
import { useOpenBuilder } from '../routines/useOpenBuilder';
import AddWorkouts from './AddWorkouts';
import { DuplicateInto, EmptyWeeks, MoveToWeek, ReplaceRoutine, RoutineOptions, WeekOptions } from './ProgramBuilderSheets';
import { LiftedRow, WeekBox, WorkoutRow, rowOrWeek, weekDrop } from './ProgramBuilderWeeks';
import WorkoutNumbers from './WorkoutNumbers';
import {
  MAX_PROGRAM_WEEKS,
  MAX_PROGRAM_WORKOUTS,
  addWorkouts,
  asWeeks,
  changedSinceOpened,
  copyIntoRest,
  copyWeekInto,
  copyWorkoutInto,
  draftFromProgram,
  dropRow,
  filledWeeks,
  hasOwnTargets,
  isProgramDraftDirty,
  isUsableProgramDraft,
  draftRoutines,
  isWaitingFor,
  moveToWeek,
  movesWeeks,
  placeOfRow,
  programRequest,
  putBackLength,
  putBackWeek,
  putBackWorkout,
  removeWeek,
  removeWorkout,
  rowOf,
  savingTakes,
  takenOut,
  setWeekCount,
  setWorkoutTargets,
  stepRow,
  swapRow,
  weeksToCopy,
  workoutCount,
} from './programDraft';
import { routineChoices } from './routineChoices';
import { addWorkoutsPath, programBuilderFromPath, programBuilderPath, programPath } from './programRoutes';

const FULL = `A program holds up to ${MAX_PROGRAM_WORKOUTS} routines.`;
const UNDO_MS = 8000;

// The builder as it was left for a routine's own page: { programId, opened, weekKey }. Only a place on a page, so a
// reload forgetting it is fine.
let leftAt = null;
const weekElementId = (key) => `program-week-${key}`;

// Making or editing a program: a length in weeks, and each week's routines. The routine builder's page
// (RoutineBuilder.jsx) with weeks for boxes: the same top bar, rows, grips and add screen, and the same promise.
// Everything on it is the person's DRAFT (programDraft.js, in AppStateContext), so nothing is lost to a refused
// save, a reload or another tab; the Routines list offers it back. Saving needs a connection.
export default function ProgramBuilder() {
  const location = useLocation();
  const navigate = useNavigate();
  const goBack = useGoBack(ROUTINES_PATH);
  const route = programBuilderFromPath(location.pathname);
  const { activePersonId, routineDraft, programDraft, setProgramDraft, updateProgramDraft, clearProgramDraft } = useAppState();
  const { programs, loading } = usePrograms(activePersonId);
  const { routines, everyRoutine } = useRoutines(activePersonId);
  const { openBuilder } = useOpenBuilder(everyRoutine);
  const { people } = useAuth();
  const somebodyElse = useSomebodyElse(activePersonId);
  const { openConfirm, showToast } = useUI();
  const { pending, run } = useGatedMutation();
  const queryClient = useQueryClient();

  const programId = route?.programId ?? null;
  const program = programId == null ? null : (programs.find((p) => p.id === programId) ?? null);
  const usable = isUsableProgramDraft(programDraft);
  const draft = usable && programDraft.programId === programId ? programDraft : null;
  const elsewhere = !draft && isProgramDraftDirty(programDraft); // changes to another program are never replaced here

  // Opened again with nothing changed in it, it is what the program is today: a draft left behind by the phone's own Back
  // kept showing an old one, and couldn't be saved (Nate, 2027-01-01). Not on the way back from a routine's page.
  const [cameBack] = useState(() => (draft && leftAt?.programId === programId ? leftAt : null));
  const openingRef = useRef(!cameBack);
  // Something put into it on the way here (AddToProgramSheet.jsx): it opens at that week, and the row says it isn't saved.
  const added = location.state?.added ?? null;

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
    if (leavingRef.current || !route) return;
    if (draft) {
      if (draft.timesAround > 1) updateProgramDraft(asWeeks); // kept from before every week was written out
    } else if (elsewhere) navigate(programBuilderPath(programDraft.programId), { replace: true });
    else if (programId == null) setProgramDraft(draftFromProgram(null));
    else if (program?.editable) {
      openingRef.current = false; // made from it just now
      setProgramDraft(draftFromProgram(program));
    }
  }, [route, draft, elsewhere, programDraft, programId, program, setProgramDraft, updateProgramDraft, navigate]);

  // Making or changing a routine is another page. Back from it, the weeks that were open are open again and the one it
  // was for is in sight (`cameBack`).
  useLayoutEffect(() => {
    leftAt = null;
    window.scrollTo(0, 0);
    const at = cameBack ? document.getElementById(weekElementId(cameBack.weekKey)) : added && document.querySelector(`[data-grip-key="${added.rowKey}"]`);
    at?.scrollIntoView?.({ block: 'center' });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // And while nothing is changed in it, it follows what somebody else saves (Duet, 2027-01-01, R06).
  useEffect(() => {
    if (leavingRef.current || !draft || programId == null || !program) return;
    const follows = openingRef.current || changedSinceOpened(draft, program);
    openingRef.current = false;
    if (follows && program.editable && !isProgramDraftDirty(draft)) setProgramDraft(draftFromProgram(program));
  }, [draft, programId, program, setProgramDraft]);

  const [errors, setErrors] = useState({}); // { name, workouts }: the sentences
  const nameRef = useRef(null);
  const shortenedRef = useRef(null); // { draft, at }: before the first of several weeks went one after another
  const [opened, setOpened] = useState(cameBack?.opened ?? (added && [added.weekKey])); // weeks shown in full, by key; null is the first alone

  // Checked before every save, a second try too: one that failed says nothing of what somebody else has saved since
  // (Duet, 2027-01-01, R02). After an answer that was lost this asks about the person's own save, and both answers are right.
  const save = run(
    async (request, { anyway = false, told = anyway } = {}) => {
      if (programId != null && !(anyway && told)) {
        const ids = [activePersonId, ...(people ?? []).map((p) => p.id).filter((id) => id !== activePersonId && program?.people?.includes(id))];
        const theirs = (await Promise.all(ids.map((id) => listPrograms(id)))).map((list) => list.find((p) => p.id === programId));
        // The server refuses a routine the program no longer has, and "Save mine" could never save (Duet, 2027-01-01, R04).
        const gone = theirs[0] ? takenOut(draft, theirs[0], request.workouts) : [];
        if (gone.length > 0 && gone.length < request.workouts.length) {
          refreshProgramLists(queryClient);
          const rows = draft.weeks.flatMap((w) => w.rows);
          const names = [...new Set(gone.map((w) => rows.find((r) => r.routineId === w.routineId).name))];
          const without = { ...request, workouts: request.workouts.filter((w) => !gone.includes(w)) };
          openConfirm(`${names.length === 1 ? 'It was' : 'They were'} taken out of this program since you opened it. Saving yours replaces any other changes.`, () => save(without, { anyway: true, told: false }), {
            title: `Save without ${namesText(names)}?`,
            confirmLabel: 'Save',
            destructive: false,
          });
          return;
        }
        if (!anyway && theirs[0] && changedSinceOpened(draft, theirs[0])) {
          refreshProgramLists(queryClient); // Cancel goes back to the page, which shows theirs (Duet, 2027-01-01, R05)
          openConfirm('This program changed since you opened it. Saving yours replaces those changes.', () => save(request, { anyway: true, told: false }), {
            title: 'Save yours anyway?',
            confirmLabel: 'Save mine',
            destructive: false,
          });
          return;
        }
        const warning = whatASaveChanges(request, ids.map((id, i) => ({ id, program: theirs[i] })).filter((p) => p.program));
        if (!told && warning) {
          openConfirm(warning, () => save(request, { anyway: true, told: true }), { title: 'Save anyway?', confirmLabel: 'Save', destructive: false });
          return;
        }
      }
      const saved = programId == null ? await createProgram(activePersonId, request) : await updateProgram(activePersonId, programId, request);
      changingHere();
      leavingRef.current = true;
      clearProgramDraft();
      await holdProgram(queryClient, activePersonId, saved);
      showToast('Program saved');
      if (!onScreenRef.current) return;
      keepRoutinesView(activePersonId, 'programs'); // so Back from it finds it in its list
      if (programId == null) navigate(programPath(saved.id), { replace: true, state: { from: 'programs' } });
      else goBack();
    },
    { offlineMessage: 'Saving a program needs a connection.', errorMessage: "Couldn't save that program.", showServerMessage: true },
  );

  // What this save does to where people are in the program, by name, or null. Said, not prevented and not worked around
  // (Nate, 2026-12-31: warn, don't add complexity). Somebody can also be at a week they jumped to, which is kept as its
  // number: with other numbers they can find themselves elsewhere.
  function whatASaveChanges(request, inIt) {
    const doing = inIt.filter((p) => p.program.mine);
    const say = (list, [is, are], words) => {
      if (list.length === 0) return null;
      const names = list.map((p) => (p.id === activePersonId ? (somebodyElse ?? 'You') : (people ?? []).find((other) => other.id === p.id)?.name));
      return `${namesText(names)} ${names.length === 1 && names[0] !== 'You' ? is : are} ${words}`;
    };
    const taken = doing.map((p) => ({ ...p, ...savingTakes(p.program, request) }));
    const midway = doing.filter((p) => !planOf(p.program).finished);
    const jumped = midway.some((p) => p.id !== activePersonId || p.program.mine.entries.some((e) => e.kind === ENTRY.GO_TO));
    return [
      say(taken.filter((p) => p.finished), ['has', 'have'], 'finished workouts in the weeks you’re changing. They stay in History, but not in the program.'),
      say(taken.filter((p) => p.rest), ['has', 'have'], 'nothing left to do in it after this.'),
      movesWeeks(program, request) && jumped && say(midway, ['is', 'are'], 'partway through this program. What’s next, and what counts as done, may change. If it does, pick the right week with “Go to another week”.'),
    ].filter(Boolean).join(' ') || null;
  }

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

  const openWeeks = opened ?? [draft.weeks[0].key];
  function openAdd(weekKey) {
    setOpened([...new Set([...openWeeks, weekKey])]);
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

  function sayRemoved(what, undo) {
    showToast(`Removed ${what}`, { durationMs: UNDO_MS, action: { label: 'Undo', onClick: () => updateProgramDraft(undo) } });
  }

  // Several taps on Fewer are one change to undo.
  function changeLength(n) {
    updateProgramDraft((d) => setWeekCount(d, n));
    if (!draft.weeks.slice(n).some((w) => w.rows.length > 0)) return;
    const now = Date.now();
    const was = shortenedRef.current && now - shortenedRef.current.at < UNDO_MS ? shortenedRef.current.draft : draft;
    shortenedRef.current = { draft: was, at: now };
    sayRemoved(weeksFromTo(n + 1, was.weeks.length), (d) => putBackLength(d, was));
  }

  // Each routine as it is in this program, one changed here and not saved yet too.
  const routineById = new Map([...everyRoutine, ...draftRoutines(draft, routines)].map((r) => [r.id, r]));
  const listedIds = new Set(routines.map((r) => r.id));
  const uses = [
    ...draft.weeks.flatMap((w, i) => w.rows.map((r) => ({ routineId: r.routineId, week: i + 1 }))),
    ...everyRoutine.filter((r) => programId != null && r.programId === programId).map((r) => ({ routineId: r.id, week: null })), // taken out of every week, and not saved
  ];

  if (route.adding) {
    return (
      <AddWorkouts
        weekNumber={addingTo + 1}
        choices={routineChoices({ uses, routineById, routines })}
        room={MAX_PROGRAM_WORKOUTS - workoutCount(draft)}
        onFull={() => showToast(FULL)}
        onAdd={(picked) => {
          add(picked);
          closeAdd();
        }}
        // In place of this screen, so saving it comes back to the program. What was ticked so far joins now.
        onMakeNew={(picked) => {
          const weekKey = draft.weeks[addingTo].key;
          leftAt = { programId, opened: [...new Set([...openWeeks, weekKey])], weekKey };
          openBuilder(null, { replace: true, state: { fromProgram: { weekKey } } }, () => add(picked));
        }}
        onCancel={closeAdd}
      />
    );
  }

  return (
    <BuilderPage
      draft={draft}
      somebodyElse={somebodyElse}
      sharedBy={sharedNames(program, people)}
      routineById={routineById}
      choicesFor={(except) => routineChoices({ uses, routineById, routines, except })}
      canEdit={(routine) => listedIds.has(routine.id) || routine.editable !== false}
      errors={errors}
      nameRef={nameRef}
      onChange={updateProgramDraft}
      onName={(name) => {
        updateProgramDraft((d) => ({ ...d, name }));
        if (errors.name) setErrors((e) => ({ ...e, name: undefined }));
      }}
      onAdd={openAdd}
      openWeeks={openWeeks}
      unsavedRow={added?.rowKey}
      onToggle={(key) => setOpened(openWeeks.includes(key) ? openWeeks.filter((k) => k !== key) : [...openWeeks, key])}
      onLength={changeLength}
      // `change` gives the same draft back when a program can't hold it.
      onCopy={(change) => {
        if (change(draft) === draft) showToast(FULL);
        else updateProgramDraft(change);
      }}
      // One of the person's own is changed for this program alone, with its save; the program's own at once.
      onEditRoutine={(id, weekKey) => {
        leftAt = { programId, opened: openWeeks, weekKey };
        openBuilder(id, { state: { fromProgram: listedIds.has(id) || id < 0 ? { forProgram: true } : {} } });
      }}
      // Undone from its toast, whatever else has changed since.
      onRemove={(name, remove, putBack) => {
        updateProgramDraft(remove);
        sayRemoved(name, (d) => putBack(d, draft));
      }}
      onCancel={() => {
        // Cancel keeps what changed: the Routines list offers it back, and that is where it is discarded.
        leavingRef.current = true;
        // One of the program's own routines was saved by itself, at once: cancelling here doesn't take that back.
        if (draft.routinesSaved?.length > 0) {
          showToast(`Your changes to ${namesText(draft.routinesSaved)} are already saved.`);
          updateProgramDraft(({ routinesSaved: _said, ...d }) => d);
        }
        if (!isProgramDraftDirty(draft)) clearProgramDraft();
        goBack();
      }}
      saving={pending}
      onSave={(leaveOutEmpty) => {
        if (pending) return undefined; // a new one tapped twice was two programs (Duet, 2027-01-01, R08)
        const request = programRequest(draft);
        if (request.name && request.workouts.length > 0) {
          if (!leaveOutEmpty && filledWeeks(draft) < draft.weeks.length) return 'empty';
          // Changes to one of its routines that were left with Cancel aren't in the program.
          if (routineDraft?.forProgram && isDraftDirty(routineDraft) && isWaitingFor(draft, routineDraft.routineId)) {
            openConfirm('They aren’t in the program until you tap Done on them.', () => save(request), { // not waited for: it can ask a question of its own
              title: `Save without your changes to ${routineDraft.name.trim() || 'a routine'}?`,
              confirmLabel: 'Save program',
              destructive: false,
            });
            return undefined;
          }
          return save(request);
        }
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

function BuilderPage({ draft, somebodyElse, sharedBy, routineById, choicesFor, canEdit, errors, nameRef, onChange, onName, onAdd, openWeeks, unsavedRow, onToggle, onLength, onCopy, onEditRoutine, onRemove, onCancel, saving, onSave }) {
  const { account } = useAuth();
  const { exercises } = useExercises();
  const exerciseById = new Map((exercises ?? []).map((e) => [e.id, e]));
  const [open, setOpen] = useState(null); // { [sheet]: whose, by key }: 'week', 'copyWeek', 'row', 'copyRow', 'replace', 'move', 'targets', 'empty'
  const [noteOpen, setNoteOpen] = useState(false);
  const [activeKey, setActiveKey] = useState(null);
  const [overWeek, setOverWeek] = useState(null);
  const [liveMessage, setLiveMessage] = useState('');
  const sensors = useSensors(useSensor(PointerSensor, POINTER_SENSOR_OPTIONS));
  const close = () => setOpen(null);
  const endDrag = () => {
    setActiveKey(null);
    setOverWeek(null);
  };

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
    // Where it went is in sight.
    if (to.week !== from.week && !openWeeks.includes(draft.weeks[to.week].key)) onToggle(draft.weeks[to.week].key);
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
  const [sheet, sheetKey] = Object.entries(open ?? {})[0] ?? [];
  const weekAt = sheet === 'week' || sheet === 'copyWeek' ? draft.weeks.findIndex((w) => w.key === sheetKey) : -1;
  const row = sheetKey == null || weekAt !== -1 ? null : rowOf(draft, sheetKey);
  const rowPlace = row && placeOfRow(draft, row.key);
  const rowRoutine = row && routineById.get(row.routineId);
  const showNote = noteOpen || draft.note !== '';
  const weeks = filledWeeks(draft);
  const toCopy = weeksToCopy(draft);
  const copyWords = toCopy > 0 && `Duplicate ${weekSpan(1, Math.min(toCopy, draft.weeks.length - toCopy))} into ${toCopy === 1 ? weekSpan(2, draft.weeks.length) : span(toCopy + 1, draft.weeks.length)}`;
  const empties = draft.weeks.flatMap((w, i) => (w.rows.length === 0 ? [i + 1] : []));

  return (
    <section aria-label="Program builder" className="routine-builder">
      <div className="routine-builder-topbar">
        <button type="button" className="routine-builder-cancel pressable" onClick={onCancel}>
          Cancel
        </button>
        <h2 className="routine-builder-title">{`${draft.programId == null ? 'New' : 'Edit'} program${somebodyElse && draft.programId == null ? ` for ${somebodyElse}` : ''}`}</h2>
        <Button variant="primary" size="sm" className="routine-builder-save" busy={saving} aria-label={draft.programId == null ? 'Save program' : 'Save'} onClick={() => {
          const save = onSave(false);
          if (save === 'empty') setOpen({ empty: true });
          return save; // what its spinner and its own guard wait for
        }}>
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
      {sharedBy.length > 0 && <p className="program-builder-what">Changes it for {namesText(sharedBy)}.</p>}

      <div className="routine-builder-options program-builder-card">
        <div className="routine-builder-switch-row">
          <span>
            <strong>Length</strong>
          </span>
          <div className="routine-rounds-stepper" role="group" aria-label="Program length">
            <IconButton icon={IconMinus} label="Fewer weeks" disabled={draft.weeks.length <= 1} onClick={() => onLength(draft.weeks.length - 1)} />
            <span className="routine-rounds-value" aria-live="polite">{count(draft.weeks.length, 'week')}</span>
            <IconButton icon={IconPlus} label="More weeks" disabled={draft.weeks.length >= MAX_PROGRAM_WEEKS} onClick={() => onLength(draft.weeks.length + 1)} />
          </div>
        </div>
        {!showNote && (
          <button type="button" className="routine-builder-switch-row tags-row" aria-label="Add a note" onClick={() => setNoteOpen(true)}>
            <span>
              <strong>Note</strong>
            </span>
            <span className="tags-row-action">
              Add
              <IconChevronRight size={18} />
            </span>
          </button>
        )}
      </div>
      {showNote && (
        <TextArea
          id="program-note"
          aria-label="Note"
          rows={3}
          autoFocus={noteOpen}
          value={draft.note}
          onChange={(e) => {
            const note = e.target.value;
            setNoteOpen(true); // it stays while it is being rewritten from nothing
            onChange((d) => ({ ...d, note }));
          }}
          placeholder="What it’s for, or how hard it should feel."
          maxLength={FIELD_LIMITS.programNote}
        />
      )}
      <DndContext
        sensors={sensors}
        collisionDetection={rowOrWeek}
        accessibility={accessibility}
        onDragStart={({ active }) => setActiveKey(active.id)}
        onDragOver={({ over }) => setOverWeek(over ? (weekDrop(over.id) ?? draft.weeks[placeOfRow(draft, over.id)?.week]?.key) : null)}
        onDragEnd={({ active, over }) => {
          endDrag();
          if (!over) return;
          const into = weekDrop(over.id);
          move(active.id, (d) => (into == null ? dropRow(d, active.id, over.id) : moveToWeek(d, active.id, into)));
        }}
        onDragCancel={endDrag}
      >
        {/* One list through every week, so a workout can be dragged from one into another. */}
        <SortableContext items={draft.weeks.flatMap((w) => w.rows.map((r) => r.key))} strategy={verticalListSortingStrategy}>
          {draft.weeks.map((week, i) => {
            const empty = week.rows.length === 0;
            return (
              <Fragment key={week.key}>
                {toCopy > 0 && i === toCopy && (
                  <div className="circuit-between">
                    <button type="button" className="circuit-between-button pressable" onClick={() => onCopy(copyIntoRest)}>
                      <IconCopy size={14} />
                      {copyWords}
                    </button>
                  </div>
                )}
                <WeekBox
                  id={weekElementId(week.key)}
                  week={week}
                  number={i + 1}
                  names={week.rows.map(nameOf)}
                  open={empty || openWeeks.includes(week.key)}
                  canDrag={weeks > 0}
                  dropping={activeRow != null && overWeek === week.key && placeOfRow(draft, activeKey).week !== i}
                  onToggle={several && !empty ? () => onToggle(week.key) : null}
                  onEdit={() => setOpen({ week: week.key })}
                  onAdd={() => onAdd(week.key)}
                >
                  {!empty && (
                    <ol className="routine-steps">
                      {week.rows.map((r, place) => (
                        <WorkoutRow
                          key={r.key}
                          row={r}
                          unsaved={r.key === unsavedRow && r.id == null}
                          numbers={hasOwnTargets(r, routineById.get(r.routineId)) ? (ownNumbersText(routineById.get(r.routineId), { targets: r.targets, plan: r.planned }, (id) => exerciseById.get(id), account?.defaultUnit) ?? 'Its own targets') : null}
                          name={nameOf(r)}
                          position={`${nameOf(r)} (${several ? `week ${i + 1}, ` : ''}${place + 1} of ${week.rows.length})`}
                          exercise={pictureOf(r)}
                          onOpen={() => setOpen({ row: r.key })}
                          onStep={(dir) => move(r.key, (d) => stepRow(d, r.key, dir))}
                        />
                      ))}
                    </ol>
                  )}
                </WeekBox>
                {errors.workouts && i === 0 && <div className="field-error program-builder-error">{errors.workouts}</div>}
              </Fragment>
            );
          })}
        </SortableContext>
        <DragOverlay>{activeRow ? <LiftedRow name={nameOf(activeRow)} exercise={pictureOf(activeRow)} /> : null}</DragOverlay>
      </DndContext>

      {sheet === 'empty' && (
        <EmptyWeeks empties={empties} filled={weeks} duplicate={copyWords} onDuplicate={() => onCopy(copyIntoRest)} onSave={() => onSave(true)} onClose={close} />
      )}
      {sheet === 'week' && weekAt !== -1 && (
        <WeekOptions
          draft={draft}
          at={weekAt}
          onClose={close}
          onChange={onChange}
          onDuplicate={() => setOpen({ copyWeek: sheetKey })}
          onRemove={() => onRemove(`week ${weekAt + 1}`, (d) => removeWeek(d, sheetKey), (d, was) => putBackWeek(d, was, sheetKey))}
        />
      )}
      {sheet === 'copyWeek' && weekAt !== -1 && (
        <DuplicateInto whole title={`Duplicate week ${weekAt + 1} into`} draft={draft} from={weekAt} nameOf={nameOf} onDuplicate={(into) => onCopy((d) => copyWeekInto(d, sheetKey, into))} onClose={close} />
      )}
      {row && sheet === 'row' && (
        <RoutineOptions
          name={nameOf(row)}
          exercise={pictureOf(row)}
          exerciseCount={rowRoutine?.exercises.length ?? 0}
          ownTargets={hasOwnTargets(row, rowRoutine)}
          place={rowPlace}
          draft={draft}
          onReplace={() => setOpen({ replace: row.key })}
          onWeek={several ? () => setOpen({ move: row.key }) : null}
          onTargets={rowRoutine?.exercises.length > 0 ? () => setOpen({ targets: row.key }) : null}
          onEdit={rowRoutine && canEdit(rowRoutine) ? () => onEditRoutine(row.routineId, draft.weeks[rowPlace.week].key) : null}
          onDuplicate={() => (several ? setOpen({ copyRow: row.key }) : (close(), onCopy((d) => copyWorkoutInto(d, row.key, [d.weeks[0].key]))))}
          onRemove={() => {
            close();
            onRemove(nameOf(row), (d) => removeWorkout(d, row.key), (d, was) => putBackWorkout(d, was, row.key));
          }}
          onClose={close}
        />
      )}
      {row && sheet === 'copyRow' && (
        <DuplicateInto title={`Duplicate ${nameOf(row)} into`} draft={draft} from={rowPlace.week} nameOf={nameOf} onDuplicate={(into) => onCopy((d) => copyWorkoutInto(d, row.key, into))} onClose={close} />
      )}
      {row && sheet === 'targets' && rowRoutine && (
        <WorkoutNumbers
          title={nameOf(row)}
          weekName={`week ${rowPlace.week + 1}`}
          routine={rowRoutine}
          targets={row.targets}
          plan={row.planned}
          exerciseOf={(id) => exerciseById.get(id)}
          defaultUnit={account?.defaultUnit}
          onChange={(targets) => onChange((d) => setWorkoutTargets(d, row.key, targets))}
          onClose={close}
        />
      )}
      {row && sheet === 'move' && <MoveToWeek draft={draft} row={row} onPick={(weekKey) => move(row.key, (d) => moveToWeek(d, row.key, weekKey))} onClose={close} />}
      {row && sheet === 'replace' && (
        <ReplaceRoutine name={nameOf(row)} choices={choicesFor(row.routineId)} losesTargets={hasOwnTargets(row, rowRoutine)} onPick={(routine) => onChange((d) => swapRow(d, row.key, routine))} onClose={close} />
      )}
    </section>
  );
}

// "2–4", or "2" for one.
const span = (from, to) => (from === to ? `${from}` : `${from}–${to}`);
const weekSpan = (from, to) => `${from === to ? 'week' : 'weeks'} ${span(from, to)}`;

const dndAccessibility = dragInstructions('routine');
