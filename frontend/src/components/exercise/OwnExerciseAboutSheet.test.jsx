import { onlineManager } from '@tanstack/react-query';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import OwnExerciseAboutSheet from './OwnExerciseAboutSheet';
import { lookUpVideo, updateExercisePicture, updateExerciseVideo } from '../../api/exercises';
import { renderWithQuery } from '../../test/queryWrapper';

vi.mock('../../api/exercises', () => ({ lookUpVideo: vi.fn(), updateExercisePicture: vi.fn(), updateExerciseVideo: vi.fn() }));
vi.mock('../../context/AuthContext', () => ({ useAuth: () => ({ account: { vocab: { account: 'practice' } } }) }));
let own = null;
vi.mock('../../hooks/useExercises', () => ({
  useExercises: () => ({
    exercises: [
      { id: 101, name: 'Air Squat', isGlobal: true, imageKey: 'air-squat' },
      { id: 102, name: 'Barbell Back Squat', isGlobal: true, imageKey: 'barbell-back-squat' },
      ...(own ? [own] : []),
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
    const onSaved = vi.fn();
    const onClose = vi.fn();
    const utils = renderWithQuery(
      <MemoryRouter>
        <OwnExerciseAboutSheet
          exercise={{ id: 9, name: 'Strict Squat', isGlobal: false, createdByYou: true }}
          picture={{ name: 'Strict Squat', imageKey }}
          muscles={{ primary: ['quads'], secondary: [] }}
          bodyFigure={null}
          onChooseFigure={vi.fn()}
          onSaved={onSaved}
          onClose={onClose}
          {...props}
        />
      </MemoryRouter>,
    );
    return { onSaved, onClose, ...utils };
  }
  const change = () => screen.getByRole('button', { name: 'Change picture' });
  const src = () => change().querySelector('img')?.getAttribute('src');
  const pick = (name) => fireEvent.click(screen.getAllByRole('button', { name })[0]);

  it('saves the picture chosen, and hands back the saved row', async () => {
    const updated = { id: 9, imageKey: 'barbell-back-squat' };
    updateExercisePicture.mockResolvedValue(updated);
    const { onSaved } = renderSheet();
    // The pencil on its corner is all that says it can be changed (Nate, 2026-12-27).
    expect(change().querySelector('.exercise-about-picture-cue svg')).toBeTruthy();
    fireEvent.click(change());
    pick('Barbell Back Squat');

    // Back on the muscles, on the picture that opened the picker, showing the new one at once.
    expect(screen.getByRole('heading', { name: 'Strict Squat' })).toBeTruthy();
    expect(change()).toHaveFocus();
    expect(src()).toMatch(/barbell-back-squat/);
    await waitFor(() => expect(updateExercisePicture).toHaveBeenCalledWith(9, 'barbell-back-squat'));
    await waitFor(() => expect(onSaved).toHaveBeenCalledWith(updated));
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

  // The how-to video (Nate, 2026-12-28): added here by whoever manages the household's exercises, looked up and
  // played before it is saved.
  describe('its how-to video', () => {
    const JESS = { provider: 'youtube', videoId: 'kX3sQm8LpZw', startSeconds: 12, sourceLabel: 'Jess Moreno', tall: false, shared: false };
    const LINK = 'https://youtu.be/kX3sQm8LpZw?t=12';
    const refusal = (status, message) => Object.assign(new Error(message), { status });
    const field = () => screen.getByLabelText('YouTube link');
    const save = () => screen.getByRole('button', { name: 'Save' });
    const paste = (text) => fireEvent.paste(field(), { clipboardData: { getData: () => text } });
    beforeEach(() => {
      own = { id: 9, name: 'Strict Squat', isGlobal: false, video: null };
    });
    afterEach(() => {
      own = null;
    });

    it('has no row for somebody who may change only the picture', () => {
      renderSheet();
      expect(screen.queryByRole('button', { name: /how-to video/ })).toBeNull();
    });

    it('looks up a pasted link at once, plays it, and saves it', async () => {
      lookUpVideo.mockResolvedValue(JESS);
      const updated = { ...own, video: JESS };
      updateExerciseVideo.mockResolvedValue(updated);
      const { onSaved } = renderSheet({ canChangeVideo: true });
      fireEvent.click(screen.getByRole('button', { name: 'Add a how-to video' }));
      expect(screen.getByRole('heading', { name: 'Add a how-to video' })).toBeTruthy();
      expect(field()).toHaveFocus();
      expect(save()).toBeDisabled();

      paste(` ${LINK} `);
      expect(await screen.findByRole('button', { name: 'Play the video' })).toBeTruthy();
      expect(lookUpVideo).toHaveBeenCalledWith(LINK);
      expect(screen.getByText('Video: Jess Moreno on YouTube.')).toBeTruthy();
      expect(screen.getByText('Everyone in your practice who has this exercise sees it.')).toBeTruthy();

      fireEvent.click(save());
      await waitFor(() => expect(onSaved).toHaveBeenCalledWith(updated));
      expect(updateExerciseVideo).toHaveBeenCalledWith(9, LINK);
      // Back on the muscles, on the row it was opened from.
      expect(await screen.findByRole('heading', { name: 'Strict Squat' })).toBeTruthy();
      expect(screen.getByRole('button', { name: 'Add a how-to video' })).toHaveFocus();
    });

    it('says in the field why a link can’t be used, and won’t save it', async () => {
      lookUpVideo.mockRejectedValue(refusal(400, "That isn't a YouTube video link."));
      renderSheet({ canChangeVideo: true });
      fireEvent.click(screen.getByRole('button', { name: 'Add a how-to video' }));
      fireEvent.change(field(), { target: { value: 'instagram.com/reel/C9x2b' } });
      expect(lookUpVideo).not.toHaveBeenCalled(); // still typing
      expect(await screen.findByText("That isn't a YouTube video link.")).toBeTruthy();
      expect(field()).toHaveAttribute('aria-invalid', 'true');
      expect(save()).toBeDisabled();
      expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
    });

    it('asks again when YouTube didn’t answer', async () => {
      lookUpVideo.mockRejectedValueOnce(refusal(503, 'Service unavailable')).mockResolvedValue(JESS);
      renderSheet({ canChangeVideo: true });
      fireEvent.click(screen.getByRole('button', { name: 'Add a how-to video' }));
      paste(LINK);
      expect(await screen.findByText("Couldn't reach YouTube. Try again.")).toBeTruthy();
      fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
      expect(await screen.findByRole('button', { name: 'Play the video' })).toBeTruthy();
      expect(save()).toBeEnabled();
    });

    it('shows whose it is, and takes it off', async () => {
      own.video = JESS;
      updateExerciseVideo.mockResolvedValue({ ...own, video: null });
      renderSheet({ canChangeVideo: true });
      const row = screen.getByRole('button', { name: 'Change the how-to video. Jess Moreno on YouTube' });
      fireEvent.click(row);
      expect(field()).toHaveValue('youtu.be/kX3sQm8LpZw?t=12');
      expect(field()).not.toHaveFocus(); // no keyboard over the player
      expect(screen.getByRole('button', { name: 'Play the video' })).toBeTruthy();
      expect(save()).toBeDisabled(); // nothing to save yet
      fireEvent.click(screen.getByRole('button', { name: 'Remove the video' }));
      await waitFor(() => expect(updateExerciseVideo).toHaveBeenCalledWith(9, null));
      expect(lookUpVideo).not.toHaveBeenCalled();
    });

    it('says when it can’t be played any more, and lets it be taken off', () => {
      own.videoUnavailable = true;
      renderSheet({ canChangeVideo: true });
      fireEvent.click(screen.getByRole('button', { name: /can’t be played any more/ }));
      expect(field()).toHaveValue('');
      expect(screen.getByRole('button', { name: 'Remove the video' })).toBeEnabled();
    });

    it('keeps what was typed when the save fails, and says so', async () => {
      lookUpVideo.mockResolvedValue(JESS);
      updateExerciseVideo.mockRejectedValue(refusal(500, 'boom'));
      renderSheet({ canChangeVideo: true });
      fireEvent.click(screen.getByRole('button', { name: 'Add a how-to video' }));
      paste(LINK);
      await waitFor(() => expect(save()).toBeEnabled());
      fireEvent.click(save());
      expect(await screen.findByText("Your video didn't save. Try again.")).toBeTruthy();
      expect(field()).toHaveValue(LINK);
      expect(showToast).not.toHaveBeenCalled();
    });

    it('does not open offline', () => {
      onlineManager.setOnline(false);
      renderSheet({ canChangeVideo: true });
      fireEvent.click(screen.getByRole('button', { name: 'Add a how-to video' }));
      expect(screen.queryByLabelText('YouTube link')).toBeNull();
      expect(screen.getByText('Changing the picture or the video needs a connection.')).toBeTruthy();
    });
  });
});
