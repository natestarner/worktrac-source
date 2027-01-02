import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import RoutineCard from './RoutineCard';
import { useAuth } from '../../context/AuthContext';
import { useStatsFromHistory } from '../../hooks/useStatsFromHistory';
import { useAccountAccess } from '../../hooks/useAccountAccess';
import { facts } from '../../test/facts';

vi.mock('../../context/AuthContext', () => ({ useAuth: vi.fn() }));
vi.mock('../../hooks/useStatsFromHistory', () => ({ useStatsFromHistory: vi.fn(() => ({ status: 'loading' })) }));
vi.mock('../../hooks/useRoutines', () => ({ useRoutines: vi.fn(() => ({ everyRoutine: [] })) }));
vi.mock('../../hooks/useAccountAccess', () => ({ useAccountAccess: vi.fn() }));

// The routines list hand-off (loop 1, Dec 20, 2026): one card for the Routines list and the Log page.

const pushDay = {
  id: 1,
  name: 'Push day',
  timesDone: 0,
  exercises: [
    { exerciseId: 1, exerciseName: 'Push-up' },
    { exerciseId: 2, exerciseName: 'Sled Push' },
  ],
};
// One library exercise with a picture; the other is the household's own, with none.
const exerciseById = new Map([
  [1, { id: 1, name: 'Push-up', imageKey: 'push-up' }],
  [2, { id: 2, name: 'Sled Push' }],
]);

function renderCard(props = {}) {
  const handlers = { onOpen: vi.fn(), onStart: vi.fn(), onMenu: vi.fn() };
  const { container } = render(
    <RoutineCard routine={pushDay} personId={7} exerciseById={exerciseById} {...handlers} {...props} />,
  );
  return { ...handlers, container };
}

// What the line above the name says, in order.
const typeLine = (container) => [...container.querySelectorAll('.type-line > span, .type-line-lead > span')]
  .filter((el) => !el.classList.contains('type-line-lead'))
  .map((el) => el.textContent);

describe('RoutineCard', () => {
  beforeEach(() => {
    useAuth.mockReturnValue({ account: {}, people: [{ id: 7, name: 'Sam' }, { id: 8, name: 'Nate' }] });
    useAccountAccess.mockReturnValue({ canWritePerson: () => true });
  });

  it('opens the page from its name, starts from Start, and opens ⋯', () => {
    const { onOpen, onStart, onMenu } = renderCard();
    fireEvent.click(screen.getByRole('button', { name: 'Push day' }));
    expect(onOpen).toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Start Push day' }));
    expect(onStart).toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'More: Push day' }));
    expect(onMenu).toHaveBeenCalled();
  });

  it('says its size, how it plays and when it was last done', () => {
    renderCard();
    expect(screen.getByText(facts('2\u00a0exercises · Self-paced'))).toBeInTheDocument();
    expect(screen.getByText('Not done yet')).toBeInTheDocument();
  });

  it('shows the exercises as one item for a screen reader', () => {
    renderCard();
    expect(screen.getByRole('img', { name: '2 exercises: Push-up, Sled Push' })).toBeInTheDocument();
  });

  it('draws a picture where there is one and initials where there is none', () => {
    const { container } = render(
      <RoutineCard routine={pushDay} personId={7} exerciseById={exerciseById} onOpen={vi.fn()} onStart={vi.fn()} />,
    );
    const drawings = [...container.querySelectorAll('.routine-drawing')];
    expect(drawings.map((d) => d.dataset.drawing)).toEqual(['image', 'initials']);
    expect(drawings[1]).toHaveTextContent('SP');
  });

  // A picture this build doesn't ship, or offline on the web one never shown here: the same onError
  // fallback as ExerciseThumb, never a connectivity check.
  it('falls back to initials when a picture fails to load', () => {
    const { container } = render(
      <RoutineCard routine={pushDay} personId={7} exerciseById={exerciseById} onOpen={vi.fn()} onStart={vi.fn()} />,
    );
    fireEvent.error(container.querySelector('.routine-drawing img'));
    expect(container.querySelector('.routine-drawing')).toHaveTextContent('PU');
    expect(container.querySelector('.routine-drawing img')).toBeNull();
  });

  // Nate, 2026-12-30.
  it('shows a small cover photo before the drawings when it has one, and Huddle’s logo beside its name', () => {
    const cover = { small: 'https://photos.test/a-600.jpg', large: 'https://photos.test/a.jpg', width: 1600, height: 900, framings: {} };
    const { container } = renderCard({ routine: { ...pushDay, cover, sourceName: 'Huddle' } });
    expect(container.querySelector('.card-cover + .routine-drawings')).not.toBeNull();
    expect(container.querySelector('.card-cover img')).toHaveAttribute('src', cover.small);
    expect(container.querySelector('.type-line-mark')).not.toBeNull();
  });

  it('has neither on a routine from somebody else with no cover', () => {
    const { container } = renderCard({ routine: { ...pushDay, sourceName: 'Riley S.' } });
    expect(container.querySelector('.card-cover, .type-line-mark')).toBeNull();
  });

  it('marks the repeating part of a timed routine with its rounds', () => {
    const circuit = {
      ...pushDay,
      routineType: 'timed',
      rounds: 3,
      exercises: [
        { exerciseId: 1, exerciseName: 'Push-up', stepMode: 'countdown', durationSeconds: 30 },
        { exerciseId: 3, exerciseName: 'Burpee', stepMode: 'countdown', durationSeconds: 30 },
        { exerciseId: 2, exerciseName: 'Sled Push', section: 'cooldown', stepMode: 'until_done' },
      ],
    };
    const { container } = render(
      <RoutineCard routine={circuit} personId={7} exerciseById={exerciseById} onOpen={vi.fn()} onStart={vi.fn()} />,
    );
    // A repeat icon and the count on the orange line (Duet loop 5, N3).
    expect(container.querySelector('.routine-drawings-times')).toHaveTextContent(/^×3$/);
    expect(container.querySelector('.routine-drawings-times svg')).not.toBeNull();
    expect(container.querySelectorAll('.routine-drawings-group')).toHaveLength(2);
    expect(container.querySelector('.routine-card-facts')).toHaveTextContent('· Timed');
  });

  it('never shows rounds on a standard routine', () => {
    const { container } = renderCard({ routine: { ...pushDay, rounds: 3 } });
    expect(container.querySelector('.routine-drawings-times')).toBeNull();
  });

  // Whose it is, with a lock, where Start would be (Duet loop 5, N23).
  it("shows the owner's routine with a lock, and no Start, for someone this login cannot log for", () => {
    useAccountAccess.mockReturnValue({ canWritePerson: () => false });
    const { container } = renderCard();
    expect(container.querySelector('.routine-card-viewonly')).toHaveTextContent('Sam’s routine');
    expect(container.querySelector('.routine-card-viewonly svg')).not.toBeNull();
    expect(screen.queryByRole('button', { name: 'Start Push day' })).toBeNull();
  });

  it('says View only when the person is not one this device knows by name', () => {
    useAccountAccess.mockReturnValue({ canWritePerson: () => false });
    const { container } = renderCard({ personId: 99 });
    expect(container.querySelector('.routine-card-viewonly')).toHaveTextContent('View only');
  });

  // The routine already in this phone's player: its row opens it, and Start would start it over.
  it('shows no Start when given none', () => {
    renderCard({ onStart: null });
    expect(screen.queryByRole('button', { name: /^Start/ })).toBeNull();
  });

  it('offers no ⋯ without onMenu (the Log page)', () => {
    renderCard({ onMenu: undefined });
    expect(screen.queryByRole('button', { name: 'More: Push day' })).toBeNull();
  });

  // No initials circles (Duet loop 5, N4): History keeps the names.
  it('names who manages a family routine, with no faces of who did it together', () => {
    const family = {
      ...pushDay,
      family: true,
      managedByName: 'Nate',
      managedByYou: false,
      timesDone: 2,
      lastDoneAt: new Date().toISOString(),
      lastTogether: [8, 7],
    };
    const { container } = renderCard({ routine: family });
    expect(screen.getByText('Family')).toBeInTheDocument();
    expect(screen.getByText('Managed by Nate')).toBeInTheDocument();
    expect(container.querySelector('.routine-card-faces')).toBeNull();
    expect(container.querySelector('.routine-card-last')).toHaveTextContent(/^Done today$/);
  });

  it('says "Started today" when this person’s own workout stopped early, and "Done today" until History is here', () => {
    const today = { ...pushDay, timesDone: 1, lastDoneAt: new Date().toISOString() };
    const did = (...ids) => ({
      status: 'ready',
      history: [{ id: 1, startedAt: new Date().toISOString(), runs: [{ routineId: 1 }], entries: ids.map((exerciseId) => ({ exerciseId, sets: [{ reps: 5 }] })) }],
    });
    useStatsFromHistory.mockReturnValueOnce({ status: 'loading' });
    expect(renderCard({ routine: today }).container.querySelector('.routine-card-last')).toHaveTextContent(/^Done today$/);
    useStatsFromHistory.mockReturnValueOnce(did(1));
    expect(renderCard({ routine: today }).container.querySelector('.routine-card-last')).toHaveTextContent(/^Started today$/);
    useStatsFromHistory.mockReturnValueOnce(did(1, 2));
    expect(renderCard({ routine: today }).container.querySelector('.routine-card-last')).toHaveTextContent(/^Done today$/);
    expect(useStatsFromHistory).toHaveBeenLastCalledWith(7);
  });

  describe('the line above the name', () => {
    const muscled = new Map([
      [1, { id: 1, name: 'Push-up', primaryMuscles: ['chest'] }],
      [2, { id: 2, name: 'Sled Push', primaryMuscles: ['quads'] }],
    ]);

    it('says what kind of workout it is, then one more tag, and counts the rest', () => {
      const { container } = renderCard({ exerciseById: muscled, routine: { ...pushDay, tags: ['Hotel', 'HIIT', 'Travel'] } });
      expect(typeLine(container)).toEqual(['Full body', 'HIIT', '+2and 2 more tags']);
    });

    it('gives a family routine from Huddle its place, and leaves Shared and Managed by to its page', () => {
      const routine = { ...pushDay, family: true, sourceName: 'Huddle', managedByName: 'Nate', shareCode: 'abc', tags: ['Hotel'] };
      const { container } = renderCard({ exerciseById: muscled, routine });
      expect(typeLine(container)).toEqual(['Full body', '+1and 1 more tag', 'Family', 'From Huddle']);
    });

    it('says a link is on, except on the Log page', () => {
      const routine = { ...pushDay, shareCode: 'abc' };
      expect(typeLine(renderCard({ exerciseById: muscled, routine }).container)).toEqual(['Full body', 'Shared']);
      expect(typeLine(renderCard({ exerciseById: muscled, routine, onMenu: undefined }).container)).toEqual(['Full body']);
    });

    it('is not there when there is nothing to say (exercises nobody has given muscles, no tags)', () => {
      expect(renderCard().container.querySelector('.type-line')).toBeNull();
    });
  });

  it('shows the Join or in-player row the caller passes, above the last line', () => {
    const { container } = render(
      <RoutineCard routine={pushDay} personId={7} exerciseById={exerciseById} onOpen={vi.fn()} onStart={vi.fn()}>
        <p>Nate is doing this now</p>
      </RoutineCard>,
    );
    const above = container.querySelector('.routine-card-above');
    expect(above).toHaveTextContent('Nate is doing this now');
    // eslint-disable-next-line no-bitwise
    expect(above.compareDocumentPosition(container.querySelector('.routine-card-foot')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
});
