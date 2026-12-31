import { fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import ExercisePicker from './ExercisePicker';
// The preview sheet has its own tests; here it only has to open, the same stand-in search uses.
vi.mock('../exercise/ExercisePreview', () => ({
  ExercisePreviewSheet: ({ exerciseName }) => <div role="dialog" aria-label={`Preview ${exerciseName}`} />,
}));
import { useChipRowOverflow } from '../../hooks/useChipRowOverflow';
import { TOUR_ANCHORS } from '../onboarding/tourSteps';

// The chip groups are bounded by measuring a clipped container against its own cap, and jsdom
// lays nothing out -- scrollHeight is 0 and ResizeObserver doesn't exist, so the real hook can
// only ever answer "nothing is hidden" here. Mocking it is what makes the COMPONENT's half
// (which control appears, what it says, what happens to the chips past the cut) testable at
// this layer. The hook's own measurement is proven where layout is real:
// e2e/tests/picker-bounds.spec.ts.
vi.mock('../../hooks/useChipRowOverflow', () => ({ useChipRowOverflow: vi.fn() }));
const mockNavigate = vi.fn();
vi.mock('react-router-dom', () => ({ useNavigate: () => mockNavigate }));
// The routine cards (RoutineCard) read the household's vocabulary and people.
vi.mock('../../context/AuthContext', () => ({ useAuth: () => ({ account: null, people: [] }) }));
vi.mock('../../hooks/useAccountAccess', () => ({
  useAccountAccess: () => ({ canWritePerson: () => true, readOnlyMessage: () => '' }),
}));

// Each favorite's last line reads the History already on the device (useHistory, fetch: false).
let mockHistory = [];
vi.mock('../../hooks/useHistory', () => ({ useHistory: () => ({ history: mockHistory }) }));

const NOTHING_HIDDEN = { overflowing: false, firstHiddenIndex: -1 };

function renderPicker(props = {}) {
  return render(
    <ExercisePicker
      personExercises={[]}
      routines={[]}
      loading={false}
      onSelectExercise={vi.fn()}
      onAddExercise={vi.fn()}
      onStartRoutine={vi.fn()}
      onOpenSearch={vi.fn()}
      hasActiveRoutine={false}
      {...props}
    />
  );
}

function exercises(count, { favorite = false, prefix = 'Exercise' } = {}) {
  return Array.from({ length: count }, (_, i) => ({
    id: i + 1 + (favorite ? 0 : 1000),
    name: `${prefix} ${i + 1}`,
    isFavorite: favorite,
  }));
}

function routines(count) {
  return Array.from({ length: count }, (_, i) => ({ id: i + 1, name: `Routine ${i + 1}`, exercises: [] }));
}

const STARTER_CATALOG = [
  { id: 1, name: 'Push-up', isGlobal: true, imageKey: 'push-up', primaryMuscles: ['chest'], trackingType: 'strength' },
  { id: 2, name: 'Dumbbell Row', isGlobal: true, imageKey: 'dumbbell-row', primaryMuscles: ['lats'], trackingType: 'strength' },
  { id: 3, name: 'Air Squat', isGlobal: true, imageKey: 'air-squat', primaryMuscles: ['quads', 'glutes'], trackingType: 'strength' },
  { id: 4, name: 'Plank', isGlobal: true, imageKey: 'plank', primaryMuscles: ['abs'], trackingType: 'duration' },
  { id: 5, name: 'Barbell Bench Press', isGlobal: true, imageKey: 'barbell-bench-press', primaryMuscles: ['chest'], trackingType: 'strength' },
];

describe('ExercisePicker empty state', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useChipRowOverflow.mockReturnValue(NOTHING_HIDDEN);
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  it('shows the favorites-focused empty copy when the library has not arrived', () => {
    renderPicker({ personExercises: [] });

    expect(
      screen.getByText(
        "Let's find your first exercise"
      )
    ).toBeInTheDocument();
    expect(screen.queryByText('Start with one of these')).not.toBeInTheDocument();
  });

  it('offers the starter rows, with their pictures, while the person has no list', () => {
    const onSelectExercise = vi.fn();
    renderPicker({ personExercises: [], catalog: STARTER_CATALOG, onSelectExercise });

    expect(screen.getByText('Start with one of these')).toBeInTheDocument();
    expect(screen.queryByText(/Let's find your first exercise/)).not.toBeInTheDocument();
    expect(screen.queryByText('Favorites')).not.toBeInTheDocument();
    expect(screen.queryByText('Previously Logged')).not.toBeInTheDocument();

    const names = ['Push-up', 'Air Squat', 'Plank', 'Dumbbell Row', 'Barbell Bench Press'];
    const buttons = names.map((name) => screen.getByRole('button', { name, exact: true }));
    for (let i = 1; i < buttons.length; i++) {
      // eslint-disable-next-line no-bitwise
      expect(buttons[i - 1].compareDocumentPosition(buttons[i]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    }

    const pushUp = buttons[0];
    expect(pushUp.querySelector('[data-thumb="image"] img').getAttribute('src')).toMatch(/exercise-images\/push-up\.webp$/);
    expect(pushUp).toHaveTextContent('Chest');
    expect(screen.getByRole('button', { name: 'Plank', exact: true })).toHaveTextContent('Time');

    fireEvent.click(pushUp);
    expect(onSelectExercise).toHaveBeenCalledTimes(1);
    expect(onSelectExercise).toHaveBeenCalledWith(1);
  });

  it('the info button previews a starter without choosing it', () => {
    const onSelectExercise = vi.fn();
    renderPicker({ personExercises: [], catalog: STARTER_CATALOG, onSelectExercise });

    const row = screen.getByRole('button', { name: 'Push-up', exact: true }).parentElement;
    fireEvent.click(within(row).getByRole('button', { name: 'Preview exercise' }));

    expect(screen.getByRole('dialog', { name: 'Preview Push-up' })).toBeInTheDocument();
    expect(onSelectExercise).not.toHaveBeenCalled();
  });

  it('says it is the other way to begin when the ready-made workouts are above', () => {
    renderPicker({ personExercises: [], catalog: STARTER_CATALOG, hasShelf: true });
    expect(screen.getByText('Or start with one exercise')).toBeInTheDocument();
  });

  it('keeps the starter heading while the catalog is still loading', () => {
    renderPicker({ personExercises: [], catalog: [], catalogLoading: true });

    expect(screen.getByText('Start with one of these')).toBeInTheDocument();
    expect(screen.queryByText(/Let's find your first exercise/)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Push-up' })).not.toBeInTheDocument();
  });

  it('keeps offering the rest below the person\u2019s own until they have five', () => {
    const own = (n) => Array.from({ length: n }, (_, i) => ({ id: 100 + i, name: `Mine ${i}`, isFavorite: false }));
    const { unmount } = renderPicker({
      personExercises: [{ id: 1, name: 'Push-up', isFavorite: false }, ...own(3)],
      catalog: STARTER_CATALOG,
    });

    const heading = screen.getByText('Try one of these');
    expect(screen.queryByText('Start with one of these')).not.toBeInTheDocument();
    // eslint-disable-next-line no-bitwise
    expect(screen.getByText('Previously Logged').compareDocumentPosition(heading) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    // Theirs already, so it is on their list and not offered twice.
    expect(screen.getAllByRole('button', { name: 'Push-up', exact: true })).toHaveLength(1);
    expect(screen.getByRole('button', { name: 'Plank', exact: true })).toBeInTheDocument();
    unmount();

    renderPicker({ personExercises: own(5), catalog: STARTER_CATALOG });
    expect(screen.queryByText('Try one of these')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Plank', exact: true })).not.toBeInTheDocument();
    expect(screen.queryByText(/Let's find your first exercise/)).not.toBeInTheDocument();
  });

  it('does not list what only a routine has', () => {
    renderPicker({
      personExercises: [{ id: 50, name: 'Rehab Raise', isFavorite: false, onlyInRoutines: true }],
      catalog: STARTER_CATALOG,
    });

    expect(screen.queryByText('Rehab Raise')).not.toBeInTheDocument();
    expect(screen.queryByText('Previously Logged')).not.toBeInTheDocument();
    expect(screen.getByText('Start with one of these')).toBeInTheDocument();
  });
});

// Cheap and high-value: stops a refactor silently deleting an attribute nothing else in this file
// references.
describe('ExercisePicker tour anchors', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useChipRowOverflow.mockReturnValue(NOTHING_HIDDEN);
  });

  it('anchors the search input and the "Add your own exercise" button', () => {
    const { container } = renderPicker();
    expect(container.querySelector(`[data-tour-anchor="${TOUR_ANCHORS.EXERCISE_SEARCH}"]`)).not.toBeNull();
    expect(container.querySelector(`[data-tour-anchor="${TOUR_ANCHORS.ADD_EXERCISE}"]`)).not.toBeNull();
  });
});

// On the Log page the search "field" is a BUTTON drawn as the field (SearchTrigger): a tap opens
// the search screen (LogTab's openSearch), whose own field is focused in the same click. A real
// <input> here would take the focus mid-page and then have to move, which is what broke every
// earlier design (docs/architecture/exercise-search-history.md).
describe('ExercisePicker search trigger', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useChipRowOverflow.mockReturnValue(NOTHING_HIDDEN);
  });

  function trigger() {
    return screen.getByRole('button', { name: 'Search all exercises' });
  }

  it('is a button, not a field: nothing on the Log page can take the keyboard', () => {
    const { container } = renderPicker();
    expect(trigger().tagName).toBe('BUTTON');
    expect(container.querySelector('input')).toBeNull();
  });

  // `.input` carries the 16px floor and the field's look; the trigger must read as the field.
  it('is drawn with the .input class', () => {
    renderPicker();
    expect(trigger()).toHaveClass('input');
  });

  // What is typed lives and dies with the search screen, so the trigger always reads as empty.
  it('shows the placeholder', () => {
    renderPicker();
    expect(trigger()).toHaveTextContent('Search all exercises');
  });

  it('a tap opens the search (a click, the tap’s last event, so no ghost click can follow)', () => {
    const onOpenSearch = vi.fn();
    renderPicker({ onOpenSearch });
    fireEvent.click(trigger());
    expect(onOpenSearch).toHaveBeenCalledTimes(1);
  });

  it('stays below "Or pick an exercise": the page order is unchanged', () => {
    renderPicker({ routines: routines(2) });
    const heading = screen.getByText('Or pick an exercise');
    expect(heading.compareDocumentPosition(trigger()) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
});

// The routine quick-start block sits ABOVE the search field, so its length is what decides
// whether the rest of the picker starts below the fold. Unlike the chip groups this bound is a
// plain slice, so it is fully testable here.
describe('ExercisePicker routine quick-start row', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useChipRowOverflow.mockReturnValue(NOTHING_HIDDEN);
  });

  // Four is the row's own size, and the fourth can be off the edge of a desktop window.
  it('offers "View all" with four routines, and not with one', () => {
    const { unmount } = renderPicker({ routines: routines(4) });
    expect(screen.getByText('Routine 4')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'View all 4 routines' })).toHaveTextContent('View all 4');
    unmount();

    renderPicker({ routines: routines(1) });
    expect(screen.queryByRole('button', { name: /^View all/ })).not.toBeInTheDocument();
  });

  describe('its arrows', () => {
    // jsdom lays nothing out: a 300px window on a 900px row.
    function layOut(container, scrollLeft) {
      const row = container.querySelector('.picker-routines');
      Object.defineProperties(row, {
        clientWidth: { configurable: true, value: 300 },
        scrollWidth: { configurable: true, value: 900 },
      });
      row.scrollBy = vi.fn();
      row.scrollLeft = scrollLeft;
      fireEvent.scroll(row);
      return row;
    }

    it('are absent while the whole row is in view', () => {
      renderPicker({ routines: routines(4) });
      expect(screen.queryByRole('button', { name: /^Scroll routines/ })).not.toBeInTheDocument();
    });

    it('move the row each way, and stop at its ends', () => {
      const { container } = renderPicker({ routines: routines(4) });
      const row = layOut(container, 0);
      const left = screen.getByRole('button', { name: 'Scroll routines left' });
      const right = screen.getByRole('button', { name: 'Scroll routines right' });

      expect(left).toHaveAttribute('aria-disabled', 'true');
      fireEvent.click(left);
      expect(row.scrollBy).not.toHaveBeenCalled();
      fireEvent.click(right);
      expect(row.scrollBy).toHaveBeenLastCalledWith(expect.objectContaining({ left: 240 }));

      layOut(container, 600);
      expect(right).toHaveAttribute('aria-disabled', 'true');
      fireEvent.click(left);
      expect(row.scrollBy).toHaveBeenLastCalledWith(expect.objectContaining({ left: -240 }));
    });
  });

  // Four cards and then nothing looked like every routine there was (Nate, 2026-12-26).
  it('ends on a card for the rest, naming the next three, which opens the Routines tab', () => {
    const { container } = renderPicker({ routines: routines(14) });

    expect(container.querySelectorAll('.picker-routines > .routine-card')).toHaveLength(4);
    expect(screen.getByText('Routine 4')).toBeInTheDocument();
    const rest = screen.getByRole('button', { name: 'All 14 routines' });
    expect(container.querySelector('.picker-routines').lastElementChild).toBe(rest);
    expect([...rest.querySelectorAll('.all-routines-name')].map((n) => n.textContent)).toEqual([
      'Routine 5',
      'Routine 6',
      'Routine 7',
    ]);
    expect(rest).toHaveTextContent('and 7 more');

    fireEvent.click(rest);
    expect(mockNavigate).toHaveBeenCalledWith('/app/routines');
    mockNavigate.mockClear();
    fireEvent.click(screen.getByRole('button', { name: 'View all 14 routines' }));
    expect(mockNavigate).toHaveBeenCalledWith('/app/routines');
  });

  it('shows all five of five, and never a last card that hides just one', () => {
    const { container, unmount } = renderPicker({ routines: routines(5) });
    expect(container.querySelectorAll('.picker-routines > .routine-card')).toHaveLength(5);
    expect(screen.queryByRole('button', { name: /^All \d+ routines/ })).not.toBeInTheDocument();
    unmount();

    renderPicker({ routines: routines(6) });
    const rest = screen.getByRole('button', { name: 'All 6 routines' });
    expect([...rest.querySelectorAll('.all-routines-name')].map((n) => n.textContent)).toEqual(['Routine 5', 'Routine 6']);
    expect(rest).not.toHaveTextContent('more');
  });

  // Back from the Routines tab, the row is where it was left; the next person's starts at its start.
  it('keeps its place for the person who swiped it, and only for them', () => {
    const row = (view) => view.container.querySelector('.picker-routines');
    const first = renderPicker({ routines: routines(6), personId: 71 });
    row(first).scrollLeft = 520;
    fireEvent.scroll(row(first));
    first.unmount();

    const other = renderPicker({ routines: routines(6), personId: 72 });
    expect(row(other).scrollLeft).toBe(0);
    other.unmount();

    expect(row(renderPicker({ routines: routines(6), personId: 71 })).scrollLeft).toBe(520);
  });

  // Decided by Nate, 2026-12-28: a program's next workout is on Log once, in the program's own card above.
  describe('beside a program’s next workout', () => {
    const doing = { programCard: <div>Strong Start</div>, programRoutine: { id: 1 } };
    const cards = (view) => [...view.container.querySelectorAll('.picker-routines h3')].map((h) => h.textContent);

    it('leaves that routine out of the row, and counts it in "View all"', () => {
      const view = renderPicker({ routines: routines(3), ...doing });
      expect(cards(view)).toEqual(['Routine 2', 'Routine 3']);
      expect(screen.getByRole('button', { name: 'View all 3 routines' })).toBeInTheDocument();
    });

    it('has no "Start a routine" when it is the only one', () => {
      renderPicker({ routines: routines(1), ...doing });
      expect(screen.queryByText('Start a routine')).not.toBeInTheDocument();
      expect(screen.getByText('Or pick an exercise')).toBeInTheDocument();
    });

    // On the program's card itself (ProgramNext.jsx); any other of its routines, and the one on their list, here.
    it('offers to join somebody who is doing another of its routines, and not that one a second time', () => {
      const group = { groupKey: 'g-1', starterName: 'Nate' };
      const programRoutines = [{ id: 1, name: 'Routine 1', exercises: [] }, { id: 40, name: 'Leg Day', exercises: [] }];
      const joinableGroups = new Map([['1', group], ['40', group]]);
      const view = renderPicker({ routines: [], ...doing, programRoutines, joinableGroups });
      expect(screen.getByText('Nate is doing Leg Day now')).toBeInTheDocument();
      expect(screen.getAllByRole('button', { name: 'Join Nate on their phone' })).toHaveLength(1);
      expect(cards(view)).toEqual([]);
    });
  });

  // The card's round Start starts it; its name opens the routine's page (the routines list hand-off).
  it('starts a routine from its card, and its name opens the routine', () => {
    const onStartRoutine = vi.fn();
    const onOpenRoutine = vi.fn();
    renderPicker({ routines: routines(14), onStartRoutine, onOpenRoutine });

    fireEvent.click(screen.getByRole('button', { name: 'Start Routine 3' }));
    expect(onStartRoutine).toHaveBeenCalledWith(expect.objectContaining({ name: 'Routine 3' }));

    fireEvent.click(screen.getByRole('button', { name: 'Routine 3' }));
    expect(onOpenRoutine).toHaveBeenCalledWith(3);
    expect(onStartRoutine).toHaveBeenCalledTimes(1);
  });
});

describe('ExercisePicker favorites grid', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockHistory = [];
    useChipRowOverflow.mockReturnValue(NOTHING_HIDDEN);
  });

  it('ends the grid with "+ Add your own exercise", the one such button on the page', () => {
    const onAddExercise = vi.fn();
    const { container } = renderPicker({ personExercises: exercises(3, { favorite: true }), onAddExercise });

    const tiles = container.querySelectorAll('.favorite-grid > button');
    expect(tiles).toHaveLength(4);
    // Drawn as "New exercise / Add your own" (Duet loop 5, N8); the accessible name is unchanged.
    expect(tiles[3]).toHaveTextContent('New exerciseAdd your own');
    expect(screen.getAllByRole('button', { name: /Add your own exercise/ })).toHaveLength(1);
    expect(screen.getByRole('button', { name: '+ Add your own exercise' })).toBe(tiles[3]);
    fireEvent.click(tiles[3]);
    expect(onAddExercise).toHaveBeenCalledWith('');
  });

  it('shows seven, then "Show all N favorites" expands and collapses', () => {
    renderPicker({ personExercises: exercises(9, { favorite: true }) });

    expect(screen.getByRole('button', { name: 'Exercise 7' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Exercise 8' })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Show all 9 favorites' }));
    expect(screen.getByRole('button', { name: 'Exercise 9' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Collapse favorites' }));
    expect(screen.queryByRole('button', { name: 'Exercise 9' })).not.toBeInTheDocument();
  });

  it('offers no disclosure while every favorite fits', () => {
    renderPicker({ personExercises: exercises(7, { favorite: true }) });
    expect(screen.queryByRole('button', { name: /Show all/ })).not.toBeInTheDocument();
  });

  // Drawing and name only (Duet loop 5, N10): the last-set line from History went.
  it('gives a favorite no last-set line, even with History on the device', () => {
    mockHistory = [
      {
        id: 2,
        startedAt: new Date().toISOString(),
        entries: [{ exerciseId: 1, sets: [{ weight: 15, unit: 'lb', reps: 8 }, { weight: 20, unit: 'lb', reps: 5 }] }],
      },
      { id: 1, startedAt: '2020-01-01T10:00:00Z', entries: [{ exerciseId: 1, sets: [{ weight: 50, unit: 'lb', reps: 5 }] }] },
    ];
    renderPicker({ personExercises: exercises(2, { favorite: true }) });

    const first = screen.getByRole('button', { name: 'Exercise 1' });
    expect(first).toHaveTextContent('Exercise 1');
    expect(first).not.toHaveTextContent('20 lb');
    expect(first).not.toHaveTextContent('today');
  });
});

describe('ExercisePicker exercise group bounds', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('offers no disclosure while everything fits', () => {
    useChipRowOverflow.mockReturnValue(NOTHING_HIDDEN);
    renderPicker({ personExercises: exercises(3) });

    expect(screen.queryByRole('button', { name: /Show all/ })).not.toBeInTheDocument();
  });

  it('offers a disclosure naming the group once chips are cut off', () => {
    useChipRowOverflow.mockReturnValue({ overflowing: true, firstHiddenIndex: 2 });
    renderPicker({ personExercises: exercises(5) });

    expect(screen.getByRole('button', { name: 'Show all 5 exercises' })).toBeInTheDocument();
  });

  // The label rule from frontend-core.md, pinned rather than remembered: Playwright matches an
  // accessible name by SUBSTRING, so two groups both saying "Show all" (or both "Hide") would be
  // mutually ambiguous on the app's most-used screen.
  it('gives each group a disclosure label that does not contain the other', () => {
    useChipRowOverflow.mockReturnValue({ overflowing: true, firstHiddenIndex: 1 });
    renderPicker({
      personExercises: [...exercises(9, { favorite: true, prefix: 'Fav' }), ...exercises(4, { prefix: 'Other' })],
    });

    const labels = screen
      .getAllByRole('button', { name: /Show all/ })
      .map((button) => button.textContent);

    expect(labels).toEqual(['Show all 9 favorites', 'Show all 4 exercises']);
    expect(labels[0].includes(labels[1])).toBe(false);
    expect(labels[1].includes(labels[0])).toBe(false);
  });

  // A chip past the cut is clipped by CSS but still in the DOM. Without inert it stays focusable,
  // stays in the accessibility tree, and still passes Playwright's toBeVisible() -- so "hidden"
  // would be true only to a sighted mouse user.
  it('marks the chips past the cut inert, and only those', () => {
    useChipRowOverflow.mockReturnValue({ overflowing: true, firstHiddenIndex: 2 });
    renderPicker({ personExercises: exercises(4) });

    expect(screen.getByLabelText('Exercise 1')).not.toHaveAttribute('inert');
    expect(screen.getByLabelText('Exercise 2')).not.toHaveAttribute('inert');
    expect(screen.getByLabelText('Exercise 3')).toHaveAttribute('inert');
    expect(screen.getByLabelText('Exercise 4')).toHaveAttribute('inert');
  });

  it('drops the clip and the inert marks when expanded, and restores them on collapse', () => {
    useChipRowOverflow.mockReturnValue({ overflowing: true, firstHiddenIndex: 2 });
    const { container } = renderPicker({ personExercises: exercises(4) });

    expect(container.querySelector('.picker-chip-wrap--clipped')).not.toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Show all 4 exercises' }));
    expect(container.querySelector('.picker-chip-wrap--clipped')).toBeNull();
    expect(screen.getByLabelText('Exercise 4')).not.toHaveAttribute('inert');

    // The control has to survive expansion -- collapsing is the only way back, and the hook
    // reports `overflowing: false` while expanded precisely because nothing is clipped then.
    fireEvent.click(screen.getByRole('button', { name: 'Collapse exercises' }));
    expect(container.querySelector('.picker-chip-wrap--clipped')).not.toBeNull();
    expect(screen.getByLabelText('Exercise 4')).toHaveAttribute('inert');
  });

  // The affordance itself, and the reason it moved: beside the section heading it read as
  // decoration on a label, and it sat nowhere near the place the list actually stops.
  it('puts the disclosure below its list, not up beside the section heading', () => {
    useChipRowOverflow.mockReturnValue({ overflowing: true, firstHiddenIndex: 2 });
    const { container } = renderPicker({ personExercises: exercises(5) });

    const wrap = container.querySelector('.picker-chip-wrap');
    const disclosure = screen.getByRole('button', { name: 'Show all 5 exercises' });
    const heading = screen.getByText('Previously Logged');

    // eslint-disable-next-line no-bitwise
    expect(wrap.compareDocumentPosition(disclosure) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    // eslint-disable-next-line no-bitwise
    expect(heading.compareDocumentPosition(wrap) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  // The clip lands exactly on a row boundary, so a truncated list looks deliberately complete --
  // no half-row peeks out to suggest otherwise. The chevron is what carries "there is more", and
  // flipping it is what makes collapsing read as the inverse rather than a second control.
  it('points the chevron down while collapsed and up while expanded', () => {
    useChipRowOverflow.mockReturnValue({ overflowing: true, firstHiddenIndex: 2 });
    renderPicker({ personExercises: exercises(5) });

    const collapsed = screen.getByRole('button', { name: 'Show all 5 exercises' });
    expect(collapsed.querySelector('svg')).toHaveStyle({ transform: 'none' });

    fireEvent.click(collapsed);

    const expanded = screen.getByRole('button', { name: 'Collapse exercises' });
    expect(expanded.querySelector('svg')).toHaveStyle({ transform: 'rotate(180deg)' });
    expect(expanded).toHaveAttribute('aria-expanded', 'true');
  });

  // The chip truncates with an ellipsis at narrow widths, so the visible text is not a reliable
  // accessible name -- ~40 selectors across both test layers look exercises up by name.
  it('keeps the full exercise name as the chip accessible name', () => {
    useChipRowOverflow.mockReturnValue(NOTHING_HIDDEN);
    const onSelectExercise = vi.fn();
    renderPicker({
      personExercises: [{ id: 7, name: 'Single-Arm Dumbbell Preacher Curl', isFavorite: false }],
      onSelectExercise,
    });

    fireEvent.click(screen.getByRole('button', { name: 'Single-Arm Dumbbell Preacher Curl' }));
    expect(onSelectExercise).toHaveBeenCalledWith(7);
  });
});

// Each chip carries the exercise's picture (2026-12-16). The person's own list (PersonExerciseDto)
// has no `imageKey`, so the picture comes from the CATALOG row by id; one the catalog doesn't hold
// (a household exercise, a catalog not loaded yet) draws ExerciseThumb's dumbbell.
describe('ExercisePicker chip pictures', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useChipRowOverflow.mockReturnValue(NOTHING_HIDDEN);
  });

  it('draws a library exercise’s picture from the catalog row, not the person’s row', () => {
    renderPicker({
      personExercises: [{ id: 5, name: 'Barbell Bench Press', isFavorite: false }],
      catalog: STARTER_CATALOG,
    });
    const chip = screen.getByRole('button', { name: 'Barbell Bench Press' });
    const thumb = chip.querySelector('.exercise-thumb');
    expect(thumb.dataset.thumb).toBe('image');
    expect(thumb.querySelector('img').getAttribute('src')).toMatch(/exercise-images\/barbell-bench-press\.webp$/);
  });

  it('draws the dumbbell for an exercise the catalog has no picture for', () => {
    renderPicker({
      personExercises: [{ id: 99, name: 'My Cable Thing', isFavorite: false }],
      catalog: STARTER_CATALOG,
    });
    const chip = screen.getByRole('button', { name: 'My Cable Thing' });
    expect(chip.querySelector('.exercise-thumb').dataset.thumb).toBe('placeholder');
  });

  // The picture is decoration: the chip is still named by the exercise alone, and the name is the
  // one text a test or a screen reader finds in it.
  it('keeps the picture out of the chip’s accessible name', () => {
    renderPicker({
      personExercises: [{ id: 5, name: 'Barbell Bench Press', isFavorite: false }],
      catalog: STARTER_CATALOG,
    });
    const chip = screen.getByRole('button', { name: 'Barbell Bench Press' });
    expect(chip.querySelector('.exercise-thumb').getAttribute('aria-hidden')).toBe('true');
    expect(chip.querySelector('img').getAttribute('alt')).toBe('');
    expect(within(chip).getByText('Barbell Bench Press').className).toBe('picker-chip-name');
  });
});

// Duet, 2026-12-18 (F4): an invited Max opened his Log page while his dad ran the family routine and
// saw only Start on it. Join is offered above the list, by name, as on the Routines tab.
describe('ExercisePicker: a family routine running on another phone', () => {
  beforeEach(() => {
    vi.mocked(useChipRowOverflow).mockReturnValue(NOTHING_HIDDEN);
    mockNavigate.mockClear();
  });

  it('offers Join for it, naming who and which routine, and opens the follow page', () => {
    const routines = [
      { id: 5, name: 'Legs', family: true },
      { id: 6, name: 'Arms', family: false },
    ];
    const joinableGroups = new Map([['5', { groupKey: 'g-1', routineId: 5, starterName: 'Nate' }]]);
    renderPicker({ routines, joinableGroups, personId: 9 });

    expect(screen.getByText('Nate is doing Legs now')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Join Nate on their phone' }));
    expect(mockNavigate).toHaveBeenCalledWith(expect.stringContaining('g-1'));
    // Start stays on every routine.
    expect(screen.getByRole('button', { name: 'Start Legs' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Start Arms' })).toBeInTheDocument();
  });

  it('offers no Join when nothing is running', () => {
    renderPicker({ routines: [{ id: 5, name: 'Legs', family: true }] });
    expect(screen.queryByRole('button', { name: /^Join/ })).not.toBeInTheDocument();
  });
});
