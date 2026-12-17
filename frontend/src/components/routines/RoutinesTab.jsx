import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { DndContext, DragOverlay, PointerSensor, closestCenter, useSensor, useSensors } from '@dnd-kit/core';
import { SortableContext, arrayMove, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { useAppState } from '../../context/AppStateContext';
import { useUI } from '../../context/UIContext';
import { useAuth } from '../../context/AuthContext';
import { EARLY_ACCESS, hasEarlyAccess } from '../../utils/earlyAccess';
import { useRoutines } from '../../hooks/useRoutines';
import { useGatedMutation } from '../../hooks/useGatedMutation';
import { removeRoutine, reorderRoutines } from '../../api/routines';
import { listLiveRoutineGroups } from '../../api/routineGroups';
import { queryKeys } from '../../api/queryKeys';
import { followPath } from '../timed/playRoutes';
import CopyRoutineModal from './CopyRoutineModal';
import { isDraftDirty, showsTargets } from './routineDraft';
import { formatRoutineLength, isTimedRoutine, roundsLabel } from '../../utils/timedSteps';
import { NEW_ROUTINE_PATH, builderPath, editRoutinePath, routineReportPath } from './routineRoutes';
import { timesDoneLabel } from '../../utils/routineRuns';
import { formatDate } from '../../utils/datetime';
import Skeleton from '../shared/Skeleton';
import RefreshIndicator from '../shared/RefreshIndicator';
import OfflineDataNotice from '../shared/OfflineDataNotice';
import OfflineDisabledWrap from '../shared/OfflineDisabledWrap';
import ReadOnlyWrap from '../shared/ReadOnlyWrap';
import EmptyState from '../shared/EmptyState';
import Card from '../shared/Card';
import Button from '../shared/Button';
import IconButton from '../shared/IconButton';
import { IconArrowUpDown, IconClipboardList, IconGripVertical, IconPlus } from '../shared/icons';
import { TOUR_ANCHORS } from '../onboarding/tourSteps';
import { useRoutineStart } from './useRoutineStart';
import { useTimedPlay } from '../../context/TimedPlayContext';
import { accountVocab, capitalize } from '../../utils/accountVocab';

// Routines are listed in the person's OWN order (routines.sort_order, V61/V62), which they set
// here by dragging. It replaced created_at ASC -- oldest first -- which put the routine someone
// built first at the top of this list and of the Log picker's quick-start block, and their
// current program at the bottom.
//
// Family routines (phase 2a) are in the same list, marked with a Family tag, wherever this person
// put them: each person's place for a family routine somebody else made is kept on the server
// (routine_list_positions, V140), so arranging your list moves nothing in anyone else's.
//
// Reordering is a MODE rather than always-visible grip handles. Two reasons, and both matter:
// a row already carries Copy to… / Edit / Delete / Start routine, and a fifth control on a phone
// is too many; and routine CRUD is Tier-3 (online-gated), so a mode gives exactly ONE control to
// OfflineDisabledWrap instead of a handle per row.
//
// The mode holds a local draft and commits ONE request on Done -- the same local-rows-then-save
// shape the routine builder (RoutineBuilder.jsx) uses for the exercises inside a routine. A failed commit keeps the mode
// open with the draft intact (useGatedMutation has already shown the toast), so a dropped
// connection never costs the arrangement someone just built.
//
// Building and editing a routine happen on their own page (RoutineBuilder.jsx), which keeps the
// person's work as a draft (AppStateContext's routineDraft) until it is saved or discarded. A draft
// with changes in it is shown at the top of this list, so work left half-done -- a refused save
// offline, a tab switch, a reload -- is one tap from where it was.
// A timed routine's card line starts "About 52 min · 3 rounds · ", or nothing when it has neither.
function timedLead(routine) {
  const parts = [formatRoutineLength(routine.exercises, routine), roundsLabel(routine)].filter(Boolean);
  return parts.length > 0 ? `${parts.map(keepNumbersWithWords).join(' · ')} · ` : null;
}

// The line wraps, but never inside "3 rounds", "About 20 min", "3 untimed" or "rests until ready": a
// number left at the end of one line with its word on the next read as a mistake (375px, Dec 13), and
// so did "rests until" over "ready" (320px). Only those spaces are made non-breaking, so the line still
// wraps between the phrases.
function keepNumbersWithWords(text) {
  return text.replace(/(About|\d+) /g, '$1\u00a0').replace(/rests until ready/g, 'rests\u00a0until\u00a0ready');
}

export default function RoutinesTab() {
  const navigate = useNavigate();
  const { activePersonId, routineDraft, clearRoutineDraft } = useAppState();
  // Start routine, and "Who's doing this?" for a family routine (phase 2b).
  const { startRoutine: handleStart, whoSheet } = useRoutineStart({ goToLogWhenEmpty: true });
  const { openConfirm, showToast } = useUI();
  // Where the focus goes after a delete: the deleted row's buttons are gone, and a focus left on
  // nothing falls to <body> (1.5 test pass). "New routine" is the one control always on the list.
  const newRoutineRef = useRef(null);
  const { routines, loading, unavailable, isFetching, refetch, updatedAt } = useRoutines(activePersonId);
  const [copyRoutine, setCopyRoutine] = useState(null); // null = closed, object = routine being copied
  // null = not reordering. An array = the working order, held locally so a background refetch
  // can't yank the list out from under a drag.
  const [draftOrder, setDraftOrder] = useState(null);
  // dnd-kit's DragOverlay content, and nothing else -- which row (if any) is mid-drag.
  const [activeId, setActiveId] = useState(null);
  // One sr-only live region fed by BOTH reorder paths, so a screen-reader user hears the same
  // wording whether the move came from a drag or an arrow key.
  const [liveMessage, setLiveMessage] = useState('');
  const { run } = useGatedMutation();
  const sensors = useSensors(useSensor(PointerSensor, POINTER_SENSOR_OPTIONS));

  const { account } = useAuth();
  const familyAccess = hasEarlyAccess(account, EARLY_ACCESS.FAMILY_ROUTINES);

  // Family routines running right now on someone else's phone, which this login could join on this
  // one (phase 6, Nate Dec 14: "a 'join' button on the routine in the routine list"). Asked while the
  // list is on screen, every 15s. A live read only: offline, or before it answers, there is nothing
  // to join and no button, because following needs the starter's phone to be reachable anyway
  // (resilience.md's register, "Following a family routine").
  const liveGroups = useQuery({
    queryKey: queryKeys.liveRoutineGroups(),
    queryFn: listLiveRoutineGroups,
    enabled: familyAccess,
    refetchInterval: 15_000,
    staleTime: 0,
    gcTime: 0,
    retry: false,
  });
  // The routine in this phone's player, playing or waiting for its review (one run per device), for
  // the person on screen when they are in it.
  const timedPlay = useTimedPlay();
  const inPlayer = (routine) =>
    timedPlay.run != null && String(timedPlay.run.routineId) === String(routine.id) && timedPlay.includes(activePersonId);
  const joinableByRoutine = useMemo(() => {
    const map = new Map();
    // Only while the list is answering: a paused read (offline, or Offline mode) keeps its last answer,
    // which showed Join for a run that had since ended (Duet, Dec 17).
    if (liveGroups.fetchStatus === 'paused' || liveGroups.isError) return map;
    for (const g of liveGroups.data ?? []) if (!g.startedByYou) map.set(String(g.routineId), g);
    return map;
  }, [liveGroups.data, liveGroups.fetchStatus, liveGroups.isError]);

  // One list, in this person's own order, family routines wherever they put them (phase 2a, Nate,
  // Dec 6: a Family tag on the row rather than a Family group). The server keeps each person's place
  // for a family routine somebody else made (routine_list_positions, V140), so reordering arranges
  // the whole list and moves nothing for anyone else.
  const reordering = draftOrder !== null;
  const rows = reordering ? draftOrder : routines;
  const unsaved = isDraftDirty(routineDraft) ? routineDraft : null;
  const unsavedName = unsaved ? draftName(unsaved, routines) : null;
  const unsavedTitle = unsavedName ?? 'New routine';
  const discardMessage = `Your unsaved changes${unsavedName ? ` to ${unsavedName}` : ''} will be lost.`;

  // The draft describes THIS person's routines, so switching people has to abandon it rather
  // than carry one person's arrangement onto another's list. RoutinesTab is not remounted on a
  // person switch (AppShell just navigates to that person's lastTab, which can be this one).
  useEffect(() => {
    setDraftOrder(null);
    setActiveId(null);
    setLiveMessage('');
  }, [activePersonId]);

  // Opening the builder for one routine while there are unsaved changes to ANOTHER would lose them
  // (one draft per person), so that asks first. Edit on the same routine just carries on with its
  // draft; New routine over an unsaved new one asks too (lower test pass, Dec 4: it quietly reopened
  // a days-old draft). Cancel keeps it, and the Unsaved changes card is how to continue it.
  function openBuilder(routineId) {
    const go = () => navigate(routineId == null ? NEW_ROUTINE_PATH : editRoutinePath(routineId));
    if (!unsaved || (routineId != null && unsaved.routineId === routineId)) {
      go();
      return;
    }
    openConfirm(
      discardMessage,
      () => {
        clearRoutineDraft();
        go();
      },
      { title: 'Discard changes?', confirmLabel: 'Discard' },
    );
  }

  function discardUnsaved() {
    openConfirm(discardMessage, clearRoutineDraft, {
      title: 'Discard changes?',
      confirmLabel: 'Discard',
    });
  }

  // Had no try/catch at all: a failed delete rejected into nothing, the row stayed on screen, and
  // the person had no idea it hadn't happened.
  const handleDelete = run(
    async (routine) => {
      await removeRoutine(activePersonId, routine.id);
      // Unsaved changes to a routine that no longer exists have nowhere to go.
      if (routineDraft?.routineId === routine.id) clearRoutineDraft();
      refetch();
      // Said out loud, as Copy to... already is (1.5 test pass: delete and save were silent).
      showToast('Routine deleted');
      newRoutineRef.current?.focus();
    },
    {
      offlineMessage: 'Deleting a routine needs a connection.',
      errorMessage: "Couldn't delete that routine.",
    },
  );

  // Returns a truthy value only on success. `run` swallows both the offline refusal and a failed
  // write and resolves `undefined` in each case -- which is exactly the signal needed here, since
  // both mean "stay in reorder mode and keep the draft".
  const commitOrder = run(
    async (order) => {
      await reorderRoutines(activePersonId, order.map((r) => r.id));
      refetch();
      return true;
    },
    {
      offlineMessage: 'Reordering routines needs a connection.',
      errorMessage: "Couldn't save that order.",
    },
  );

  async function handleDone() {
    const unchanged =
      draftOrder.length === routines.length && draftOrder.every((r, i) => r.id === routines[i].id);
    // Opening the mode and closing it again is not a write. Skipping it also means the gate never
    // refuses a no-op offline, which would read as "reordering is broken".
    if (unchanged) {
      setDraftOrder(null);
      return;
    }
    if (await commitOrder(draftOrder)) setDraftOrder(null);
  }

  function announceMove(name, newIndex, total) {
    setLiveMessage(`${name} moved to position ${newIndex + 1} of ${total}.`);
  }

  // The keyboard path: one step at a time, mirroring the builder's hand-rolled arrow keys
  // rather than dnd-kit's KeyboardSensor (that sensor derives the next slot from measured DOM
  // rects, which jsdom never lays out, so it would be untestable as a unit test).
  function moveRoutine(index, dir) {
    setDraftOrder((list) => {
      const j = index + dir;
      if (j < 0 || j >= list.length) return list;
      const next = [...list];
      [next[index], next[j]] = [next[j], next[index]];
      announceMove(next[j].name, j, next.length);
      return next;
    });
  }

  // The pointer/touch path: dnd-kit reports the row dropped ON (`over`), which can be more than
  // one position away from where the drag started.
  function handleDragEnd(event) {
    const { active, over } = event;
    setActiveId(null);
    if (!over || active.id === over.id) return;
    setDraftOrder((list) => {
      const oldIndex = list.findIndex((r) => r.id === active.id);
      const newIndex = list.findIndex((r) => r.id === over.id);
      if (oldIndex === -1 || newIndex === -1) return list;
      const next = arrayMove(list, oldIndex, newIndex);
      announceMove(list[oldIndex].name, newIndex, next.length);
      return next;
    });
  }

  const activeRoutine = activeId == null ? null : rows.find((r) => r.id === activeId);

  return (
    <div>
      {/* ReadOnlyWrap nests INSIDE OfflineDisabledWrap throughout this file, so the read-only
          message wins when both apply. See ReadOnlyWrap's header.

          One action row, the same shape as History's: equal secondary buttons side by side.
          "Reorder routines" used to be a text link on a row of its own below "New routine",
          ~50px of height for one small control. In reorder mode "Done" takes the row as the only
          primary on screen -- the routine cards and their Start buttons are swapped out for the
          drag rows while the mode is open. */}
      <div style={actionRowStyle}>
        {!reordering && (
          <OfflineDisabledWrap message="Creating a routine needs a connection.">
            <ReadOnlyWrap personId={activePersonId}>
              <Button
                ref={newRoutineRef}
                onClick={() => openBuilder(null)}
                data-tour-anchor={TOUR_ANCHORS.NEW_ROUTINE}
                style={actionButtonStyle}
              >
                <IconPlus size={16} />
                New routine
              </Button>
            </ReadOnlyWrap>
          </OfflineDisabledWrap>
        )}

        {/* One routine can't be reordered, so the control only earns its place at two or more. */}
        {!loading &&
          routines.length > 1 &&
          (reordering ? (
            <Button variant="primary" onClick={handleDone} style={actionButtonStyle}>
              Done
            </Button>
          ) : (
            <OfflineDisabledWrap message="Reordering routines needs a connection.">
              {/* "Reorder routines", not "Reorder": Playwright matches an accessible name by
                  SUBSTRING, and every grip handle below is labelled "Reorder: <name> (n of m)".
                  A bare "Reorder" therefore matches this control AND all N handles the moment
                  the mode is open -- a strict-mode violation, and exactly the mutually-containing
                  labels frontend-core.md warns about. */}
              <ReadOnlyWrap personId={activePersonId}>
                <Button onClick={() => setDraftOrder(routines)} style={actionButtonStyle}>
                  <IconArrowUpDown size={16} />
                  Reorder routines
                </Button>
              </ReadOnlyWrap>
            </OfflineDisabledWrap>
          ))}
      </div>

      <RefreshIndicator show={isFetching && !loading} />
      <OfflineDataNotice updatedAt={updatedAt} />

      {/* Continue is NOT gated: going back to the builder is not a write, and the work is on this
          device. Its Save is what needs a connection. */}
      {unsaved && !reordering && (
        <Card as="section" size="dense" className="routine-draft-card" aria-label="Unsaved routine">
          <div className="routine-draft-text">
            <div className="routine-draft-label">Unsaved changes</div>
            <div className="routine-draft-name">{unsavedTitle}</div>
          </div>
          <div className="routine-draft-actions">
            <Button variant="ghost" size="sm" onClick={discardUnsaved}>
              Discard
            </Button>
            <Button size="sm" onClick={() => navigate(builderPath(unsaved.routineId))} aria-label={`Continue: ${unsavedTitle}`}>
              Continue
            </Button>
          </div>
        </Card>
      )}

      {loading && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-3)' }}>
          {Array.from({ length: 3 }).map((_, i) => (
            <Card key={i}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 }}>
                <Skeleton width={140} height={16} />
                <div style={{ display: 'flex', gap: 14 }}>
                  <Skeleton width={28} height={13} />
                  <Skeleton width={44} height={13} />
                </div>
              </div>
              <Skeleton width={200} height={13} style={{ marginBottom: 14 }} />
              <Skeleton width={144} height={41} radius={10} />
            </Card>
          ))}
        </div>
      )}

      {!loading && unavailable && (
        <EmptyState
          icon={IconClipboardList}
          title="Routines need a connection the first time."
          body="You can still log any exercise from the Log tab."
        />
      )}

      {!loading && !unavailable && routines.length === 0 && !unsaved && (
        <EmptyState
          icon={IconClipboardList}
          title="No routines yet."
          body="Build one from your exercise library, then starting a workout is one tap."
        />
      )}

      {/* Zero-sized and always mounted, per RefreshIndicator's pattern -- a screen reader only
          announces changes WITHIN an existing live region, so this can't be mounted on demand. */}
      <div aria-live="polite" className="sr-only">
        {liveMessage}
      </div>

      {!loading && reordering && (
        <DndContext
          sensors={sensors}
          collisionDetection={closestCenter}
          accessibility={dndAccessibility}
          onDragStart={(event) => setActiveId(event.active.id)}
          onDragEnd={handleDragEnd}
          onDragCancel={() => setActiveId(null)}
        >
          <SortableContext items={rows.map((r) => r.id)} strategy={verticalListSortingStrategy}>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {rows.map((r, idx) => (
                <SortableRoutineRow
                  key={r.id}
                  routine={r}
                  index={idx}
                  total={rows.length}
                  onMoveByKey={moveRoutine}
                />
              ))}
            </div>
          </SortableContext>
          {/* Rendered through dnd-kit's own portal, above everything, so a row dragged near
              either edge is never clipped by an ancestor's overflow. */}
          <DragOverlay>
            {activeRoutine ? (
              <div style={{ ...reorderRowStyle, boxShadow: 'var(--shadow-4), var(--elevation-hairline)', cursor: 'grabbing' }}>
                <span style={gripIconWrapperStyle} aria-hidden="true">
                  <IconGripVertical />
                </span>
                <span style={reorderRowNameStyle}>{activeRoutine.name}</span>
                {activeRoutine.family === true && <FamilyTag />}
                {isTimedRoutine(activeRoutine) && <TimedTag />}
              </div>
            ) : null}
          </DragOverlay>
        </DndContext>
      )}

      {!loading && !reordering && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-3)' }}>
          {routines.map((r) => (
            <Card key={r.id}>
              <div className="routine-card-head">
                <div className="routine-card-name">
                  <div className="routine-card-title">
                    <span style={{ fontSize: 16, fontWeight: 700 }}>{r.name}</span>
                    {r.family === true && <FamilyTag />}
                    {isTimedRoutine(r) && <TimedTag />}
                  </div>
                  {/* Where this came from, when somebody else put it here. RoutineDto.assignedByName
                      is resolved server-side in one batched lookup; null is legitimate and means a
                      self-made routine OR an assigner whose login has since been removed, so it
                      renders as naming nobody rather than printing "null".
                      Without this a client has a program in their list with no idea who wrote it,
                      which is the difference between being coached and being handed a checklist. */}
                  {r.assignedByName && !r.family && (
                    <div style={{ fontSize: 'var(--text-sm)', color: 'var(--color-muted)', marginTop: 2 }}>
                      From {r.assignedByName}
                    </div>
                  )}
                  {/* A family routine names who manages it (RoutineDto.managedByName; null names nobody). */}
                  {r.family && r.managedByName && (
                    <div style={{ fontSize: 'var(--text-sm)', color: 'var(--color-muted)', marginTop: 2 }}>
                      Managed by {r.managedByName}
                    </div>
                  )}
                </div>
                <div className="routine-card-actions">
                  {/* Copy reads this person's routine and writes it to whoever is picked in the
                      modal. The server guards both ends -- source is requireVisiblePerson, every
                      target is requireWritablePerson -- so a member could legitimately copy a
                      sibling's routine to THEMSELVES. That is a real use ("give me your program"),
                      so this stays open, and the target list is what constrains it. */}
                  {/* Offered with one person too: Copy to... lists you as well, which is how you
                      make a variation of a routine without rebuilding it. */}
                  <OfflineDisabledWrap message="Copying a routine needs a connection.">
                    <button onClick={() => setCopyRoutine(r)} style={editLinkStyle}>
                      Copy to&hellip;
                    </button>
                  </OfflineDisabledWrap>
                  {/* RoutineDto.editable is the server's own answer to "may this login change it" (a
                      family routine somebody else manages answers no; absent, from an older cache,
                      reads as yes and the server still refuses). Not editable: on a timed routine the person
                      may still set their own targets (routineDraft.js#showsTargets); otherwise the
                      card's step names, Start, Copy to... and the report are all there is, and
                      Delete is never offered. */}
                  {r.editable !== false ? (
                    <OfflineDisabledWrap message="Editing a routine needs a connection.">
                      <ReadOnlyWrap personId={activePersonId}>
                        <button onClick={() => openBuilder(r.id)} style={editLinkStyle}>
                          Edit
                        </button>
                      </ReadOnlyWrap>
                    </OfflineDisabledWrap>
                  ) : (
                    familyAccess &&
                    showsTargets(r) && (
                      <OfflineDisabledWrap message="Setting targets needs a connection.">
                        <ReadOnlyWrap personId={activePersonId}>
                          <button onClick={() => openBuilder(r.id)} style={editLinkStyle}>
                            Set targets
                          </button>
                        </ReadOnlyWrap>
                      </OfflineDisabledWrap>
                    )
                  )}
                  {r.editable !== false && (
                    <OfflineDisabledWrap message="Deleting a routine needs a connection.">
                      <ReadOnlyWrap personId={activePersonId}>
                        <button
                          onClick={() => openConfirm("This routine will be permanently deleted. This can't be undone.", () => handleDelete(r), { title: `Delete "${r.name}"?` })}
                          style={deleteLinkStyle}
                        >
                          Delete
                        </button>
                      </ReadOnlyWrap>
                    </OfflineDisabledWrap>
                  )}
                </div>
              </div>
              <div style={{ fontSize: 13, color: 'var(--color-muted)', marginBottom: 'var(--space-2)' }}>
                {/* A timed routine's length and rounds lead the line ("About 52 min · 3 rounds"), from
                    the same rules as the builder's header (timedSteps.js#routineTotal, #roundsLabel). */}
                {isTimedRoutine(r) && timedLead(r)}
                {r.exercises.map((e) => e.exerciseName).join(', ')}
              </div>
              {/* How often it has been done (phase 1d), and the way into its report. A read, so it
                  is never gated: offline the report shows what this device last read. */}
              <div className="routine-row-runs">
                <span>
                  {timesDoneLabel(r.timesDone)
                    ? `${timesDoneLabel(r.timesDone)} · last ${formatDate(r.lastDoneAt)}`
                    : 'Not done yet'}
                </span>
                <button
                  type="button"
                  className="pressable"
                  onClick={() => navigate(routineReportPath(r.id))}
                  style={{ ...editLinkStyle, whiteSpace: 'nowrap' }}
                >
                  See report
                </button>
              </div>
              {/* The routine this phone's player holds (started here, or joined on this phone): the
                  way back to it, in place of Join and Start, which could only re-enter it or refuse
                  (Duet, Dec 16: "Dad is doing this now · Join" and Start routine on a routine Max
                  was already following). */}
              {inPlayer(r) ? (
                <InPlayerRow routineName={r.name} reviewing={timedPlay.inReview} onOpen={timedPlay.openPlayer} />
              ) : (
                <>
                  {joinableByRoutine.has(String(r.id)) && (
                    <JoinRow group={joinableByRoutine.get(String(r.id))} personId={activePersonId} />
                  )}
                  {/* Starting a routine puts the app into logging mode for THIS person, so it is the
                      front door to a write rather than a read. */}
                  <ReadOnlyWrap personId={activePersonId}>
                    <button onClick={() => handleStart(r)} style={startButtonStyle}>
                      Start routine
                    </button>
                  </ReadOnlyWrap>
                </>
              )}
            </Card>
          ))}
        </div>
      )}

      {copyRoutine && (
        <CopyRoutineModal routine={copyRoutine} personId={activePersonId} onClose={() => setCopyRoutine(null)} />
      )}
      {whoSheet}
    </div>
  );
}

// Hoisted rather than a literal at the useSensor call: useSensor keys its memoization off this
// object's IDENTITY, so a fresh literal every render rebuilds the sensor and with it tears down
// and reattaches dnd-kit's document-level pointer listeners. Same reasoning as RoutineBuilder.
const POINTER_SENSOR_OPTIONS = { activationConstraint: { distance: 4 } };

// What to call a draft on its card and in "Discard changes?": what was typed, else the routine's
// saved name; null for a new routine with no name yet.
function draftName(draft, routines) {
  const typed = draft.name.trim();
  if (typed) return typed;
  const saved = draft.routineId == null ? null : routines.find((r) => r.id === draft.routineId);
  return saved?.name || null;
}

// dnd-kit's default instructions describe ITS OWN keyboard sensor's pick-up/move/drop model, and
// that sensor is deliberately not registered here -- so the default text would describe a
// space-bar interaction that doesn't exist.
const screenReaderInstructions = {
  draggable:
    'To reorder this routine, press and drag its grip handle with a mouse or touch. Or, with the handle focused, press the up or down arrow key to move it one position at a time.',
};
const dndAccessibility = { screenReaderInstructions };

// `setNodeRef`/`transform`/`transition` position the whole row as dnd-kit reorders the list;
// `attributes`/`listeners` (the drag activators) go on the HANDLE alone via setActivatorNodeRef.
// That separation is what lets a distance-4 PointerSensor coexist with page scrolling -- this is
// a full scrolling tab, not a modal, so a row-wide activator would fight every scroll gesture.
function SortableRoutineRow({ routine, index, total, onMoveByKey }) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({
    id: routine.id,
  });
  // The x component is dropped -- this list only ever reorders vertically, and a slightly
  // diagonal drag shouldn't nudge the row sideways too.
  const style = {
    ...reorderRowStyle,
    transform: CSS.Transform.toString(transform ? { ...transform, x: 0 } : transform),
    transition,
    opacity: isDragging ? 0.4 : 1,
  };
  const position = `${routine.name} (${index + 1} of ${total})`;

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
      <span style={reorderRowNameStyle}>{routine.name}</span>
      {routine.family === true && <FamilyTag />}
      {isTimedRoutine(routine) && <TimedTag />}
    </div>
  );
}

// "Dad is doing this now · Join": the same follow page an invitation opens, as the person on screen.
function JoinRow({ group, personId }) {
  const navigate = useNavigate();
  const who = group.starterName ?? 'Someone';
  return (
    <div className="routine-join">
      <span>{who} is doing this now</span>
      <ReadOnlyWrap personId={personId}>
        <Button
          variant="secondary"
          size="sm"
          onClick={() => navigate(followPath(group.groupKey, personId))}
          aria-label={`Join ${who} on their phone`}
        >
          Join
        </Button>
      </ReadOnlyWrap>
    </div>
  );
}

// The routine already in this phone's player: say so, and open it. Not a write, so not gated.
function InPlayerRow({ routineName, reviewing, onOpen }) {
  return (
    <div className="routine-join">
      <span>{reviewing ? 'Waiting for your review' : 'You’re doing this now'}</span>
      <Button variant="secondary" size="sm" onClick={onOpen} aria-label={`Open ${routineName} in the player`}>
        {reviewing ? 'Review' : 'Open'}
      </Button>
    </div>
  );
}

// Marks a family routine in the list, on the card and on its reorder row (Nate, Dec 6: "denote the
// family routines in that list"). Text, not only a colour or icon, so it is read out and never
// relies on colour alone. The word "Family" is in no button's accessible name on this tab, so the
// tag can't collide with a Playwright getByRole name match. "Group" on Pro: a trainer's clients are
// not a family (Nate, Dec 13; AccountVocab's `group`).
function FamilyTag() {
  const { account } = useAuth();
  return <span className="routine-tag">{capitalize(accountVocab(account?.vocab).group)}</span>;
}

// A timed routine (phase 3), the same way. "Timed" is in no button's accessible name here either.
function TimedTag() {
  return <span className="routine-tag">Timed</span>;
}

// The top-of-tab action row, --space-6 above the list like History's and PRs' controls blocks
// (design-system.md's "Vertical rhythm"). Never empty: outside reorder mode "New routine" is
// always in it, and reorder mode only opens with two or more routines, which is what shows "Done".
// Wraps: at 320px "New routine" and "Reorder routines" don't fit side by side, and the page scrolled
// sideways (Duet, Dec 13). Each then takes the full width, like History's pair.
const actionRowStyle = { display: 'flex', flexWrap: 'wrap', gap: 'var(--space-3)', marginBottom: 'var(--space-6)' };

const actionButtonStyle = { flex: 1 };

const reorderRowStyle = {
  display: 'flex',
  alignItems: 'center',
  gap: 4,
  padding: '6px 6px 6px 10px',
  borderRadius: 'var(--radius-md)',
  border: '1px solid var(--color-border)',
  background: 'var(--color-surface)',
};

const reorderRowNameStyle = { fontSize: 15, fontWeight: 600, flex: 1, minWidth: 0 };

// Matches the 40x40 footprint of the IconButton the DragOverlay clone stands in for, so the
// "lifted" row is the same size as the one it was picked up from.
const gripIconWrapperStyle = {
  display: 'inline-flex',
  alignItems: 'center',
  justifyContent: 'center',
  width: 40,
  height: 40,
  flexShrink: 0,
  color: 'var(--color-muted)',
};

const editLinkStyle = { background: 'none', border: 'none', color: 'var(--color-accent-text)', fontSize: 13, fontWeight: 600, cursor: 'pointer' };
const deleteLinkStyle = { background: 'none', border: 'none', color: 'var(--color-danger)', fontSize: 13, fontWeight: 600, cursor: 'pointer' };

const startButtonStyle = {
  padding: '12px 20px',
  background: 'var(--color-accent)',
  color: '#fff',
  border: 'none',
  borderRadius: 'var(--radius-md)',
  fontSize: 14,
  fontWeight: 700,
  cursor: 'pointer',
};
