import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { DndContext, DragOverlay, PointerSensor, closestCenter, useSensor, useSensors } from '@dnd-kit/core';
import { SortableContext, arrayMove, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { useAppState } from '../../context/AppStateContext';
import { useUI } from '../../context/UIContext';
import { useAuth } from '../../context/AuthContext';
import { EARLY_ACCESS, hasEarlyAccess } from '../../utils/earlyAccess';
import { useRoutines } from '../../hooks/useRoutines';
import { usePrograms } from '../../hooks/usePrograms';
import ProgramsSection from '../programs/ProgramsSection';
import { MenuRow } from '../programs/ProgramSheets';
import { programBuilderPath } from '../programs/programRoutes';
import { useOpenProgramBuilder } from '../programs/useOpenProgramBuilder';
import Modal from '../shared/Modal';
import SectionLabel from '../shared/SectionLabel';
import { useGatedMutation } from '../../hooks/useGatedMutation';
import { removeRoutine, reorderRoutines } from '../../api/routines';
import { stopSharingRoutine } from '../../api/shared';
import ShareSheet from './ShareSheet';
import ExploreSection from './ExploreSection';
import { useJoinableGroups } from './useJoinableGroups';
import JoinRow from './JoinRow';
import CopyRoutineModal from './CopyRoutineModal';
import { isTimedRoutine } from '../../utils/timedSteps';
import { builderPath, routineReportPath, sharedRoutinePath } from './routineRoutes';
import { ROUTINE_SORTS, filterRoutines, routineSortLabel, sortRoutines } from '../../utils/routineCard';
import { useGallery } from '../../hooks/useGallery';
import SegmentedToggle from '../shared/SegmentedToggle';
import { useExercises } from '../../hooks/useExercises';
import { exerciseImageSrc } from '../../utils/exerciseImage';
import RoutineCard from './RoutineCard';
import RoutineMenuSheet from './RoutineMenuSheet';
import { useOpenBuilder } from './useOpenBuilder';
import { useOpenRoutinePage } from './routinePageNav';
import { useRestoreListScroll } from '../../hooks/useListScroll';
import Skeleton from '../shared/Skeleton';
import RefreshIndicator from '../shared/RefreshIndicator';
import OfflineDataNotice from '../shared/OfflineDataNotice';
import OfflineDisabledWrap from '../shared/OfflineDisabledWrap';
import ReadOnlyWrap from '../shared/ReadOnlyWrap';
import EmptyState from '../shared/EmptyState';
import Card from '../shared/Card';
import Button from '../shared/Button';
import IconButton from '../shared/IconButton';
import { POINTER_SENSOR_OPTIONS, dragInstructions } from '../shared/dragRows';
import SearchInput from '../shared/SearchInput';
import SortSheet, { SortButton } from '../shared/SortControl';
import { useMediaQuery } from '../../hooks/useMediaQuery';
import { IconArrowUpDown, IconClipboardList, IconGripVertical, IconPlus } from '../shared/icons';
import { TOUR_ANCHORS, TOUR_STEPS } from '../onboarding/tourSteps';
import CoverSheet from '../covers/CoverSheet';
import { RoutineExploreCard } from './ExploreCard';
import SiriTip from './SiriTip';
import { useRoutineStart } from './useRoutineStart';
import { useTimedPlay } from '../../context/TimedPlayContext';
import { useAccountAccess } from '../../hooks/useAccountAccess';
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
// a card already carries Start and its ⋯ menu, and a handle per card on a phone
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
//
// The cards themselves are RoutineCard (the routines list hand-off, phase 1): tapping one opens the
// routine's page, Start starts it, and Copy to... / Edit / View progress / Delete live in its ⋯
// (RoutineMenuSheet). Above them: search (which also matches the tag words and a trainer's name, since
// Duet loop 5's N6 took the filter chips away) and the sort menu (Your order, Recently done, Name A–Z,
// and Reorder routines, which opens the mode below).
//
// "My routines | Explore" (Duet loop 5, N7) switches between the person's list and Huddle's gallery.
// It shows only while the gallery has a routine; someone with no routines of their own opens on
// Explore, anyone with one on My routines. A list never held on this device (unavailable) is not "no
// routines": it opens on My routines, which says it needs a connection.
export default function RoutinesTab() {
  const navigate = useNavigate();
  const { activePersonId, clearRoutineDraft, routineDraft, routineSort, setRoutineSort } = useAppState();
  // Start routine, and "Who's doing this?" for a family routine (phase 2b).
  const { startRoutine: handleStart, whoSheet } = useRoutineStart({ goToLogWhenEmpty: true });
  const { openConfirm, showToast, tour } = useUI();
  // Where the focus goes after a delete: the deleted card's buttons are gone, and a focus left on
  // nothing falls to <body> (1.5 test pass). "New routine" is the one control always on the list.
  const newRoutineRef = useRef(null);
  const { routines, loading, unavailable, isFetching, fetchedAfterMount, refetch, updatedAt } = useRoutines(activePersonId);
  const { exercises: catalog } = useExercises();
  // The catalog row carries the drawing's key; a routine step carries only the exercise's id and name.
  const exerciseById = useMemo(() => new Map((catalog ?? []).map((e) => [e.id, e])), [catalog]);
  const { openBuilder, unsaved, unsavedName, discardMessage } = useOpenBuilder(routines);
  const openPage = useOpenRoutinePage('routines');
  const [copyRoutine, setCopyRoutine] = useState(null); // null = closed, object = routine being copied
  const [menuRoutine, setMenuRoutine] = useState(null); // the card whose ⋯ is open
  const [shareFor, setShareFor] = useState(null); // the routine whose share sheet is open
  const [coverFor, setCoverFor] = useState(null);
  const [sortOpen, setSortOpen] = useState(false);
  const [query, setQuery] = useState('');
  // 'mine' | 'explore': the person's choice, or the landing decided below; null = not decided yet.
  const [view, setView] = useState(null);
  const gallery = useGallery();
  // Under 375px "Search 15 routines" no longer fits beside the two buttons, and a hint cut to "Search
  // 15 rou" reads as broken; the plain word does (Duet loop 4 round 2).
  const narrow = useMediaQuery('(max-width: 374px)');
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
  const { canWritePerson } = useAccountAccess();
  const { programs, active: activeProgram, allowed: programsOn } = usePrograms(activePersonId);
  const { openProgramBuilder, discardUnsavedProgram, unsavedProgram, unsavedProgramName } = useOpenProgramBuilder(programs);
  const [makingNew, setMakingNew] = useState(false); // "Make something new": a routine, or a program
  const familyAccess = hasEarlyAccess(account, EARLY_ACCESS.FAMILY_ROUTINES);
  const familyWord = capitalize(accountVocab(account?.vocab).group);

  // Family routines running right now on someone else's phone, joinable on this one (useJoinableGroups).
  const joinableByRoutine = useJoinableGroups({ enabled: familyAccess, personId: activePersonId });
  // The routine in this phone's player, playing or waiting for its review (one run per device), for
  // the person on screen when they are in it.
  const timedPlay = useTimedPlay();
  const inPlayer = (routine) =>
    timedPlay.run != null && String(timedPlay.run.routineId) === String(routine.id) && timedPlay.includes(activePersonId);

  // One list, in this person's own order, family routines wherever they put them (phase 2a, Nate,
  // Dec 6: a Family tag on the card rather than a Family group). The server keeps each person's place
  // for a family routine somebody else made (routine_list_positions, V140), so reordering arranges
  // the whole list and moves nothing for anyone else. The sort menu only changes how THIS device
  // shows it (per person, PERSON_DEFAULTS.routineSort).
  const reordering = draftOrder !== null;
  const rows = reordering ? draftOrder : routines;
  const shown = filterRoutines(sortRoutines(routines, routineSort), { query, familyWord, exerciseOf: (id) => exerciseById.get(id) });
  const filtering = query.trim() !== '';
  const hasExplore = gallery.routines.length > 0 || gallery.programs?.length > 0;
  const noneOfTheirOwn = !loading && !unavailable && routines.length === 0;
  const showsPrograms = programs.length > 0 && !reordering && !filtering;
  // The landing (N7): someone with none of their own opens on Explore. A routine waiting in the
  // builder is theirs too: Cancel keeps it for the Unsaved changes card here (N20). The landing is
  // HELD so the screen never swaps under a tap. With no gallery on the device yet (it is warmed at
  // boot, so usually it is) there is no switch and nothing to choose: My routines is held at once,
  // even while their list is still loading (New routine is already on screen then), and the
  // gallery arriving adds the switch without moving them. With one, it is held once their
  // routines have settled (nothing in flight): back from saving a first routine, the list held is
  // the empty one from before the save until its refetch lands, and holding that would keep them
  // on Explore beside their new routine. Explore also waits for the server's own answer: while the
  // app starts, the list is the copy restored from the device (or not restored yet), nothing is in
  // flight, and an empty one held somebody with a routine on Explore (Dec 2026). Offline that answer
  // never comes, and Explore shows without being held. A person switch clears it (the effect below).
  const landing = hasExplore && noneOfTheirOwn && programs.length === 0 && !unsaved && !unsavedProgram ? 'explore' : 'mine';
  const settled = !loading && !isFetching && (landing === 'mine' || fetchedAfterMount);
  if (view === null && (!hasExplore || settled)) setView(landing);
  // The tour's "New routine" step spotlights the button, which is My routines' (N7 landed a new
  // person on Explore, where the step pointed at nothing). It doesn't hold the view: Explore is
  // still where they land once the tour is done.
  const touringNewRoutine = TOUR_STEPS[tour?.stepIndex]?.anchor === TOUR_ANCHORS.NEW_ROUTINE;
  const showing = !hasExplore || reordering || touringNewRoutine ? 'mine' : (view ?? landing);
  const unsavedTitle = unsavedName ?? 'New routine';

  // Back from a routine's page comes back to the same place in the list.
  useRestoreListScroll(!loading && routines.length > 0);

  // The draft describes THIS person's routines, so switching people has to abandon it rather
  // than carry one person's arrangement onto another's list. RoutinesTab is not remounted on a
  // person switch (AppShell just navigates to that person's lastTab, which can be this one). The
  // search and the chip are this list's too.
  useEffect(() => {
    setDraftOrder(null);
    setActiveId(null);
    setLiveMessage('');
    setQuery('');
    setView(null);
    setMenuRoutine(null);
  }, [activePersonId]);

  function discardUnsaved() {
    openConfirm(discardMessage, clearRoutineDraft, {
      title: 'Discard changes?',
      confirmLabel: 'Discard',
    });
  }

  // Had no try/catch at all: a failed delete rejected into nothing, the card stayed on screen, and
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

  // Stop sharing from the ⋯ menu (the share sheet has its own): the link goes off at once, and a
  // second Share makes a new one.
  const handleStopSharing = run(
    async (routine) => {
      await stopSharingRoutine(activePersonId, routine.id);
      refetch();
      showToast('Link turned off');
    },
    {
      offlineMessage: 'Stopping sharing needs a connection.',
      errorMessage: "Couldn't stop sharing. Try again.",
      showServerMessage: true,
    },
  );

  function confirmDelete(routine) {
    openConfirm("This routine will be permanently deleted. This can't be undone.", () => handleDelete(routine), {
      title: `Delete "${routine.name}"?`,
    });
  }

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

  // Reorder arranges the person's OWN order, so it shows that order, and leaves the list sorted by it:
  // arranging a list shown A to Z would change nothing on screen.
  function startReordering() {
    setSortOpen(false);
    setRoutineSort('own');
    setQuery('');
    setDraftOrder(routines);
  }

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
  const mine = showing === 'mine';
  const hasList = mine && !loading && !unavailable && routines.length > 0;
  // Nothing yet: the empty state carries "New routine" itself (the hand-off), so the top row steps
  // aside. One button either way: e2e and the tour find it by its name and anchor.
  const empty = mine && noneOfTheirOwn && !unsaved;

  // `compact`: the round orange + at the end of the search row (Duet loop 4), named "New routine"
  // exactly as the full button is, so e2e and the tour find it either way.
  // `filled`: the empty state's one button is the screen's primary (Duet loop 5, N21).
  const newRoutineButton = (style, { compact = false, filled = false } = {}) => (
    <OfflineDisabledWrap explain message="Creating a routine needs a connection.">
      <ReadOnlyWrap personId={activePersonId}>
        <Button
          ref={newRoutineRef}
          onClick={() => (programsOn ? setMakingNew(true) : openBuilder(null))}
          data-tour-anchor={TOUR_ANCHORS.NEW_ROUTINE}
          style={style}
          variant={compact || filled ? 'primary' : undefined}
          className={compact ? 'routines-new' : undefined}
          aria-label={compact ? 'New routine' : undefined}
        >
          <IconPlus size={compact ? 22 : 16} />
          {!compact && 'New routine'}
        </Button>
      </ReadOnlyWrap>
    </OfflineDisabledWrap>
  );

  return (
    <div>
      {/* ReadOnlyWrap nests INSIDE OfflineDisabledWrap throughout this file, so the read-only
          message wins when both apply. See ReadOnlyWrap's header.

          "New routine" has the top row to itself; in reorder mode "Done" takes it as the only
          primary on screen. Reorder routines moved into the sort menu (the hand-off). */}
      {/* With a list, New routine is the + in the search row; this row is then only reorder's Done. */}
      {hasExplore && !reordering && (
        <SegmentedToggle
          ariaLabel="Routines or Explore"
          fill
          className="routines-view-switch"
          value={showing}
          onChange={setView}
          options={[
            { label: 'My routines', value: 'mine' },
            { label: 'Explore', value: 'explore' },
          ]}
        />
      )}

      {mine && !empty && (reordering || !hasList) && (
        <div style={actionRowStyle}>
          {reordering ? (
            <Button variant="primary" onClick={handleDone} style={actionButtonStyle}>
              Done
            </Button>
          ) : (
            newRoutineButton(actionButtonStyle)
          )}
        </div>
      )}

      <RefreshIndicator show={isFetching && !loading} />
      <OfflineDataNotice updatedAt={updatedAt} />

      {/* Continue is NOT gated: going back to the builder is not a write, and the work is on this
          device. Its Save is what needs a connection. */}
      {mine && unsaved && !reordering && (
        <UnsavedCard
          label="Unsaved routine"
          title={unsavedTitle}
          onDiscard={discardUnsaved}
          onContinue={() => navigate(builderPath(unsaved.routineId))}
        />
      )}
      {mine && unsavedProgram && !reordering && (
        <UnsavedCard
          label="Unsaved program"
          title={unsavedProgramName ?? 'New program'}
          onDiscard={() => discardUnsavedProgram()}
          onContinue={() => navigate(programBuilderPath(unsavedProgram.programId))}
        />
      )}

      {/* Explore (Duet loop 2, A): Huddle's own routines, the switch's second view (N7). */}
      {!mine && <ExploreSection owned={routines} ownedPrograms={programs} />}

      {mine && showsPrograms && (
        <>
          <ProgramsSection programs={programs} active={activeProgram} />
          <SectionLabel className="routines-heading">Routines</SectionLabel>
        </>
      )}

      {hasList && !reordering && (
        <div className="routines-controls">
          <div className="routines-search-row tool-row">
            <SearchInput
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onClear={() => setQuery('')}
              placeholder={narrow ? 'Search' : `Search ${countText(routines.length)}`}
              aria-label="Search routines"
              enterKeyHint="search"
            />
            {/* Icon only (Duet round 1: as text it cut the search hint to "Search 15 rou" at 390px);
                the sort it names is in its name, and checked in its menu (N6: no label beside it). */}
            <SortButton label={routineSortLabel(routineSort)} onClick={() => setSortOpen(true)} />
            {newRoutineButton(undefined, { compact: true })}
          </div>
          {/* The count is in the search hint; "3 of 14" only while a search narrows it. The
              live region stays mounted, empty when idle, so a screen reader hears each change. */}
          <div className="routines-count" aria-live="polite">
            {filtering ? `${shown.length} of ${routines.length}` : ''}
          </div>
        </div>
      )}

      {/* What to tell Siri, on an iPhone or iPad that can start routines by voice; nothing anywhere
          else. Under the search row, and out of the way of a search. */}
      {hasList && !reordering && !filtering && canWritePerson(activePersonId) && (
        <SiriTip routineName={routines[0].name} />
      )}

      {mine && loading && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-3)' }}>
          {Array.from({ length: 3 }).map((_, i) => (
            <Card key={i} className="routine-card routine-card--skeleton">
              <Skeleton width={160} height={18} style={{ marginBottom: 8 }} />
              <Skeleton width={120} height={13} style={{ marginBottom: 12 }} />
              <div style={{ display: 'flex', gap: 5, marginBottom: 12 }}>
                {Array.from({ length: 4 }).map((__, j) => (
                  <Skeleton key={j} width={44} height={44} radius={8} />
                ))}
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <Skeleton width={130} height={13} />
                <Skeleton width={84} height={36} radius={999} />
              </div>
            </Card>
          ))}
        </div>
      )}

      {mine && !loading && unavailable && (
        <EmptyState
          icon={IconClipboardList}
          title="Routines need a connection the first time."
          body="You can still log any exercise from the Log tab."
        />
      )}

      {/* The hand-off's empty state: three drawings fanned out, a heading, one line, New routine. */}
      {empty && (
        <div className="empty-state routines-empty">
          <div className="routines-empty-fan" aria-hidden="true">
            {EMPTY_FAN.map((imageKey) => (
              <img key={imageKey} src={exerciseImageSrc({ imageKey })} alt="" width={62} height={62} decoding="async" />
            ))}
          </div>
          <div className="empty-state-title routines-empty-title">No routines yet.</div>
          {newRoutineButton(undefined, { filled: true })}
        </div>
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

      {hasList && !reordering && shown.length === 0 && (
        <p className="routines-no-match">No routines match.</p>
      )}

      {hasList && !reordering && (
        <div className="routines-list">
          {shown.map((r) => (
            <RoutineCard
              key={r.id}
              routine={r}
              personId={activePersonId}
              exerciseById={exerciseById}
              onOpen={() => openPage(r.id)}
              onStart={inPlayer(r) ? null : () => handleStart(r)}
              onMenu={() => setMenuRoutine(r)}
              showUpdate
            >
              {/* The routine this phone's player holds (started here, or joined on this phone): the
                  way back to it, in place of Join, which could only re-enter it (Duet, Dec 16).
                  Kept on the card above the last line (decided, loop 1). */}
              {inPlayer(r) ? (
                <InPlayerRow routineName={r.name} reviewing={timedPlay.inReview} onOpen={timedPlay.openPlayer} />
              ) : joinableByRoutine.has(String(r.id)) ? (
                <JoinRow group={joinableByRoutine.get(String(r.id))} personId={activePersonId} />
              ) : null}
            </RoutineCard>
          ))}
        </div>
      )}

      {makingNew && (
        <Modal title="Make something new" onClose={() => setMakingNew(false)} align="bottom" width={480}>
          <div className="routine-menu" role="group" aria-label="Make something new">
            <MenuRow
              label="Routine"
              hint="One workout, ready to start."
              onClick={() => {
                setMakingNew(false);
                openBuilder(null);
              }}
            />
            <MenuRow
              label="Program"
              hint="Routines in order, over a few weeks."
              onClick={() => {
                setMakingNew(false);
                openProgramBuilder(null);
              }}
            />
          </div>
        </Modal>
      )}

      {sortOpen && (
        <SortSheet
          title="Sort routines"
          options={ROUTINE_SORTS}
          value={routineSort}
          onChange={setRoutineSort}
          onClose={() => setSortOpen(false)}
        >
          {/* One routine can't be reordered, so the item only earns its place at two or more.
              "Reorder routines", not "Reorder": every grip handle is labelled "Reorder: <name>",
              and Playwright matches accessible names by substring. */}
          {routines.length > 1 && (
            <OfflineDisabledWrap message="Reordering routines needs a connection.">
              <ReadOnlyWrap personId={activePersonId}>
                <ReorderItem onClick={startReordering} />
              </ReadOnlyWrap>
            </OfflineDisabledWrap>
          )}
        </SortSheet>
      )}

      {menuRoutine && (
        <RoutineMenuSheet
          routine={menuRoutine}
          personId={activePersonId}
          familyAccess={familyAccess}
          onClose={() => setMenuRoutine(null)}
          onCopy={setCopyRoutine}
          onEdit={(r) => openBuilder(r.id)}
          onReport={(r) => navigate(routineReportPath(r.id))}
          onDelete={confirmDelete}
          onSeeOriginal={(r) => navigate(sharedRoutinePath(r.sourceShareCode))}
          onShare={setShareFor}
          onStopSharing={handleStopSharing}
          onCover={setCoverFor}
        />
      )}
      {coverFor && (
        <CoverSheet
          kind="routines"
          id={coverFor.id}
          personId={activePersonId}
          cover={coverFor.cover}
          card={(photo) => <RoutineExploreCard routine={coverFor} exerciseById={exerciseById} photo={photo} />}
          onClose={() => setCoverFor(null)}
        />
      )}
      {shareFor && (
        <ShareSheet
          routine={shareFor}
          personId={activePersonId}
          onClose={(how) => {
            setShareFor(null);
            if (how === 'stopped') showToast('Link turned off');
          }}
        />
      )}
      {copyRoutine && (
        <CopyRoutineModal routine={copyRoutine} personId={activePersonId} onClose={() => setCopyRoutine(null)} />
      )}
      {whoSheet}
    </div>
  );
}

function countText(n) {
  return n === 1 ? '1 routine' : `${n} routines`;
}

// The sort sheet's last item, set apart. Disabled offline (and for a read-only login) by its wrappers,
// and then it says why under its label.
function ReorderItem({ onClick, disabled, title, style }) {
  return (
    <button
      type="button"
      className="routine-menu-item routine-menu-item--separated pressable"
      onClick={onClick}
      disabled={disabled}
      style={style}
    >
      <span>
        <IconArrowUpDown size={16} /> Reorder routines
      </span>
      {disabled && title && <small>{title}</small>}
    </button>
  );
}

// Work left on a builder, one tap from where it was.
function UnsavedCard({ label, title, onDiscard, onContinue }) {
  return (
    <Card as="section" size="dense" className="routine-draft-card" aria-label={label}>
      <div className="routine-draft-text">
        <div className="routine-draft-label">Unsaved changes</div>
        <div className="routine-draft-name">{title}</div>
      </div>
      <div className="routine-draft-actions">
        <Button variant="ghost" size="sm" onClick={onDiscard}>
          Discard
        </Button>
        <Button size="sm" onClick={onContinue} aria-label={`Continue: ${title}`}>
          Continue
        </Button>
      </div>
    </Card>
  );
}

const dndAccessibility = dragInstructions('routine');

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

// The empty state's three drawings: library pictures every build ships.
const EMPTY_FAN = ['push-up', 'air-squat', 'plank'];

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
