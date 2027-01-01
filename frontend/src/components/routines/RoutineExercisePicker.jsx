import SegmentedToggle from '../shared/SegmentedToggle';
import { COOLDOWN, MAIN, SECTIONS, SECTION_NAMES, WARMUP } from '../../utils/timedSteps';
import { useDeferredValue, useMemo, useState } from 'react';
import SectionLabel from '../shared/SectionLabel';
import ExerciseSearchResults from '../shared/ExerciseSearchResults';
import Skeleton from '../shared/Skeleton';
import SearchInput from '../shared/SearchInput';
import Button from '../shared/Button';
import AddEditExerciseModal from '../settings/AddEditExerciseModal';
import { ExercisePreviewSheet } from '../exercise/ExercisePreview';
import { allSearchableExercises, searchExercises } from '../../utils/exerciseSearch';
import { showListFromTop } from '../../utils/listFromTop';
import { exerciseMuscles, MUSCLE_GROUPS } from '../../utils/muscles';
import { EQUIPMENT, exerciseEquipment } from '../../utils/exerciseEquipment';
import { recentExerciseIds } from '../../utils/recentExercises';
import { useHistory } from '../../hooks/useHistory';
import { useUI } from '../../context/UIContext';
import { NEW_CIRCUIT } from './draftCircuits';
import { MAX_ROUTINE_EXERCISES, routineFullMessage } from './routineLimits';

// The routine builder's add screen: tick several exercises, then "Add N" puts them on the routine
// in the order they were ticked (Nate, Dec 3). The field and the chips are pinned at the top; the
// results below scroll with the page, like the Log's search screen (ExerciseSearchScreen), whose
// layout this shares (`.exercise-search-bar`, and AppShell hides the chrome on this route too).
//
// Unlike the Log's search, the field is NOT focused on arrival: browsing Recent, Favorites or a
// muscle is a first-class way in here, and only a tap inside its own click handler can raise the
// iPhone keyboard (docs/architecture/exercise-search-history.md). The field is already where it
// stays, so tapping it moves nothing.
//
// Ticks are this screen's own state: Cancel means "never mind". Everything already on the routine
// is the draft, which this screen never touches until "Add N".
//
// Chips (one at a time; tapping the lit one clears it):
// - Favorites: the person's favorites.
// - Recent: what they logged most recently, newest first, from History on this device. With no
//   chip and nothing typed the screen leads with the first five of it, and "See all recent" is this.
// - Muscle / Equipment: a second row picks a muscle group or a kind of equipment
//   (utils/exerciseEquipment.js reads that from the name).
// Typing searches within whatever the chip shows, ranked as the Log's search ranks.
//
// `startIn` ({ section, circuitId }) is where the builder was asked for exercises, and `circuits` ([{ id, name }])
// where in the Workout they can go, one marked `own` for exercises in no circuit, and NEW_CIRCUIT for one that Add makes.
export default function RoutineExercisePicker({ personId, routineName = '', rowCount = 0, showSections = false, rounds = 1, startIn = null, circuits = null, catalog, loading = false, unavailable = false, personExercises, onAdd, onCancel, onExerciseCreated = null }) {
  const [term, setTerm] = useState('');
  const [chip, setChip] = useState(null);
  const [muscleGroup, setMuscleGroup] = useState(null);
  const [equipment, setEquipment] = useState(null);
  const [selected, setSelected] = useState([]);
  const [tickedIn, setTickedIn] = useState({}); // each one's section: the one shown when it was ticked
  // Which section the ticked exercises go into (the builder hand-off), and which circuit of the Workout. The
  // screen's own state: it opens where its button was, else on Workout (Nate's pick), so nothing remembers it.
  const [section, setSection] = useState(startIn?.section ?? MAIN);
  const [circuitId, setCircuitId] = useState(
    circuits && !circuits.some((c) => c.id === startIn?.circuitId) ? circuits[circuits.length - 1].id : (startIn?.circuitId ?? null),
  );
  const mainCircuit = circuits?.find((c) => c.id === circuitId);
  // The empty circuit the builder has. Asked for at its own button, there is nowhere else to choose.
  const makesGroup = section === MAIN && circuitId === NEW_CIRCUIT;
  const onlyHere = makesGroup && startIn?.circuitId === NEW_CIRCUIT;
  const [creating, setCreating] = useState(false);
  const [preview, setPreview] = useState(null);
  const { showToast } = useUI();
  // Counted here, where it can still be helped: ticking past the limit was only refused at Save (Duet).
  const full = rowCount + selected.length >= MAX_ROUTINE_EXERCISES;
  // History is already on the device for anyone who has logged here (offlineCacheWarm). Not
  // fetched from this screen: a Recent list is a convenience, never worth a request.
  const { history } = useHistory(personId, { fetch: false });

  // The whole library is ~460 rows: drawn after the first paint, never inside the tap that opened
  // the screen, and each keystroke ranks against a deferred copy of the term (ExerciseSearchScreen).
  const listShown = useDeferredValue(true, false);
  const deferredTerm = useDeferredValue(term);
  const searching = deferredTerm.trim().length > 0;

  const recentIds = useMemo(() => recentExerciseIds(history), [history]);
  const favoriteIds = useMemo(() => new Set(personExercises.filter((e) => e.isFavorite).map((e) => e.id)), [personExercises]);
  const byId = useMemo(() => new Map(allSearchableExercises(catalog).map((e) => [e.id, e])), [catalog]);

  const results = useMemo(() => {
    let rows;
    if (searching) rows = searchExercises(catalog, deferredTerm);
    else if (chip === 'recent') rows = recentIds.map((id) => byId.get(id)).filter(Boolean);
    else rows = [...byId.values()];
    const recent = new Set(recentIds);
    return rows.filter(keep);

    function keep(ex) {
      if (chip === 'favorites') return favoriteIds.has(ex.id);
      if (chip === 'recent') return recent.has(ex.id);
      if (chip === 'muscle' && muscleGroup) {
        const codes = MUSCLE_GROUPS.find((g) => g.name === muscleGroup)?.codes ?? [];
        return exerciseMuscles(ex).primary.some((c) => codes.includes(c));
      }
      if (chip === 'equipment' && equipment) return exerciseEquipment(ex) === equipment;
      return true;
    }
  }, [searching, catalog, deferredTerm, chip, muscleGroup, equipment, recentIds, favoriteIds, byId]);

  const leadingRecent = !searching && chip == null ? recentIds.slice(0, RECENT_SHOWN).map((id) => byId.get(id)).filter(Boolean) : [];

  function search(value) {
    setTerm(value);
    showListFromTop();
  }

  function toggleChip(id) {
    setChip((current) => (current === id ? null : id));
  }

  function toggle(id) {
    if (full && !selected.includes(id)) {
      showToast(routineFullMessage());
      return;
    }
    if (!selected.includes(id)) setTickedIn((at) => ({ ...at, [id]: section }));
    setSelected((list) => (list.includes(id) ? list.filter((x) => x !== id) : [...list, id]));
  }

  function handleKeyDown(event) {
    // The keyboard's Search key puts the keyboard away so every result can be seen.
    if (event.key === 'Enter') {
      event.preventDefault();
      event.currentTarget.blur();
    }
    if (event.key === 'Escape') {
      event.preventDefault();
      onCancel();
    }
  }

  async function handleCreated(created) {
    setCreating(false);
    if (full) showToast(routineFullMessage());
    else if (!selected.includes(created.id)) setTickedIn((at) => ({ ...at, [created.id]: section }));
    if (!full) setSelected((list) => (list.includes(created.id) ? list : [...list, created.id])); // "Open …" one already ticked
    if (onExerciseCreated) await onExerciseCreated(created);
  }

  const resultsProps = {
    term: deferredTerm,
    onSelect: toggle,
    selected,
    onPreview: (ex) => setPreview({ id: ex.id, name: ex.name }),
  };

  // Where the ticked ones go, a section at a time. All in one place says where. With more than one the button says only how
  // many, since a list of places ran off both its ends (2.7's end user test, RTN-F6): the sections say what goes where.
  const adding = SECTIONS.map((s) => ({ section: s, ids: selected.filter((id) => tickedIn[id] === s) })).filter((g) => g.ids.length > 0);
  const only = adding.length === 1 ? adding[0].section : null;
  const intoMain = (n) => (!mainCircuit || mainCircuit.own ? '' : circuitId !== NEW_CIRCUIT ? ` to ${mainCircuit.name}` : (['', '', ' as a superset'][n] ?? ' as a circuit'));
  const places = adding.map((g) => `${g.ids.length} to ${SECTION_NAMES[g.section].toLowerCase()}`).join(', ');
  const addWords = only === MAIN ? `Add ${selected.length}${intoMain(selected.length)}` : only == null ? `Add ${selected.length} exercises` : `Add ${places}`;
  const addLabel = only == null ? `${addWords}: ${places}` : only !== MAIN ? `Add ${selected.length} to the ${SECTION_NAMES[only].toLowerCase()}` : intoMain(selected.length) ? undefined : `Add ${selected.length} to the routine`;

  const pills = section === MAIN && circuits && (
    <div className="routine-picker-chips routine-picker-circuits" role="group" aria-label="Add to superset or circuit">
      {circuits.map(({ id, name }) => (
        <button
          key={id}
          type="button"
          className={`filter-chip filter-chip--sub pressable${id === circuitId ? ' filter-chip--on' : ''}`}
          aria-pressed={id === circuitId}
          onClick={() => setCircuitId(id)}
        >
          {name}
        </button>
      ))}
    </div>
  );

  return (
    <section className="exercise-search-screen routine-picker" aria-label="Add exercises">
      <div className="exercise-search-bar routine-picker-bar">
        {/* Says which routine these go into (lower test pass, Dec 4: the screen named nothing). */}
        <h2 className="routine-picker-title">{routineName.trim() ? `Add to ${routineName.trim()}` : 'Add to new routine'}</h2>
        {showSections && !onlyHere && (
          <div className="routine-picker-sections">
            <SegmentedToggle
              fill
              ariaLabel="Add to section"
              value={section}
              onChange={setSection}
              options={SECTIONS.map((value) => ({ label: SECTION_NAMES[value], value }))}
            />
            {!pills && <p className="routine-picker-section-hint">{sectionHint(section, rounds)}</p>}
            {pills}
          </div>
        )}
        {!showSections && !onlyHere && pills && <div className="routine-picker-sections">{pills}</div>}
        {makesGroup && <p className="routine-picker-section-hint">Tick two exercises for a superset, or more for a circuit.</p>}
        <div className="routine-picker-field">
          <SearchInput
            value={term}
            onChange={(e) => search(e.target.value)}
            onClear={() => search('')}
            onKeyDown={handleKeyDown}
            placeholder="Search all exercises"
            enterKeyHint="search"
            aria-label="Search all exercises"
            autoComplete="off"
            autoCorrect="off"
            spellCheck={false}
          />
          <Button variant="ghost" onClick={onCancel} className="exercise-search-cancel">
            Cancel
          </Button>
        </div>
        <div className="routine-picker-chips" role="group" aria-label="Show">
          {CHIPS.map((c) => (
            <button
              key={c.id}
              type="button"
              className={`filter-chip pressable${chip === c.id ? ' filter-chip--on' : ''}`}
              aria-pressed={chip === c.id}
              onClick={() => toggleChip(c.id)}
            >
              {c.name}
            </button>
          ))}
        </div>
        {chip === 'muscle' && (
          <div className="routine-picker-chips" role="group" aria-label="Muscle group">
            {MUSCLE_GROUPS.map((g) => (
              <button
                key={g.name}
                type="button"
                className={`filter-chip filter-chip--sub pressable${muscleGroup === g.name ? ' filter-chip--on' : ''}`}
                aria-pressed={muscleGroup === g.name}
                onClick={() => setMuscleGroup((current) => (current === g.name ? null : g.name))}
              >
                {g.name}
              </button>
            ))}
          </div>
        )}
        {chip === 'equipment' && (
          <div className="routine-picker-chips" role="group" aria-label="Equipment">
            {EQUIPMENT.map((e) => (
              <button
                key={e.id}
                type="button"
                className={`filter-chip filter-chip--sub pressable${equipment === e.id ? ' filter-chip--on' : ''}`}
                aria-pressed={equipment === e.id}
                onClick={() => setEquipment((current) => (current === e.id ? null : e.id))}
              >
                {e.name}
              </button>
            ))}
          </div>
        )}
      </div>

      <div className="exercise-search-body">
        {loading ? (
          <Skeleton width="100%" height={46} radius={16} style={sectionSpacing} />
        ) : unavailable ? (
          // No library on this device and it can't be fetched now: say so, never a spinner over a
          // request that may never succeed (the Log search's register row, resilience.md).
          <p className="exercise-search-hint" style={sectionSpacing}>
            The exercise library needs a connection the first time. You can still add your own exercise.
          </p>
        ) : listShown ? (
          <>
            {leadingRecent.length > 0 && (
              <div style={sectionSpacing}>
                <SectionLabel style={sectionLabelSpacing}>Recent</SectionLabel>
                <ExerciseSearchResults results={leadingRecent} emptyMessage="" {...resultsProps} />
                {recentIds.length > RECENT_SHOWN && (
                  <Button variant="ghost" size="sm" onClick={() => setChip('recent')}>
                    See all recent
                  </Button>
                )}
              </div>
            )}
            <div style={sectionSpacing}>
              <SectionLabel style={sectionLabelSpacing}>{headingFor(searching, chip)}</SectionLabel>
              <ExerciseSearchResults
                results={results}
                emptyMessage={
                  searching
                    ? `No exercises match "${deferredTerm}". Try a shorter word, or add it as your own below.`
                    : 'Nothing here yet.'
                }
                {...resultsProps}
              />
            </div>
          </>
        ) : null}
        {!loading && (listShown || unavailable) && (
          <Button onClick={() => setCreating(true)} fullWidth>
            + Add your own exercise
          </Button>
        )}
      </div>

      {/* Pinned to the bottom of the screen while anything is ticked. Its accessible name says
          where they go; the visible "Add 3" is Nate's wording. */}
      {selected.length > 0 && (
        <div className="routine-picker-footer">
          <Button
            variant="primary"
            fullWidth
            onClick={() => onAdd(adding, circuitId)}
            aria-label={addLabel}
          >
            {addWords}
          </Button>
        </div>
      )}

      {creating && (
        <AddEditExerciseModal
          exercise={null}
          personId={personId}
          initialName={term.trim()}
          requireSyncedExercise
          onClose={() => setCreating(false)}
          onSaved={handleCreated}
        />
      )}
      {preview && <ExercisePreviewSheet exerciseId={preview.id} exerciseName={preview.name} onClose={() => setPreview(null)} />}
    </section>
  );
}

const RECENT_SHOWN = 5;

const CHIPS = [
  { id: 'favorites', name: 'Favorites' },
  { id: 'recent', name: 'Recent' },
  { id: 'muscle', name: 'Muscle' },
  { id: 'equipment', name: 'Equipment' },
];

function headingFor(searching, chip) {
  if (searching) return 'Search results';
  if (chip === 'favorites') return 'Favorites';
  if (chip === 'recent') return 'Recent';
  return 'All exercises';
}

const sectionLabelSpacing = { marginBottom: 'var(--space-2)' };
const sectionSpacing = { marginBottom: 'var(--space-5)' };

// The hint under the section buttons: what that section does when the routine plays.
function sectionHint(section, rounds) {
  if (section === WARMUP) return 'Once, before the workout';
  if (section === COOLDOWN) return 'Once, after the workout';
  return rounds > 1 ? `Repeats with the workout, ${rounds} rounds` : 'The main part of the routine';
}
