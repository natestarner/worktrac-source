import { onlineManager } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import OwnExerciseAboutSheet from './OwnExerciseAboutSheet';
import { updateExercisePicture } from '../../api/exercises';

vi.mock('../../api/exercises', () => ({ updateExercisePicture: vi.fn() }));
vi.mock('../../hooks/useExercises', () => ({
  useExercises: () => ({
    exercises: [
      { id: 101, name: 'Air Squat', isGlobal: true, imageKey: 'air-squat' },
      { id: 102, name: 'Barbell Back Squat', isGlobal: true, imageKey: 'barbell-back-squat' },
    ],
  }),
}));
const showToast = vi.fn();
vi.mock('../../context/UIContext', () => ({ useUI: () => ({ showToast }) }));

// The picture in "About this exercise" on the Log screen, for whoever may change it: an online-only
// edit saved on choosing, handing the server's row back so the caller can update the cached catalog.
describe('OwnExerciseAboutSheet', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    onlineManager.setOnline(true);
  });
  afterEach(() => onlineManager.setOnline(true));

  function renderSheet({ imageKey = 'air-squat', ...props } = {}) {
    const onPictureSaved = vi.fn();
    const onClose = vi.fn();
    const utils = render(
      <MemoryRouter>
        <OwnExerciseAboutSheet
          exercise={{ id: 9, name: 'Strict Squat', isGlobal: false, createdByYou: true }}
          picture={{ name: 'Strict Squat', imageKey }}
          muscles={{ primary: ['quads'], secondary: [] }}
          bodyFigure={null}
          onChooseFigure={vi.fn()}
          onPictureSaved={onPictureSaved}
          onClose={onClose}
          {...props}
        />
      </MemoryRouter>,
    );
    return { onPictureSaved, onClose, ...utils };
  }
  const change = () => screen.getByRole('button', { name: 'Change picture' });
  const src = () => change().querySelector('img')?.getAttribute('src');
  const pick = (name) => fireEvent.click(screen.getAllByRole('button', { name })[0]);

  it('saves the picture chosen, and hands back the saved row', async () => {
    const updated = { id: 9, imageKey: 'barbell-back-squat' };
    updateExercisePicture.mockResolvedValue(updated);
    const { onPictureSaved } = renderSheet();
    // The pencil on its corner is all that says it can be changed (Nate, 2026-12-27).
    expect(change().querySelector('.exercise-about-picture-cue svg')).toBeTruthy();
    fireEvent.click(change());
    pick('Barbell Back Squat');

    // Back on the muscles, on the picture that opened the picker, showing the new one at once.
    expect(screen.getByRole('heading', { name: 'Strict Squat' })).toBeTruthy();
    expect(change()).toHaveFocus();
    expect(src()).toMatch(/barbell-back-squat/);
    await waitFor(() => expect(updateExercisePicture).toHaveBeenCalledWith(9, 'barbell-back-squat'));
    await waitFor(() => expect(onPictureSaved).toHaveBeenCalledWith(updated));
  });

  it('goes back to the saved picture, and says so in the sheet, when the save fails', async () => {
    updateExercisePicture.mockRejectedValue(Object.assign(new Error('boom'), { status: 500 }));
    renderSheet();
    fireEvent.click(change());
    pick('Kettlebell');
    expect(await screen.findByRole('alert')).toHaveTextContent("Your picture didn't save. Try again.");
    expect(src()).toMatch(/air-squat/);
    // The toast would be behind the sheet.
    expect(showToast).not.toHaveBeenCalled();
  });

  it('says so in a toast when the save fails after the sheet has closed', async () => {
    let fail;
    updateExercisePicture.mockReturnValue(new Promise((_, reject) => (fail = reject)));
    const { unmount } = renderSheet();
    fireEvent.click(change());
    pick('Kettlebell');
    unmount();
    fail(Object.assign(new Error('boom'), { status: 500 }));
    await waitFor(() => expect(showToast).toHaveBeenCalledWith("Your picture didn't save. Try again.", { tone: 'error' }));
  });

  it('goes back to the muscles, not out of the sheet, from the picker', () => {
    const { onClose } = renderSheet();
    fireEvent.click(change());
    expect(screen.getByRole('heading', { name: 'Choose a picture' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(change()).toHaveFocus();
    expect(onClose).not.toHaveBeenCalled();
    expect(updateExercisePicture).not.toHaveBeenCalled();
  });

  it('offers to add one where there is none', () => {
    renderSheet({ imageKey: null });
    expect(screen.getByRole('button', { name: 'Add picture' })).toBeEnabled();
  });

  it('does not open offline, and says why', () => {
    onlineManager.setOnline(false);
    renderSheet();
    expect(change()).toHaveAttribute('aria-disabled', 'true');
    fireEvent.click(change());
    expect(screen.queryByRole('heading', { name: 'Choose a picture' })).toBeNull();
    expect(screen.getByText('Changing the picture needs a connection.')).toBeTruthy();
  });

  it('waits for an exercise that has not reached the server', () => {
    renderSheet({ synced: false });
    expect(change()).toHaveAttribute('aria-disabled', 'true');
  });
});
