import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { WatchTestCard } from './WatchTest';

const native = vi.hoisted(() => ({
  canRunWatchTest: vi.fn(() => true),
  clearWatchTest: vi.fn(),
  setUpWatchTest: vi.fn(async () => null),
  watchTestResults: vi.fn(),
}));
vi.mock('../../lib/native', () => native);
vi.mock('../../api/client', () => ({ getAuthToken: () => 'token' }));
vi.mock('../../context/AppStateContext', () => ({ useAppState: () => ({ activePersonId: 7 }) }));
vi.mock('../../context/AuthContext', () => ({ useAuth: () => ({ people: [{ id: 7, name: 'Sam' }] }) }));
vi.mock('../../hooks/useExercises', () => ({
  useExercises: () => ({ exercises: [{ id: 1, name: 'Plank', trackingType: 'duration' }, { id: 2, name: 'Squat', trackingType: 'strength' }] }),
}));

beforeEach(() => {
  localStorage.clear();
  native.watchTestResults.mockResolvedValue({ sets: [], watchAppInstalled: true });
});

it('turns on for the person on screen, with an exercise counted in reps', async () => {
  render(<WatchTestCard />);
  fireEvent.click(screen.getByRole('button', { name: 'Turn on for Sam' }));
  expect(await screen.findByText(/logs a set for Sam, Squat/)).toBeInTheDocument();
  expect(native.setUpWatchTest).toHaveBeenCalledWith(expect.objectContaining({ personId: 7, exerciseId: 2 }));
});

it('says when a set reached Huddle and that the iPhone was locked', async () => {
  native.watchTestResults.mockResolvedValue({
    watchAppInstalled: true,
    sets: [{ key: 'a', number: 3, tappedAt: 100, receivedAt: 100.4, route: 'message', locked: true, appState: 'background',
      processAge: 900, savedAt: 101.5, savedLocked: true, savedBy: 'straight away' }],
  });
  render(<WatchTestCard />);
  expect(await screen.findByText(/in Huddle after 1.5s, straight away, still locked/)).toBeInTheDocument();
});

it('shows nothing outside the iPhone app', () => {
  native.canRunWatchTest.mockReturnValueOnce(false);
  const { container } = render(<WatchTestCard />);
  expect(container).toBeEmptyDOMElement();
});
