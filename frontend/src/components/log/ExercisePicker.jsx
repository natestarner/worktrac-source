import { useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import SectionLabel from '../shared/SectionLabel';
import Skeleton from '../shared/Skeleton';
import Button from '../shared/Button';
import EmptyState from '../shared/EmptyState';
import ExerciseSearchResults from '../shared/ExerciseSearchResults';
import ExerciseThumb from '../shared/ExerciseThumb';
import { ExercisePreviewSheet } from '../exercise/ExercisePreview';
import { IconChevronDown, IconChevronRight, IconClipboardList, IconDumbbell, IconPlus } from '../shared/icons';
import ScrollArrows from '../shared/ScrollArrows';
import { useChipRowOverflow } from '../../hooks/useChipRowOverflow';
import { useSideScroll } from '../../hooks/useSideScroll';
import { TOUR_ANCHORS } from '../onboarding/tourSteps';
import { startersFor } from './starterExercises';
import JoinRow from '../routines/JoinRow';
import RoutineCard from '../routines/RoutineCard';

const NO_GROUPS = new Map();
const NO_ROUTINES = [];

// How many routines the quick-start row offers (Duet loop 4): the first four in the person's own
// order, in a sideways row, then a last card for the rest (AllRoutinesCard). A row rather than a stack,
// so search and favorites are on the first screen. Five are all shown: a last card standing in for one
// routine would take the room that routine needs.
const ROUTINE_PREVIEW_COUNT = 4;
const REST_NAMES_COUNT = 3;

// Favorites are a two-column grid (Duet loop 4), bounded by rows like every list here: four rows,
// the last cell of which is "+ Add your own exercise", until "Show all N favorites".
const FAVORITE_ROWS = 4;
const FAVORITE_PREVIEW_COUNT = FAVORITE_ROWS * 2 - 1;

// The Log picker. By default it shows only this person's list -- the exercises they've
// favorited or logged a set for -- split into two headings: "Favorites" and "Previously
// Logged". The full catalog is behind the search, which is its own screen (ExerciseSearchScreen,
// opened from the field below). Favoriting itself happens on the exercise detail screen, so the
// pills here are plain (tap to open).
//
// A person with nothing on that list yet gets "Start with one of these" instead of an empty message: five
// library exercises as the same rows search uses, picture and preview button included, so the
// first tap is a movement they recognize. The preview shows muscles and the how-to video without
// choosing the exercise. Opening the row does not add it. Logging a set (or favoriting) puts it
// on their list, and this block goes away. The rows come from whatever catalog is already cached,
// so offline they show when the library is on the device and the old empty copy remains when it is not.
//
// Every list here is BOUNDED but never REORDERED, and the split matters. A picker list is read
// two ways: recognition ("get me to what's next") and retrieval ("where is Bulgarian Split
// Squat?"). Retrieval needs a position that is the same on every visit, which is why the
// alphabetical order the backend returns is preserved exactly and nothing is ranked by recency
// or frequency -- a list that re-sorts itself between visits cannot be learned. Bounding is the
// only lever applied, because it shortens the list without moving anything in it.
//
// Exercise groups are bounded by ROWS rather than by a count of items (see index.css's
// --picker-chip-rows): chips are variable-width, so a fixed item cap shows a wildly different
// amount of the list depending on how long someone's exercise names are, and a wider screen
// gets to show more items in the same nine rows for free.
export default function ExercisePicker({
  personExercises: heldExercises,
  routines,
  loading,
  onSelectExercise,
  onAddExercise,
  onStartRoutine,
  programNote,
  onOpenRoutine,
  onOpenSearch,
  hasActiveRoutine,
  unsavedRoutineId = null,
  catalog = [],
  catalogLoading = false,
  // Family routines running on someone else's phone that this person could join, by routine id
  // (useJoinableGroups). Each is offered above the list, by name.
  joinableGroups = NO_GROUPS,
  // The routines inside programs, which are on no list, to join.
  programRoutines = NO_ROUTINES,
  personId = null,
  // Their program's next workout (programs/ProgramNext.jsx), or null.
  programCard = null,
  // The routine that card starts, left out of the row below it: the same workout twice says nothing new (Nate,
  // 2026-12-28), and so is the one of theirs it is a copy of. That is still on the Routines tab, so the counts here
  // keep it.
  programRoutine = null,
  // The ready-made workouts are above (ReadyMadeShelf): one exercise is then the other way to begin.
  hasShelf = false,
}) {
  // Plain local state, not AppStateContext: LogTab mounts this component with
  // key={activePersonId}, so a person switch remounts it and these reset -- the same isolation
  // route useExerciseFilter takes on History/PRs. It also keeps "I expanded a list once" out of
  // the persisted schema, where it would be a PERSON_DEFAULTS migration for a preference that
  // shouldn't outlive the visit anyway. LogTab keeps this component mounted (hidden) while the
  // search screen is up, so an expanded list is still expanded after Cancel.
  const [expandedGroups, setExpandedGroups] = useState(() => new Set());
  const navigate = useNavigate();
  // "Preview exercise" on a starter, the same sheet search opens. Local: LogTab remounts this
  // picker on a person switch, and a preview never outlives the list it came from.
  const [preview, setPreview] = useState(null);

  // The chips' pictures: looked up on the catalog row by id (see ExerciseChip).
  const catalogById = useMemo(() => new Map(catalog.map((e) => [e.id, e])), [catalog]);

  // A private client's list also carries what only their routines have, so those steps can open
  // (PersonExerciseDto.onlyInRoutines). It is theirs to do, not on their list.
  const personExercises = heldExercises.filter((e) => !e.onlyInRoutines);
  // Default view: favorites first, then everything else the person has logged.
  const favorites = personExercises.filter((e) => e.isFavorite);
  const otherLogged = personExercises.filter((e) => !e.isFavorite);
  const otherGroup =
    otherLogged.length > 0 ? { id: 'other', name: 'Previously Logged', noun: 'exercises', items: otherLogged } : null;


  const rowRoutines = routines.filter((r) => r.id !== programRoutine?.id && r.id !== programRoutine?.listedRoutineId);
  // The program's next workout has its own Join, on its card above.
  const joinable = [...routines, ...programRoutines].filter((r) => joinableGroups.has(String(r.id)) && r.id !== programRoutine?.id);
  const showRoutineQuickStart = !hasActiveRoutine && (rowRoutines.length > 0 || joinable.length > 0);
  const hasList = personExercises.length > 0;
  // Resolved even while the catalog is still loading, so a cached library paints the rows on
  // the first frame instead of a skeleton that then swaps. An empty answer plus catalogLoading
  // is the only "we don't know yet" state.
  const starters = startersFor(personExercises, catalog);
  const startersPending = !hasList && catalogLoading && starters.length === 0;
  const visibleRoutines = rowRoutines.length > ROUTINE_PREVIEW_COUNT + 1 ? rowRoutines.slice(0, ROUTINE_PREVIEW_COUNT) : rowRoutines;
  const restOfRoutines = rowRoutines.slice(visibleRoutines.length);
  const rowCards = visibleRoutines.length + (restOfRoutines.length > 0 ? 1 : 0);
  const routineRowRef = useRef(null);
  const routineScroll = useSideScroll(routineRowRef, showRoutineQuickStart ? rowCards : 0, `log-routines:${personId}`);

  function toggleGroup(id) {
    setExpandedGroups((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  return (
    <div>
      {programCard}
      {showRoutineQuickStart && (
        <div style={sectionSpacing}>
          <div className="picker-section-head" style={sectionLabelSpacing}>
            <SectionLabel>Start a routine</SectionLabel>
            <div className="picker-section-actions">
              {/* The Routines tab, opened at its top as a tap on the tab would. Offered whenever there
                  is more than the one card, not only past the row's four: with exactly four, the last
                  of them off the edge, there was no way on (Nate, 2026-12-23). */}
              {routines.length > 1 && (
                <button
                  type="button"
                  className="picker-all-link pressable"
                  onClick={() => navigate('/app/routines')}
                  aria-label={`View all ${routines.length} routines`}
                >
                  View all {routines.length}
                  <IconChevronRight size={16} />
                </button>
              )}
              <ScrollArrows scroll={routineScroll} noun="routines" />
            </div>
          </div>
          {joinable.map((r) => (
            <JoinRow key={`join-${r.id}`} group={joinableGroups.get(String(r.id))} personId={personId} routineName={r.name} />
          ))}
          {/* The Routines tab's own card, without its ⋯ (the routines list hand-off): tapping it opens
              the routine's page ("← Log" back), and its round Start starts it as before. A sideways
              row, the next card peeking in (the drawings' own swipe, Nate Dec 12). */}
          {rowRoutines.length > 0 && (
            <div ref={routineRowRef} className={`picker-routines${routineScroll.right ? ' picker-routines--more' : ''}`}>
              {visibleRoutines.map((r) => (
                <RoutineCard
                  key={r.id}
                  routine={r}
                  personId={personId}
                  exerciseById={catalogById}
                  onOpen={() => onOpenRoutine?.(r.id)}
                  onStart={() => onStartRoutine(r)}
                  // Lower test pass, Dec 4: started from here, a routine with unsaved edits ran its
                  // saved version with no hint.
                  note={unsavedRoutineId != null && r.id === unsavedRoutineId ? 'Unsaved edits' : programNote?.(r) ?? null}
                />
              ))}
              {restOfRoutines.length > 0 && (
                <AllRoutinesCard total={routines.length} rest={restOfRoutines} onOpen={() => navigate('/app/routines')} />
              )}
            </div>
          )}
        </div>
      )}

      {(showRoutineQuickStart || programCard) && <SectionLabel style={sectionLabelSpacing}>Or pick an exercise</SectionLabel>}

      <div style={sectionSpacing}>
        <SearchTrigger onOpen={onOpenSearch} />
      </div>

      {loading && (
        <>
          <Skeleton width={84} height={12} style={sectionLabelSpacing} />
          <div className="picker-chip-wrap" style={sectionSpacing}>
            {[110, 140, 96].map((w, i) => (
              <Skeleton key={i} width={w} height={46} radius={16} />
            ))}
          </div>
        </>
      )}

      {/* Default view: Favorites + Previously Logged. Searching never replaces it: the results are
          a screen of their own, so this is exactly what is here when Cancel comes back. */}
      {!loading && favorites.length > 0 && (
        <FavoriteGrid
          favorites={favorites}
          catalogById={catalogById}
          expanded={expandedGroups.has('favorites')}
          onToggle={() => toggleGroup('favorites')}
          onSelectExercise={onSelectExercise}
          onAddExercise={() => onAddExercise('')}
        />
      )}
      {!loading && otherGroup && (
        <ChipGroup
          group={otherGroup}
          catalogById={catalogById}
          expanded={expandedGroups.has(otherGroup.id)}
          onToggle={() => toggleGroup(otherGroup.id)}
          onSelectExercise={onSelectExercise}
        />
      )}

      {/* Until the person has a few of their own (startersFor). The pictured rows are the same component
          search uses, so the first thing a new person taps looks like what they will see when they
          search. Below what they have already, never above it. */}
      {!loading && (starters.length > 0 || startersPending) && (
        <div>
          <SectionLabel style={sectionLabelSpacing}>{hasList ? 'Try one of these' : hasShelf ? 'Or start with one exercise' : 'Start with one of these'}</SectionLabel>
          {startersPending ? (
            // 56px is .exercise-thumb, so the placeholders are the rows that replace them.
            // --radius-md is that tile's corner.
            <div style={{ ...sectionSpacing, display: 'flex', flexDirection: 'column', gap: 'var(--space-3)' }}>
              {[0, 1, 2, 3, 4].map((i) => (
                <Skeleton key={i} height={56} radius="var(--radius-md)" />
              ))}
            </div>
          ) : (
            <ExerciseSearchResults
              results={starters}
              term=""
              onSelect={onSelectExercise}
              onPreview={(ex) => setPreview({ id: ex.id, name: ex.name })}
              emptyMessage=""
            />
          )}
        </div>
      )}

      {/* The library never arrived (offline, and this device has no cached catalog). Search is
          still above and "+ Add your own exercise" is still below. */}
      {!loading && !hasList && starters.length === 0 && !startersPending && (
        <EmptyState
          icon={IconDumbbell}
          title="Let's find your first exercise"
          body={onAddExercise ? 'Search the library above, or add your own at the bottom.' : 'Search the library above.'}
        />
      )}

      {/* With favorites it is the grid's last cell instead; one button either way (the tour's anchor). */}
      {!loading && onAddExercise && favorites.length === 0 && (
        <Button onClick={() => onAddExercise('')} data-tour-anchor={TOUR_ANCHORS.ADD_EXERCISE} fullWidth>
          + Add your own exercise
        </Button>
      )}

      {preview && (
        <ExercisePreviewSheet exerciseId={preview.id} exerciseName={preview.name} onClose={() => setPreview(null)} />
      )}
    </div>
  );
}

// What looks like the search field on the Log page: a BUTTON drawn as the field (`.input`), always
// showing the placeholder (what is typed lives and dies with the search screen). A tap opens the search screen, whose own field LogTab focuses
// inside this same click -- the one place iOS raises the keyboard for a programmatic focus.
//
// Not an <input>: a real field here would take the focus (and start the keyboard and Safari's
// scroll toward it) at its place mid-page, and then have to move -- the exact thing that broke
// three earlier designs (docs/architecture/exercise-search-history.md). A `click` handler, not a
// touch handler: `click` is the tap's LAST event, so no synthetic click follows it to land on the
// new screen (the "ghost click" that took the keyboard away from the old layer).
//
// Its name is "Search all exercises" (aria-label), which tests, Maestro and the tour find it by.
function SearchTrigger({ onOpen }) {
  return (
    <button
      type="button"
      className="input search-trigger"
      aria-label="Search all exercises"
      data-tour-anchor={TOUR_ANCHORS.EXERCISE_SEARCH}
      onClick={onOpen}
    >
      <span className="search-trigger-placeholder">Search all exercises</span>
    </button>
  );
}

// Favorites as a two-column grid (Duet loop 4): each one's picture, name and last line, then
// "+ Add your own exercise" as the last cell. Bounded at FAVORITE_ROWS rows, alphabetical as the
// server sends them. Every cell is the same height, so the bound is a row count, as the chips' is.
// Drawing and name only (Duet loop 5, N10: the last-set line under each went); a long name wraps to two
// lines. The add tile is a solid tile like its neighbors, a soft orange square with + where the drawing
// goes (N8).
function FavoriteGrid({ favorites, catalogById, expanded, onToggle, onSelectExercise, onAddExercise }) {
  const overflowing = favorites.length > FAVORITE_PREVIEW_COUNT;
  const shown = expanded || !overflowing ? favorites : favorites.slice(0, FAVORITE_PREVIEW_COUNT);
  return (
    <div style={sectionSpacing}>
      <SectionLabel style={sectionLabelSpacing}>Favorites</SectionLabel>
      <div className="favorite-grid">
        {shown.map((ex) => {
          return (
            <button
              key={ex.id}
              type="button"
              className="favorite-tile pressable"
              // The accessible name is the exercise's name alone, as the chips' is: specs and screen
              // readers find a favorite by it.
              aria-label={ex.name}
              title={ex.name}
              onClick={() => onSelectExercise(ex.id)}
            >
              <ExerciseThumb exercise={catalogById.get(ex.id) ?? ex} />
              <span className="favorite-tile-text">
                <span className="favorite-tile-name">{ex.name}</span>
              </span>
            </button>
          );
        })}
        {onAddExercise && (
          <button
            type="button"
            className="favorite-tile favorite-tile--add pressable"
            onClick={onAddExercise}
            data-tour-anchor={TOUR_ANCHORS.ADD_EXERCISE}
            // The drawn + is the icon; the name keeps the old button's "+ Add your own exercise",
            // which specs, Maestro and the tour find it by (frontend-core.md: a restyled control
            // keeps its name verbatim).
            aria-label="+ Add your own exercise"
          >
            <span className="favorite-tile-plus" aria-hidden="true">
              <IconPlus size={22} />
            </span>
            <span className="favorite-tile-text">
              <span className="favorite-tile-name">New exercise</span>
              <span className="favorite-tile-sub">Add your own</span>
            </span>
          </button>
        )}
      </div>
      {overflowing && (
        <ListDisclosure
          expanded={expanded}
          showLabel={`Show all ${favorites.length} favorites`}
          collapseLabel="Collapse favorites"
          onToggle={onToggle}
        />
      )}
    </div>
  );
}

// One bounded, alphabetical section of chips. The clip is CSS (.picker-chip-wrap--clipped), so
// the first paint is already the right height at any viewport width; useChipRowOverflow only
// reports whether anything is actually cut off and where the cut falls.
function ChipGroup({ group, catalogById, expanded, onToggle, onSelectExercise }) {
  const wrapRef = useRef(null);
  const { overflowing, firstHiddenIndex } = useChipRowOverflow(wrapRef, !expanded, group.items.length);

  return (
    <div style={sectionSpacing}>
      <SectionLabel style={sectionLabelSpacing}>{group.name}</SectionLabel>
      <div ref={wrapRef} className={`picker-chip-wrap${expanded ? '' : ' picker-chip-wrap--clipped'}`}>
        {group.items.map((ex, i) => (
          <ExerciseChip
            key={ex.id}
            name={ex.name}
            picture={catalogById.get(ex.id) ?? ex}
            // A chip past the cut is clipped visually but still in the DOM -- which leaves it
            // focusable, in the accessibility tree, and passing Playwright's toBeVisible(). inert
            // is what makes it hidden to a keyboard and a screen reader too. It is preferred over
            // dropping the chip from the DOM because removing it would shrink the container below
            // its own cap and re-trigger the measurement (see useChipRowOverflow's header).
            hidden={!expanded && firstHiddenIndex >= 0 && i >= firstHiddenIndex}
            onSelect={() => onSelectExercise(ex.id)}
          />
        ))}
      </div>
      {/* Offered only once something is genuinely hidden. While expanded the control has to
          stay mounted regardless -- collapsing is the only way back, and `overflowing` reads
          false in that state precisely because nothing is clipped any more. */}
      {(overflowing || expanded) && (
        <ListDisclosure
          expanded={expanded}
          showLabel={`Show all ${group.items.length} ${group.noun}`}
          collapseLabel={`Collapse ${group.noun}`}
          onToggle={onToggle}
        />
      )}
    </div>
  );
}

// The end of the "Start a routine" row when there are more routines than it shows: it names the next
// few, so swiping to the end says there is more and where it is (Nate, 2026-12-26: four cards and then
// nothing looked like all of them). One button, the size of the cards before it, with the Routines tab's
// own icon.
function AllRoutinesCard({ total, rest, onOpen }) {
  const more = rest.length - REST_NAMES_COUNT;
  return (
    <button type="button" className="all-routines-card pressable" onClick={onOpen} aria-label={`All ${total} routines`}>
      <span className="all-routines-head">
        <span className="all-routines-icon">
          <IconClipboardList size={24} />
        </span>
        <span className="all-routines-title">All {total} routines</span>
      </span>
      {rest.slice(0, REST_NAMES_COUNT).map((r) => (
        <span key={r.id} className="all-routines-name">
          {r.name}
        </span>
      ))}
      <span className="all-routines-foot">
        {more > 0 && <span>and {more} more</span>}
        <span className="all-routines-go">
          <IconChevronRight size={20} />
        </span>
      </span>
    </button>
  );
}

// The "there's more below" affordance, shared by the routine list and both chip groups so they
// cannot drift.
//
// It sits BELOW its list, not beside the section heading. Up in the header it read as decoration
// on a label rather than an action, and it was nowhere near the place the list actually stops --
// which is the whole thing it has to explain. The chevron carries most of that weight: the clip
// lands exactly on a row boundary, so a truncated list looks deliberately complete, with no
// half-row peeking out to suggest otherwise. Rotating it 180 degrees on expand is what makes
// collapsing read as the inverse of expanding rather than a second, unrelated control.
//
// The label is a DIRECT text-node child, deliberately not wrapped in a <span> beside the icon:
// RTL's getByText concatenates only direct text children, so wrapping it would silently break
// any getByText on these controls (frontend-core.md).
function ListDisclosure({ expanded, showLabel, collapseLabel, onToggle }) {
  return (
    <button onClick={onToggle} className="pressable" style={disclosureStyle} aria-expanded={expanded}>
      {expanded ? collapseLabel : showLabel}
      <IconChevronDown
        size={14}
        // `style` is spread over Icon's own, so the two layout properties it sets have to be
        // repeated here or the glyph loses them.
        style={{
          display: 'block',
          flexShrink: 0,
          transform: expanded ? 'rotate(180deg)' : 'none',
          transition: 'transform var(--dur-base) ease',
        }}
      />
    </button>
  );
}

// The chip's picture comes from the CATALOG row (`picture`): the person's own list
// (PersonExerciseDto) carries no `imageKey`, the same reason RoutineBuilder prefers the catalog row.
function ExerciseChip({ name, picture, hidden, onSelect }) {
  return (
    <button
      onClick={onSelect}
      className="picker-chip pressable"
      inert={hidden || undefined}
      // The chip truncates with an ellipsis at narrow widths (single-line height is what keeps
      // the row clipping exact), so the accessible name is pinned to the real name rather than
      // left to whatever the browser happens to render.
      aria-label={name}
      title={name}
    >
      <ExerciseThumb exercise={picture} />
      <span className="picker-chip-name">{name}</span>
    </button>
  );
}

// The screen's two vertical rhythms, shared by every block on it: a heading sits --space-2 above
// what it heads, and one block sits --space-5 above the next. "Or pick an exercise" was the one
// heading without the first, so it sat flush on the search field while "Start a routine" and
// "Favorites" each had a gap -- and the blocks themselves were 22, 16 and 20px apart. See
// design-system.md's "Vertical rhythm".
const sectionLabelSpacing = { marginBottom: 'var(--space-2)' };
const sectionSpacing = { marginBottom: 'var(--space-5)' };

const disclosureStyle = {
  display: 'inline-flex',
  alignItems: 'center',
  gap: 'var(--space-1)',
  marginTop: 'var(--space-3)',
  background: 'none',
  border: 'none',
  padding: 'var(--space-1) 0',
  color: 'var(--color-accent-text)',
  fontSize: 'var(--text-sm)',
  fontWeight: 'var(--weight-semibold)',
  cursor: 'pointer',
  whiteSpace: 'nowrap',
};
