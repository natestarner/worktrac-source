import { fireEvent, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderWithQuery } from '../../test/queryWrapper';
import ExploreSection from './ExploreSection';
import { useGallery } from '../../hooks/useGallery';

vi.mock('../../hooks/useGallery', () => ({ useGallery: vi.fn() }));

// Explore (Duet loop 2): hidden until the gallery has something; a card opens its shared page.

const CORE = {
  code: 'CoRe123456',
  name: 'Huddle 10-Minute Core',
  routineType: 'timed',
  rounds: 1,
  sharedBy: 'Huddle',
  exercises: [{ exerciseName: 'Plank', trackingType: 'duration', stepMode: 'countdown', durationSeconds: 120 }],
};
const START = { code: 'StArT12345', name: 'Huddle Quick Start', routineType: 'standard', rounds: 1, sharedBy: 'Huddle', exercises: [] };

function Where() {
  return <p data-testid="where">{useLocation().pathname}</p>;
}

function renderExplore(owned, ownedPrograms) {
  return renderWithQuery(
    <MemoryRouter initialEntries={['/app/routines']}>
      <Routes>
        <Route path="*" element={<ExploreSection owned={owned} ownedPrograms={ownedPrograms} />} />
      </Routes>
      <Where />
    </MemoryRouter>,
  );
}

describe('ExploreSection', () => {
  beforeEach(() => {
    useGallery.mockReturnValue({ creator: { key: 'huddle', name: 'Huddle', photoFocus: null }, routines: [CORE, START] });
  });

  it('is not there at all until the gallery has a routine', () => {
    useGallery.mockReturnValue({ creator: null, routines: [] });
    const { container } = renderExplore([]);
    expect(container.querySelector('.explore')).toBeNull();
  });

  it('shows the creator and a card per routine, and a card opens the routine page', () => {
    renderExplore([]);
    expect(screen.getByText('From Huddle')).toBeInTheDocument();
    expect(screen.getAllByTestId('explore-card')).toHaveLength(2);
    fireEvent.click(screen.getByRole('button', { name: 'Huddle 10-Minute Core' }));
    expect(screen.getByTestId('where')).toHaveTextContent('/app/shared/CoRe123456');
  });

  it('says what kind of workout each is, from its muscles', () => {
    const plank = { ...CORE.exercises[0], primaryMuscles: ['abs'] };
    useGallery.mockReturnValue({ creator: { key: 'huddle', name: 'Huddle' }, routines: [{ ...CORE, exercises: [plank], tags: ['HIIT'] }] });
    renderExplore([]);
    expect(screen.getByText('Core')).toHaveClass('type-line-type');
    expect(screen.getByText('HIIT')).toBeInTheDocument();
  });

  it("has its creator's photo in place of the drawings, and the drawings back when the photo can't be shown", () => {
    const cover = { small: '/s.jpg', large: '/l.jpg', width: 1600, height: 900, framings: { ALL: { x: 0.5, y: 0.5, zoom: 1 } } };
    useGallery.mockReturnValue({ creator: { key: 'huddle', name: 'Huddle' }, routines: [{ ...CORE, cover }, START] });
    renderExplore([]);
    const [withPhoto, without] = screen.getAllByTestId('explore-card');
    expect(without.querySelector('.explore-card-pictures')).not.toBeNull();
    const image = withPhoto.querySelector('.cover-picture img');
    expect(image).toHaveAttribute('src', '/s.jpg');
    expect(withPhoto.querySelector('.explore-card-pictures')).toBeNull();
    fireEvent.error(image);
    fireEvent.error(withPhoto.querySelector('.cover-picture img')); // asked for twice (CoverPicture.test.jsx)
    expect(withPhoto.querySelector('.cover-picture')).toBeNull();
    expect(withPhoto.querySelector('.explore-card-pictures')).not.toBeNull();
  });

  it('marks a routine the person already added', () => {
    renderExplore([{ id: 4, name: 'Huddle 10-Minute Core', sourceName: 'Huddle' }, { id: 5, name: 'Huddle Quick Start' }]);
    const cards = screen.getAllByTestId('explore-card');
    expect(cards[0]).toHaveTextContent('In your routines');
    // Their own routine of the same name, not from Huddle, is not the copy.
    expect(cards[1]).not.toHaveTextContent('In your routines');
  });

  describe('with programs', () => {
    const PROGRAM = {
      code: 'PrOg123456',
      name: 'Strong at Home',
      timesAround: 3,
      sharedBy: 'Huddle',
      creator: { key: 'huddle', name: 'Huddle' },
      workouts: [{ week: 1, routine: 0 }, { week: 2, routine: 0 }],
      routines: [{ ...CORE, code: null }],
    };
    const show = (over) => useGallery.mockReturnValue({ creator: { key: 'huddle', name: 'Huddle' }, routines: [CORE], programs: [PROGRAM], ...over });

    it('puts them on a shelf of their own above the routines, and a card opens the program', () => {
      show();
      const { container } = renderExplore([]);
      expect([...container.querySelectorAll('.explore-head')].map((head) => head.textContent)).toEqual(['Programs', 'Routines']);
      expect(screen.getAllByTestId('explore-card')[0]).toHaveTextContent(/Strong at Home6.weeks/);
      fireEvent.click(screen.getByRole('button', { name: 'Strong at Home' }));
      expect(screen.getByTestId('where')).toHaveTextContent('/app/shared/program/PrOg123456');
    });

    it('names no shelf when there is only one', () => {
      show({ routines: [] });
      const { container } = renderExplore([]);
      expect([...container.querySelectorAll('.explore-head')].map((head) => head.textContent)).toEqual(['From Huddle']);
    });

    it('marks one the person already added', () => {
      show();
      renderExplore([], [{ id: 4, name: 'My version', sourceShareCode: 'PrOg123456' }]);
      expect(screen.getAllByTestId('explore-card')[0]).toHaveTextContent('In your programs');
    });
  });

  // Duet loop 5, round 2 (N12, option 3): a small "From Huddle" line with the mark, no cover banner.
  it('names the creator on one small line, with no cover banner or photo', () => {
    const { container } = renderExplore([]);
    expect(container.querySelector('.explore-from')).toHaveTextContent('From Huddle');
    expect(container.querySelector('.explore-cover')).toBeNull();
    expect(container.querySelector('.explore img')).toBeNull();
  });
});
