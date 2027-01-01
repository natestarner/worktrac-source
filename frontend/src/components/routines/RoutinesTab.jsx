import { useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { DndContext, DragOverlay, PointerSensor, closestCenter, useSensor, useSensors } from '@dnd-kit/core';
import { SortableContext, arrayMove, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { useAppState } from '../../context/AppStateContext';
import { useUI } from '../../context/UIContext';
import { useAuth } from '../../context/AuthContext';
import { EARLY_ACCESS, hasEarlyAccess } from '../../utils/earlyAccess';
import { alsoInText } from '../../utils/programWords';
import { useRoutines } from '../../hooks/useRoutines';
import { usePrograms } from '../../hooks/usePrograms';
import ProgramsList from '../programs/ProgramsList';
import { programBuilderPath } from '../programs/programRoutes';
import { useOpenProgramBuilder } from '../programs/useOpenProgramBuilder';
import { useGatedMutation } from '../../hooks/useGatedMutation';
import { reorderRoutines } from '../../api/routines';
import ExploreSection from './ExploreSection';
import { useJoinableGroups } from './useJoinableGroups';
import JoinRow from './JoinRow';
import { isTimedRoutine } from '../../utils/timedSteps';
import { builderPath, builderState } from './routineRoutes';
import { ROUTINE_SORTS, filterRoutines, routineSortLabel, sortRoutines } from '../../utils/routineCard';
import { keepRoutinesView, readRoutinesViews } from '../../lib/routinesView';
import { useGallery } from '../../hooks/useGallery';
import SegmentedToggle from '../shared/SegmentedToggle';
import { useExercises } from '../../hooks/useExercises';
import { hideBroken } from '../../utils/missingPicture';
import { exerciseImageSrc } from '../../utils/exerciseImage';
import RoutineCard from './RoutineCard';
import { useOpenBuilder } from './useOpenBuilder';
import { useOpenRoutinePage } from './routinePageNav';
import { useRoutineMenu } from './useRoutineMenu';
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
// (useRoutineMenu, which the page has too). Above them: search (which also matches the tag words and a trainer's name, since
// Duet loop 5's N6 took the filter chips away) and the sort menu (Your order, Recently done, Name A–Z,
// and Reorder routines, which opens the mode below).
//
// "Routines | Programs | Explore": a tab each, built the same way, with a line that says what each is (Nate,
// 2026-12-30). It opens on Programs while a program is under way, otherwise on Routines, and on Explore for somebody
// with nothing of their own. A list never held on this device (unavailable) is not "no routines". What somebody picks
// is kept while Huddle stays open (lib/routinesView.js). Explore is there only while the gallery has something.
export default function RoutinesTab() {
  const navigate = useNavigate();
  const location = useLocation();
  const { activePersonId, clearRoutineDraft, routineSort, setRoutineSort } = useAppState();
  const { openConfirm, tour } = useUI();
  // Where the focus goes after a delete: the deleted card's buttons are gone, and a focus left on
  // nothing falls to <body> (1.5 test pass). "New routine" is the one control always on the list.
  const newRoutineRef = useRef(null);
  const { routines, everyRoutine, loading, unavailable, isFetching, fetchedAfterMount, refetch, updatedAt } = useRoutines(activePersonId);
  const { exercises: catalog } = useExercises();
  // The catalog row carries the drawing's key; a routine step carries only the exercise's id and name.
  const exerciseById = useMemo(() => new Map((catalog ?? []).map((e) => [e.id, e])), [catalog]);
  const { openBuilder, unsaved, unsavedName, discardMessage } = useOpenBuilder(routines);
  const openPage = useOpenRoutinePage('routines');
  const { openMenu, sheets } = useRoutineMenu({ openBuilder, exerciseById, from: 'routines', onDeleted: () => newRoutineRef.current?.focus() });
  const [sortOpen, setSortOpen] = useState(false);
  const [query, setQuery] = useState('');
  // 'mine' (routines) | 'programs' | 'explore'. `picked` is the choice of the person on screen, never of whoever was
  // before them; `view` is the landing decided below, null until it is.
  const [picks, setPicks] = useState(readRoutinesViews);
  const picked = picks[activePersonId] ?? null;
  const [view, setView] = useState(null);
  // Sent to Explore while this tab is already the one on screen (programs/ProgramFinish.jsx).
  useEffect(() => setPicks((held) => ({ ...held, ...readRoutinesViews() })), [location.key]);
  function pickView(next) {
    setPicks(keepRoutinesView(activePersonId, next));
    // Where the other view was scrolled to is not this one's place.
    const { listScrollY, ...rest } = location.state ?? {};
    if (listScrollY != null) navigate(`${location.pathname}${location.search}`, { replace: true, state: rest });
  }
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
  const {
    programs,
    active: activeProgram,
    allowed: programsOn,
    loading: programsLoading,
    unavailable: programsUnavailable,
    isFetching: programsFetching,
    updatedAt: programsUpdatedAt,
  } = usePrograms(activePersonId);
  const { openProgramBuilder, discardUnsavedProgram, unsavedProgram, unsavedProgramName } = useOpenProgramBuilder(programs);
  const familyAccess = hasEarlyAccess(account, EARLY_ACCESS.FAMILY_ROUTINES);
  const joinableByRoutine = useJoinableGroups({ enabled: familyAccess, personId: activePersonId });
  // Start routine, and "Who's doing this?" for a family routine (phase 2b).
  const { startRoutine: handleStart, resumeRoutine, isUnderWay, startsVersion, whoSheet } = useRoutineStart({ goToLogWhenEmpty: true, joinable: joinableByRoutine });
  const familyWord = capitalize(accountVocab(account?.vocab).group);

  // Family routines running right now on someone else's phone, joinable on this one (useJoinableGroups).
  // The routine in this phone's player, playing or waiting for its review (one run per device), for
  // the person on screen when they are in it.
  const timedPlay = useTimedPlay();
  const inPlayer = (routine) =>
    timedPlay.run != null && String(timedPlay.run.routineId) === String(routine.id) && timedPlay.includes(activePersonId);
  // What a card's tap goes back to: this routine, or its program's own copy, which its Start starts (2.7's end user test).
  const doingNow = (routine) =>
    [routine, ...everyRoutine.filter((c) => c.listedRoutineId === routine.id && startsVersion(routine, c))].find((r) => inPlayer(r) || isUnderWay(r));

  // One list, in this person's own order, family routines wherever they put them (phase 2a, Nate,
  // Dec 6: a Family tag on the card rather than a Family group). The server keeps each person's place
  // for a family routine somebody else made (routine_list_positions, V140), so reordering arranges
  // the whole list and moves nothing for anyone else. The sort menu only changes how THIS device
  // shows it (per person, PERSON_DEFAULTS.routineSort).
  const reordering = draftOrder !== null;
  const rows = reordering ? draftOrder : routines;
  const shown = filterRoutines(sortRoutines(routines, routineSort), { query, familyWord, exerciseOf: (id) => exerciseById.get(id) });
  const filtering = query.trim() !== '';
  // Refreshed on Explore, it is there from the first frame, before the gallery is read back.
  const exploreArriving = picked === 'explore' && gallery.arriving === true;
  const hasExplore = gallery.routines.length > 0 || gallery.programs?.length > 0 || exploreArriving;
  const noneOfTheirOwn = !loading && !unavailable && routines.length === 0;
  const noPrograms = !programsLoading && !programsUnavailable && programs.length === 0;
  // The landing: the program under way, then the list with something in it, then Explore (N7). Work waiting in a
  // builder counts as something: Cancel keeps it for the Unsaved changes card on its list (N20). The landing is
  // HELD so the screen never swaps under a tap. With no gallery on the device yet (it is warmed at boot, so usually
  // it is), Routines is held at once, even while the list is still loading (New routine is already on screen then),
  // and the gallery arriving adds Explore to the switch without moving them. Otherwise it is held once there is
  // something of theirs to show, or their routines have settled (nothing in flight): back from saving a first
  // routine, the list held is the empty one from before the save until its refetch lands, and holding that would keep
  // them on Explore beside their new routine. Explore also waits for the server's own answer: while the app starts,
  // the list is the copy restored from the device (or not restored yet), nothing is in flight, and an empty one held
  // somebody with a routine on Explore (Dec 2026). Offline that answer never comes, and Explore shows without being
  // held. A person switch clears it (the effect below).
  const something = activeProgram ? 'programs' : unsaved ? 'mine' : unsavedProgram ? 'programs' : routines.length > 0 ? 'mine' : null;
  const landing = something ?? (!noneOfTheirOwn ? 'mine' : programs.length > 0 ? 'programs' : hasExplore ? 'explore' : 'mine');
  const settled = something != null || (!loading && !isFetching && (landing !== 'explore' || fetchedAfterMount));
  if (view === null && !programsLoading && (!hasExplore || settled)) setView(landing);
  const views = [
    { label: 'Routines', value: 'mine' },
    programsOn && { label: 'Programs', value: 'programs' },
    hasExplore && { label: 'Explore', value: 'explore' },
  ].filter(Boolean);
  // The tour's routines step is about Explore, so it shows it to anyone, and holds nothing: after it they are where
  // they would have been. It points at the first row of cards; at the switch on a screen too short for the cards and
  // the tour's card both; at New routine with nothing on Explore.
  const short = useMediaQuery('(max-height: 629px)');
  const touring = TOUR_STEPS[tour?.stepIndex]?.anchor === TOUR_ANCHORS.ROUTINES;
  const wanted = reordering ? 'mine' : touring ? 'explore' : (picked ?? view ?? landing);
  const showing = views.some((v) => v.value === wanted) ? wanted : 'mine';
  const unsavedTitle = unsavedName ?? 'New routine';

  // Back from a routine's page comes back to the same place in the list.
  useRestoreListScroll({ mine: !loading && routines.length > 0, programs: programs.length > 0, explore: !exploreArriving }[showing]);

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
  }, [activePersonId]);

  function discardUnsaved() {
    openConfirm(discardMessage, clearRoutineDraft, {
      title: 'Discard changes?',
      confirmLabel: 'Discard',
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
  const onPrograms = showing === 'programs';
  const emptyPrograms = onPrograms && noPrograms && !unsavedProgram;

  // The + that makes what this view lists. `compact`: the round orange one at the end of the search row (Duet
  // loop 4), named exactly as the full button is, so e2e and the tour find it either way.
  // `filled`: the empty state's button is the screen's primary (Duet loop 5, N21).
  const noun = onPrograms ? 'program' : 'routine';
  const newButton = (style, { compact = false, filled = false } = {}) => (
    <OfflineDisabledWrap explain message={`Creating a ${noun} needs a connection.`}>
      <ReadOnlyWrap personId={activePersonId}>
        <Button
          ref={newRoutineRef}
          onClick={() => (onPrograms ? openProgramBuilder(null) : openBuilder(null))}
          data-tour-anchor={hasExplore || onPrograms ? undefined : TOUR_ANCHORS.ROUTINES}
          style={style}
          variant={compact || filled ? 'primary' : undefined}
          className={compact ? 'routines-new' : undefined}
          aria-label={compact ? `New ${noun}` : undefined}
        >
          <IconPlus size={compact ? 22 : 16} />
          {!compact && `New ${noun}`}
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
      {views.length > 1 && !reordering && (
        <SegmentedToggle
          ariaLabel="Show"
          fill
          className="routines-view-switch"
          data-tour-anchor={short ? TOUR_ANCHORS.ROUTINES : undefined}
          value={showing}
          onChange={pickView}
          options={views}
        />
      )}

      {/* What each is, for somebody who can't tell them apart. The empty list says it under its own heading. */}
      {programsOn && !reordering && ((mine && !empty) || (onPrograms && !emptyPrograms)) && (
        <p className="routines-what">{WHAT_IT_IS[showing]}</p>
      )}

      {((mine && !empty && (reordering || !hasList)) || (onPrograms && !emptyPrograms && programs.length === 0)) && (
        <div style={actionRowStyle}>
          {reordering ? (
            <Button variant="primary" onClick={handleDone} style={actionButtonStyle}>
              Done
            </Button>
          ) : (
            newButton(actionButtonStyle)
          )}
        </div>
      )}

      <RefreshIndicator show={onPrograms ? programsFetching && !programsLoading : isFetching && !loading} />
      <OfflineDataNotice updatedAt={onPrograms ? programsUpdatedAt : updatedAt} />

      {/* Continue is NOT gated: going back to the builder is not a write, and the work is on this
          device. Its Save is what needs a connection. */}
      {mine && unsaved && !reordering && (
        <UnsavedCard
          label="Unsaved routine"
          title={unsavedTitle}
          onDiscard={discardUnsaved}
          onContinue={() => navigate(builderPath(unsaved.routineId), { state: builderState(unsaved) })}
        />
      )}
      {onPrograms && unsavedProgram && (
        <UnsavedCard
          label="Unsaved program"
          title={unsavedProgramName ?? 'New program'}
          onDiscard={() => discardUnsavedProgram()}
          onContinue={() => navigate(programBuilderPath(unsavedProgram.programId))}
        />
      )}

      {/* Explore (Duet loop 2, A): Huddle's own routines, the switch's second view (N7). */}
      {showing === 'explore' && (
        <ExploreSection
          owned={routines}
          ownedPrograms={programs}
          tourAnchor={short ? undefined : TOUR_ANCHORS.ROUTINES}
        />
      )}

      {onPrograms && (
        <ProgramsList
          key={activePersonId}
          programs={programs}
          active={activeProgram}
          everyRoutine={everyRoutine}
          exerciseById={exerciseById}
          unavailable={programsUnavailable}
          narrow={narrow}
          newButton={newButton(undefined, { compact: true })}
          playing={inPlayer}
          joinableGroups={joinableByRoutine}
          personId={activePersonId}
          onStart={canWritePerson(activePersonId) ? handleStart : null}
          onOpenPlayer={timedPlay.openPlayer}
          isUnderWay={isUnderWay}
          onResume={resumeRoutine}
        />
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
            {newButton(undefined, { compact: true })}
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

      {((mine && loading) || (onPrograms && programsLoading)) && (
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

      {/* The hand-off's empty state: three drawings fanned out, a heading, what it is, and the two ways to get one. */}
      {(empty || emptyPrograms) && (
        <div className="empty-state routines-empty">
          <div className="routines-empty-fan" aria-hidden="true">
            {EMPTY_FAN.map((imageKey) => (
              <img key={imageKey} src={exerciseImageSrc({ imageKey })} alt="" width={62} height={62} decoding="async" onError={hideBroken} />
            ))}
          </div>
          <div className="empty-state-title routines-empty-title">{`No ${noun}s yet.`}</div>
          {programsOn && <p>{WHAT_IT_IS[showing]}</p>}
          <div className="routines-empty-actions">
            {newButton(undefined, { filled: true })}
            {hasExplore && <Button onClick={() => pickView('explore')}>{`Explore ${noun}s`}</Button>}
          </div>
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
              onStart={doingNow(r) ? null : () => handleStart(r)}
              onMenu={() => openMenu(r)}
              note={alsoInText(activeProgram, everyRoutine, r, (copy) => startsVersion(r, copy))}
              showUpdate
            >
              {/* The routine this phone's player holds (started here, or joined on this phone): the
                  way back to it, in place of Join, which could only re-enter it (Duet, Dec 16).
                  Kept on the card above the last line (decided, loop 1). */}
              {doingNow(r) && inPlayer(doingNow(r)) ? (
                <DoingNowRow label={`Open ${r.name} in the player`} reviewing={timedPlay.inReview} onOpen={timedPlay.openPlayer} />
              ) : doingNow(r) ? (
                <DoingNowRow label={`Open ${r.name}`} onOpen={() => resumeRoutine(doingNow(r))} />
              ) : joinableByRoutine.has(String(r.id)) ? (
                <JoinRow group={joinableByRoutine.get(String(r.id))} personId={activePersonId} />
              ) : null}
            </RoutineCard>
          ))}
        </div>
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

      {sheets}
      {whoSheet}
    </div>
  );
}

const WHAT_IT_IS = {
  mine: 'A routine is one workout, ready to start.',
  programs: 'A program is a series of routines, week by week.',
};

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

// The routine already in this phone's player, or under way on Log: say so, and open it. Not a write, so not gated.
function DoingNowRow({ label, reviewing = false, onOpen }) {
  return (
    <div className="routine-join">
      <span>{reviewing ? 'Waiting for your review' : 'You’re doing this now'}</span>
      <Button variant="secondary" size="sm" onClick={onOpen} aria-label={label}>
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
