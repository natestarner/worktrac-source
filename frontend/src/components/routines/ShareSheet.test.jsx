import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderWithQuery } from '../../test/queryWrapper';
import ShareSheet from './ShareSheet';
import { shareRoutine, stopSharingRoutine } from '../../api/shared';
import { useSharedRoutine } from '../../hooks/useSharedRoutine';
import { useExercises } from '../../hooks/useExercises';
import { copyText } from '../../lib/copyText';

vi.mock('../../api/shared', () => ({ shareRoutine: vi.fn(), stopSharingRoutine: vi.fn() }));
vi.mock('../../hooks/useSharedRoutine', () => ({ useSharedRoutine: vi.fn() }));
vi.mock('../../hooks/useExercises', () => ({ useExercises: vi.fn() }));
vi.mock('../../lib/copyText', () => ({ copyText: vi.fn() }));
vi.mock('../../lib/native', async (importOriginal) => ({ ...(await importOriginal()), canShareLink: () => false }));
vi.mock('../../hooks/useGatedMutation', () => ({
  useGatedMutation: () => ({
    pending: false,
    run: (fn) => async (...args) => {
      try {
        return await fn(...args);
      } catch {
        return undefined;
      }
    },
  }),
}));

// The share sheet (Duet loop 2): opening it turns the link on; Copy link always works or says how;
// the preview is what the link itself shows; Stop sharing turns it off.

const ROUTINE = { id: 5, name: "Pat's Push Day", exercises: [{ exerciseId: 40 }] };
const LINK = { code: 'AbCdE12345', url: 'http://nate-alienware:3014/r/AbCdE12345' };

function open(onClose = vi.fn()) {
  renderWithQuery(<ShareSheet routine={ROUTINE} personId={7} onClose={onClose} />);
  return onClose;
}

describe('ShareSheet', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    shareRoutine.mockResolvedValue(LINK);
    stopSharingRoutine.mockResolvedValue(undefined);
    useSharedRoutine.mockReturnValue({ routine: null });
    useExercises.mockReturnValue({ exercises: [{ id: 40, isGlobal: false, video: null }] });
  });

  it('turns the link on when it opens and shows the server\'s URL', async () => {
    open();
    expect(await screen.findByLabelText('Routine link')).toHaveTextContent(LINK.url);
    expect(shareRoutine).toHaveBeenCalledWith(7, 5);
    expect(screen.getByText(/sets and reps, times and step notes\. Not your history or weights\./)).toBeInTheDocument();
  });

  it('says your how-to videos go with it, when it has one', async () => {
    const said = /People who add it get your how-to videos too\./;
    const { unmount } = renderWithQuery(<ShareSheet routine={ROUTINE} personId={7} onClose={vi.fn()} />);
    await screen.findByLabelText('Routine link');
    expect(screen.queryByText(said)).toBeNull();
    unmount();
    useExercises.mockReturnValue({ exercises: [{ id: 40, isGlobal: false, video: { provider: 'youtube', videoId: 'kX3sQm8LpZw' } }] });
    open();
    expect(await screen.findByText(said)).toBeInTheDocument();
  });

  it('says an older link does not show sets and reps, and how to get one that does', async () => {
    shareRoutine.mockResolvedValue({ ...LINK, targets: false });
    open();
    expect(await screen.findByText(/it doesn’t show your sets and reps\. For one that does, stop sharing, then share it again\./)).toBeInTheDocument();
  });

  it('says the link is not ready, with Try again, when turning it on fails', async () => {
    shareRoutine.mockRejectedValueOnce(new Error('boom'));
    open();
    expect(await screen.findByText("The link isn't ready.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByLabelText('Routine link')).toBeInTheDocument();
  });

  it('Copy link says it copied', async () => {
    copyText.mockResolvedValue(true);
    open();
    fireEvent.click(await screen.findByRole('button', { name: 'Copy link' }));
    expect(await screen.findByText('Link copied.')).toBeInTheDocument();
    expect(copyText).toHaveBeenCalledWith(LINK.url);
  });

  it('when copying fails, selects the link and says to copy it from there', async () => {
    copyText.mockResolvedValue(false);
    open();
    fireEvent.click(await screen.findByRole('button', { name: 'Copy link' }));
    expect(await screen.findByText("Couldn't copy. The link is selected: copy it from there.")).toBeInTheDocument();
    expect(window.getSelection().toString()).toBe(LINK.url);
  });

  it('previews what the link shows, step notes included', async () => {
    useSharedRoutine.mockImplementation((code) =>
      code === LINK.code
        ? {
            routine: {
              name: "Pat's Push Day",
              routineType: 'timed',
              rounds: 1,
              exercises: [
                { exerciseName: 'Push-up', stepMode: 'countdown', durationSeconds: 40, note: 'Elbows in' },
                { exerciseName: 'Plank', stepMode: 'until_done' },
              ],
            },
          }
        : { routine: null },
    );
    open();
    const preview = await screen.findByRole('region', { name: 'What the link shows' });
    expect(preview).toHaveTextContent('Push-up');
    expect(preview).toHaveTextContent('Elbows in');
    expect(preview).toHaveTextContent('Until done');
  });

  it('Stop sharing turns the link off and closes', async () => {
    const onClose = open();
    fireEvent.click(await screen.findByRole('button', { name: 'Stop sharing' }));
    await waitFor(() => expect(onClose).toHaveBeenCalledWith('stopped'));
    expect(stopSharingRoutine).toHaveBeenCalledWith(7, 5);
  });

  it('a failed stop keeps the sheet open', async () => {
    stopSharingRoutine.mockRejectedValueOnce(new Error('boom'));
    const onClose = open();
    const stop = await screen.findByRole('button', { name: 'Stop sharing' });
    await act(async () => {
      fireEvent.click(stop);
    });
    await waitFor(() => expect(stopSharingRoutine).toHaveBeenCalled());
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Stop sharing' })).toBeInTheDocument();
  });
});
