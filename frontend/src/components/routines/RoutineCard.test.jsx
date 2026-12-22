import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import RoutineCard from './RoutineCard';
import { useAuth } from '../../context/AuthContext';
import { useAccountAccess } from '../../hooks/useAccountAccess';

vi.mock('../../context/AuthContext', () => ({ useAuth: vi.fn() }));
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

  it('says the meta line and the last line', () => {
    renderCard();
    expect(screen.getByText('2 exercises')).toBeInTheDocument();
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

  it('marks the repeating part of a timed routine with its rounds', () => {
    const circuit = {
      ...pushDay,
      routineType: 'timed',
      rounds: 3,
      exercises: [
        { exerciseId: 1, exerciseName: 'Push-up', stepMode: 'countdown', durationSeconds: 30 },
        { exerciseId: 2, exerciseName: 'Sled Push', section: 'cooldown', stepMode: 'until_done' },
      ],
    };
    const { container } = render(
      <RoutineCard routine={circuit} personId={7} exerciseById={exerciseById} onOpen={vi.fn()} onStart={vi.fn()} />,
    );
    // A repeat icon and the count on the orange line (Duet loop 5, N3).
    expect(container.querySelector('.routine-drawings-times')).toHaveTextContent(/^3$/);
    expect(container.querySelector('.routine-drawings-times svg')).not.toBeNull();
    expect(container.querySelectorAll('.routine-drawings-group')).toHaveLength(2);
    expect(screen.getByText('Timed')).toBeInTheDocument();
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

  it('tags every routine with how it plays: Self-paced unless Timed (N5)', () => {
    renderCard();
    expect(screen.getByText('Self-paced')).toBeInTheDocument();
    expect(screen.queryByText('Timed')).toBeNull();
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
