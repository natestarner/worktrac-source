import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import AdminVideos from './AdminVideos';
import { getLibraryVideos, getTurnedOffVideos, turnOffVideo, turnOnVideo } from '../../api/admin';

vi.mock('../../api/admin', () => ({
  getLibraryVideos: vi.fn(),
  getTurnedOffVideos: vi.fn(),
  turnOffVideo: vi.fn(),
  turnOnVideo: vi.fn(),
}));
const showToast = vi.fn();
vi.mock('../../context/UIContext', () => ({ useUI: () => ({ showToast }) }));

describe('AdminVideos', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    getTurnedOffVideos.mockResolvedValue([]);
  });

  it('says how much of the library has a video, and lists what does not', async () => {
    getLibraryVideos.mockResolvedValue({
      libraryCount: 213,
      withVideoCount: 79,
      missing: [
        { exerciseId: 1, name: 'Hammer Curl', reason: 'none', videoId: null, checkedAt: null, peopleUsing: 4 },
        {
          exerciseId: 2,
          name: 'Barbell Bench Press',
          reason: 'unavailable',
          videoId: 'tuwHzzPdaGc',
          checkedAt: '2026-11-06T04:30:00Z',
          peopleUsing: 9,
        },
      ],
    });
    render(<AdminVideos />);

    expect(await screen.findByText(/79 of 213 library exercises have a how-to video/)).toBeInTheDocument();
    expect(screen.getByText('Hammer Curl')).toBeInTheDocument();
    expect(screen.getByText('No video yet')).toBeInTheDocument();
    // A hidden video names its dead id and links to it, so it can be checked and replaced.
    expect(screen.getByText('Hidden')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'tuwHzzPdaGc' })).toHaveAttribute(
      'href',
      'https://www.youtube.com/watch?v=tuwHzzPdaGc',
    );
  });

  it('says so when every library exercise has a video', async () => {
    getLibraryVideos.mockResolvedValue({ libraryCount: 3, withVideoCount: 3, missing: [] });
    render(<AdminVideos />);
    expect(await screen.findByText('Every library exercise has a video.')).toBeInTheDocument();
  });

  // What a report is answered with (Nate, 2026-12-28): one list of videos nobody can use.
  it('turns a video off by its link, and back on', async () => {
    getLibraryVideos.mockResolvedValue({ libraryCount: 3, withVideoCount: 3, missing: [] });
    turnOffVideo.mockResolvedValue(undefined);
    turnOnVideo.mockResolvedValue(undefined);
    render(<AdminVideos />);
    expect(await screen.findByText('No video is turned off.')).toBeInTheDocument();

    getTurnedOffVideos.mockResolvedValue([{ videoId: 'kX3sQm8LpZw', turnedOffAt: '2026-12-28T04:00:00Z', turnedOffBy: 'admin@example.com', exercises: 3 }]);
    fireEvent.change(screen.getByLabelText('Video to turn off'), { target: { value: ' https://youtu.be/kX3sQm8LpZw ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Turn off' }));
    await waitFor(() => expect(turnOffVideo).toHaveBeenCalledWith('https://youtu.be/kX3sQm8LpZw'));
    expect(await screen.findByRole('link', { name: 'kX3sQm8LpZw' })).toBeInTheDocument();
    expect(screen.getByLabelText('Video to turn off')).toHaveValue('');

    fireEvent.click(screen.getByRole('button', { name: 'Turn kX3sQm8LpZw back on' }));
    await waitFor(() => expect(turnOnVideo).toHaveBeenCalledWith('kX3sQm8LpZw'));
  });

  it('says why a video could not be turned off, and keeps what was typed', async () => {
    getLibraryVideos.mockResolvedValue({ libraryCount: 3, withVideoCount: 3, missing: [] });
    turnOffVideo.mockRejectedValue(new Error("That isn't a YouTube video link or id."));
    render(<AdminVideos />);
    fireEvent.change(await screen.findByLabelText('Video to turn off'), { target: { value: 'hello' } });
    fireEvent.click(screen.getByRole('button', { name: 'Turn off' }));
    expect(await screen.findByText("That isn't a YouTube video link or id.")).toBeInTheDocument();
    expect(screen.getByLabelText('Video to turn off')).toHaveValue('hello');
  });
});
