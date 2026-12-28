import { onlineManager } from '@tanstack/react-query';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import ExerciseVideoCard from './ExerciseVideoCard';
import ExerciseAboutSheet from './ExerciseAboutSheet';
import ExerciseVideoSheet from './ExerciseVideoSheet';
import ExerciseAboutStrip from './ExerciseAboutStrip';
import PlateBar from './PlateBar';

const VIDEO = { videoId: 'j7ULT6dznNc', startSeconds: 12, sourceLabel: 'Muscle & Strength' };
const BENCH = { primary: ['chest'], secondary: ['shoulders', 'triceps'] };

afterEach(() => {
  act(() => onlineManager.setOnline(true));
});

describe('ExerciseVideoCard', () => {
  it('fetches nothing until the play button is tapped', () => {
    const { container } = render(<ExerciseVideoCard video={VIDEO} exerciseName="Barbell Bench Press" />);
    expect(container.querySelector('iframe')).toBeNull();
    expect(container.querySelector('img')).toBeNull();
    expect(screen.getByRole('button', { name: 'Play the video' })).toBeTruthy();
  });

  it('plays this app’s own embed page, muted, when tapped', () => {
    render(<ExerciseVideoCard video={VIDEO} exerciseName="Barbell Bench Press" />);
    fireEvent.click(screen.getByRole('button', { name: 'Play the video' }));
    const frame = screen.getByTitle('How-to video: Barbell Bench Press');
    expect(frame.getAttribute('src')).toBe('/embed/youtube.html?v=j7ULT6dznNc&start=12&mute=1');
  });

  it('names who made the video and links to it on YouTube', () => {
    render(<ExerciseVideoCard video={VIDEO} exerciseName="Barbell Bench Press" />);
    expect(screen.getByText(/Video: Muscle & Strength on YouTube\./)).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Open on YouTube' }).getAttribute('href')).toBe(
      'https://www.youtube.com/watch?v=j7ULT6dznNc&t=12s',
    );
  });

  // The one connectivity branch (resilience.md's register): the player is YouTube's own page.
  it('says it needs a connection when offline, and keeps the credit', () => {
    act(() => onlineManager.setOnline(false));
    render(<ExerciseVideoCard video={VIDEO} exerciseName="Barbell Bench Press" />);
    expect(screen.queryByRole('button', { name: 'Play the video' })).toBeNull();
    expect(screen.getByText('The video needs a connection.')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Open on YouTube' })).toBeTruthy();
  });

  it('renders nothing for an exercise with no video', () => {
    const { container } = render(<ExerciseVideoCard video={null} exerciseName="Qwerty Zorp" />);
    expect(container).toBeEmptyDOMElement();
  });
});

describe('a household’s own video', () => {
  const frame = (container) => container.querySelector('.exercise-video-frame');

  it('plays one made to be watched upright, upright', () => {
    const { container } = render(<ExerciseVideoCard video={{ ...VIDEO, tall: true }} exerciseName="Landmine Squat" />);
    expect(frame(container)).not.toHaveClass('exercise-video-frame--tall');
    fireEvent.click(screen.getByRole('button', { name: 'Play the video' }));
    expect(frame(container)).toHaveClass('exercise-video-frame--tall');
  });

  // Decided by Nate, 2026-12-28: what came with somebody else's routine can be reported, through Contact us.
  it('reports one that came with a shared routine, and only that', () => {
    function Contact() {
      const { state } = useLocation();
      return <pre data-testid="report">{`${state.from}|${state.report.subject}|${state.report.message}`}</pre>;
    }
    const draw = (video) =>
      render(
        <MemoryRouter initialEntries={['/log/4']}>
          <Routes>
            <Route path="/log/4" element={<ExerciseVideoCard video={video} exerciseName="Landmine Squat" />} />
            <Route path="/app/contact" element={<Contact />} />
          </Routes>
        </MemoryRouter>,
      );
    const { unmount } = draw(VIDEO);
    expect(screen.queryByRole('button', { name: 'Report this video' })).toBeNull();
    unmount();
    draw({ ...VIDEO, shared: true });
    fireEvent.click(screen.getByRole('button', { name: 'Report this video' }));
    const report = screen.getByTestId('report').textContent;
    expect(report).toContain('/log/4|Reporting a how-to video|Exercise: Landmine Squat');
    expect(report).toContain('https://www.youtube.com/watch?v=j7ULT6dznNc');
  });
});

describe('the video in the strip and the sheet', () => {
  it('puts the How-to button in the strip’s row of actions', () => {
    const onPlay = vi.fn();
    const { container } = render(
      <ExerciseAboutStrip
        muscles={BENCH}
        onOpen={vi.fn()}
        actions={<button type="button" onClick={onPlay}>Show how-to video</button>}
      />,
    );
    const row = container.querySelector('.exercise-strip-actions');
    expect(row.firstElementChild.textContent).toBe('Show how-to video');
    fireEvent.click(screen.getByRole('button', { name: 'Show how-to video' }));
    expect(onPlay).toHaveBeenCalledTimes(1);
  });

  // One icon, one sheet (2026-11-08): play opens the video alone, titled with the exercise.
  it('the video sheet holds the video and no muscle diagram', () => {
    render(<ExerciseVideoSheet exerciseName="Barbell Bench Press" video={VIDEO} onClose={vi.fn()} />);
    const sheet = screen.getByRole('dialog', { name: 'Barbell Bench Press' });
    expect(within(sheet).getByRole('region', { name: 'How-to video' })).toBeTruthy();
    expect(within(sheet).queryByText('Primary muscles')).toBeNull();
    expect(within(sheet).queryByRole('group', { name: 'Body diagram' })).toBeNull();
  });

  // The struck-through play button opens this: it says there is no video instead of showing nothing.
  it('the video sheet says when a library exercise has no video yet', () => {
    render(<ExerciseVideoSheet exerciseName="Hammer Curl" video={null} onClose={vi.fn()} />);
    const sheet = screen.getByRole('dialog', { name: 'Hammer Curl' });
    expect(within(sheet).getByText('There’s no how-to video for this exercise yet.')).toBeTruthy();
    expect(within(sheet).queryByRole('region', { name: 'How-to video' })).toBeNull();
  });

  describe('with a bar to load', () => {
    const LOAD = { title: 'Load the bar', text: 'Each side · 185 lb with your 45 lb bar', plates: [45, 25], unit: 'lb' };

    it('draws the plates under the video, which is one line until it plays', () => {
      const { baseElement } = render(<ExerciseVideoSheet exerciseName="Barbell Bench Press" video={VIDEO} showsPlates load={LOAD} onClose={vi.fn()} />);
      const load = screen.getByRole('region', { name: 'Load the bar' });
      expect(within(load).getByText('Each side · 185 lb with your 45 lb bar')).toBeTruthy();
      expect(within(load).getByRole('img', { name: 'On each side, from the inside out: 45, 25 pounds' })).toBeTruthy();
      expect(baseElement.querySelector('.exercise-video-frame--line')).toBeTruthy();
      fireEvent.click(screen.getByRole('button', { name: 'Play the video' }));
      expect(baseElement.querySelector('.exercise-video-frame--line')).toBeNull();
    });

    it('needs no video, and no signal', () => {
      act(() => onlineManager.setOnline(false));
      render(<ExerciseVideoSheet exerciseName="Barbell Zorp" video={null} showsPlates load={LOAD} onClose={vi.fn()} />);
      expect(screen.getByRole('region', { name: 'Load the bar' })).toBeTruthy();
      expect(screen.queryByText(/no how-to video/)).toBeNull();
    });

    it('says what is coming when there is no video and the weight is under the bar’s', () => {
      render(<ExerciseVideoSheet exerciseName="Barbell Zorp" video={null} showsPlates onClose={vi.fn()} />);
      expect(screen.getByText('Set a heavier weight to see its plates for each side.')).toBeTruthy();
    });

    it('draws every size, and more plates than fit at full size', () => {
      const { container, rerender } = render(<PlateBar plates={[25, 20, 15, 10, 5, 2.5, 1.25]} unit="kg" />);
      expect([...container.querySelectorAll('text')].map((t) => t.textContent)).toEqual(['25', '20', '15', '10', '5', '2.5', '1.25']);
      rerender(<PlateBar plates={Array(20).fill(45)} unit="lb" />);
      const sizes = [...container.querySelectorAll('text')].map((t) => Number(t.getAttribute('font-size')));
      expect(sizes).toHaveLength(20);
      expect(Math.min(...sizes)).toBeGreaterThan(12);
      rerender(<PlateBar plates={[]} unit="lb" />);
      expect(screen.getByRole('img', { name: 'No plates' })).toBeTruthy();
    });

    // Nate, 2026-12-27: like bumper plates, which only get thinner.
    it.each([
      ['lb', [55, 45, 35, 25, 10], [5, 2.5]],
      ['kg', [25, 20, 15, 10, 5], [2.5, 1.25]],
    ])('draws the big %s plates one height, and the smallest shorter', (unit, big, small) => {
      const { container } = render(<PlateBar plates={[...big, ...small]} unit={unit} />);
      const heights = [...container.querySelectorAll('.plate-bar-shadow')].map((plate) => Number(plate.getAttribute('height')));
      const tall = heights.slice(0, big.length);
      expect(new Set(tall).size).toBe(1);
      for (const height of heights.slice(big.length)) expect(height).toBeLessThan(tall[0]);
    });
  });

  it('the muscles sheet, given no video, holds the muscles and no video', () => {
    render(
      <ExerciseAboutSheet
        exerciseName="Barbell Bench Press"
        muscles={BENCH}
        bodyFigure="male"
        onChooseFigure={vi.fn()}
        muscleMap={{ on: true, canChange: true, owner: 'household owner' }}
        onClose={vi.fn()}
      />,
    );
    const sheet = screen.getByRole('dialog', { name: 'Barbell Bench Press' });
    expect(within(sheet).getByText('Primary muscles')).toBeTruthy();
    expect(within(sheet).queryByRole('region', { name: 'How-to video' })).toBeNull();
  });

  // The combined sheet's scroll-to-video pushed the header (and its X) above the screen on iOS
  // Safari. Nothing that opens a sheet may scroll.
  it('opening either sheet scrolls nothing', () => {
    const scrollIntoView = vi.fn();
    Element.prototype.scrollIntoView = scrollIntoView;
    render(<ExerciseVideoSheet exerciseName="Barbell Bench Press" video={VIDEO} onClose={vi.fn()} />);
    render(
      <ExerciseAboutSheet
        exerciseName="Barbell Bench Press"
        muscles={BENCH}
        bodyFigure="male"
        onChooseFigure={vi.fn()}
        muscleMap={{ on: true, canChange: true, owner: 'household owner' }}
        onClose={vi.fn()}
        video={VIDEO}
      />,
    );
    expect(scrollIntoView).not.toHaveBeenCalled();
    delete Element.prototype.scrollIntoView;
  });
});
