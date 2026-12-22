import { act, renderHook } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { expect, it, vi } from 'vitest';
import { useExerciseScreen } from './useExerciseScreen';
import { LOG_PATH } from './searchRoute';

const setLastLogPath = vi.fn();
vi.mock('../../context/AppStateContext', () => ({ useAppState: () => ({ setLastLogPath }) }));

// Deleting the exercise on screen left the Log tab opening on the one that was gone (Duet loop 6).
it('forgets a deleted exercise, so the Log tab opens on the Log page', () => {
  const { result } = renderHook(() => ({ screen: useExerciseScreen(), location: useLocation() }), {
    wrapper: ({ children }) => <MemoryRouter initialEntries={['/app/log/exercise/9']}>{children}</MemoryRouter>,
  });
  expect(String(result.current.screen.exerciseId)).toBe('9');
  act(() => result.current.screen.leaveDeletedExercise());
  expect(setLastLogPath).toHaveBeenCalledWith(LOG_PATH);
  expect(result.current.location.pathname).toBe(LOG_PATH);
});
