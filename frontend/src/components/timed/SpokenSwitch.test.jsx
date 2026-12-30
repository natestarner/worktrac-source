import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { speak, stopSpeaking } from '../../lib/native';
import { resetSpokenStepsForTests, speaksSteps } from '../../lib/spokenSteps';
import SpokenSwitch from './SpokenSwitch';

vi.mock('../../lib/native', () => ({ speak: vi.fn(), stopSpeaking: vi.fn() }));

beforeEach(() => {
  localStorage.clear();
  resetSpokenStepsForTests();
  vi.clearAllMocks();
});

it('starts off, speaks as it is turned on, and is remembered on this device', () => {
  render(<SpokenSwitch sample="Next: Lunge" />);
  const control = screen.getByRole('switch', { name: 'Voice cues' });
  expect(control).toHaveAttribute('aria-checked', 'false');

  fireEvent.click(control);
  expect(speak).toHaveBeenCalledWith('Next: Lunge');
  resetSpokenStepsForTests(); // as after a restart
  expect(speaksSteps()).toBe(true);

  fireEvent.click(control);
  expect(stopSpeaking).toHaveBeenCalled();
  expect(speaksSteps()).toBe(false);
});

it('still works for now on a device that can’t store it', () => {
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
    throw new Error('full');
  });
  render(<SpokenSwitch />);
  fireEvent.click(screen.getByRole('switch'));
  expect(screen.getByRole('switch')).toHaveAttribute('aria-checked', 'true');
  vi.restoreAllMocks();
});

it('goes back off and says so in a browser that doesn’t speak', async () => {
  speak.mockResolvedValueOnce(false);
  render(<SpokenSwitch help />);
  fireEvent.click(screen.getByRole('switch'));
  expect(await screen.findByText(/This browser didn’t speak/)).toBeInTheDocument();
  expect(speaksSteps()).toBe(false);

  fireEvent.click(screen.getByRole('switch'));
  expect(screen.queryByText(/didn’t speak/)).toBeNull();
  expect(screen.getByText(/Check your volume and silent mode/)).toBeInTheDocument();
});
