import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import ExerciseSearchResults from './ExerciseSearchResults';
import { detailLine } from '../../utils/exerciseSearch';
import { exerciseImageSrc } from '../../utils/exerciseImage';

const BENCH = {
  id: 1,
  name: 'Barbell Bench Press',
  isGlobal: true,
  imageKey: 'barbell-bench-press',
  primaryMuscles: ['chest'],
  secondaryMuscles: ['triceps'],
  aliases: ['Flat Bench'],
  trackingType: 'strength',
};
const PLANK = { id: 2, name: 'Plank', isGlobal: true, imageKey: 'plank', primaryMuscles: ['abs'], trackingType: 'duration' };
const OWN = {
  id: 3,
  name: 'Zorp Press',
  isGlobal: false,
  imageKey: null,
  primaryMuscles: [],
  trackingType: 'strength',
  createdByYou: true,
  createdByName: 'Nate',
};

function thumbOf(name) {
  // The thumbnail sits inside the row's button, which is named by the exercise alone.
  return screen.getByRole('button', { name }).querySelector('.exercise-thumb');
}

describe('exerciseImageSrc', () => {
  it('builds the bundled file path from a well-formed key', () => {
    expect(exerciseImageSrc({ imageKey: 'farmer-s-carry' })).toBe('/exercise-images/farmer-s-carry.webp');
  });

  it('reads anything that is not a plain key as no image', () => {
    for (const imageKey of [null, undefined, '', 'Bench', '../config', 'a/b', 'a--b', '-a', 'a.webp', 7, 'x'.repeat(101)]) {
      expect(exerciseImageSrc({ imageKey })).toBeNull();
    }
    // A catalog cached before the field existed.
    expect(exerciseImageSrc({ name: 'Old row' })).toBeNull();
    expect(exerciseImageSrc(null)).toBeNull();
  });
});

describe('search result rows', () => {
  it("draws a library exercise's thumbnail inside the button, named by the exercise alone", () => {
    const onSelect = vi.fn();
    render(<ExerciseSearchResults results={[BENCH]} term="" onSelect={onSelect} emptyMessage="none" />);
    const thumb = thumbOf('Barbell Bench Press');
    expect(thumb.getAttribute('aria-hidden')).toBe('true');
    const img = thumb.querySelector('img');
    expect(img.getAttribute('src')).toBe('/exercise-images/barbell-bench-press.webp');
    expect(img.getAttribute('alt')).toBe('');
    expect(img.getAttribute('loading')).toBe('lazy');
    // Tapping the picture chooses the exercise, like tapping its name.
    fireEvent.click(img);
    expect(onSelect).toHaveBeenCalledWith(1);
  });

  it("shows the dumbbell placeholder for a household's own exercise", () => {
    render(<ExerciseSearchResults results={[OWN]} term="" onSelect={vi.fn()} emptyMessage="none" />);
    const thumb = thumbOf('Zorp Press');
    expect(thumb.dataset.thumb).toBe('placeholder');
    expect(screen.getByRole('button', { name: 'Zorp Press' }).textContent).toContain('Created by you');
    expect(thumb.querySelector('img')).toBeNull();
    expect(thumb.querySelector('svg')).toBeTruthy();
  });

  it('falls back to the placeholder when the file fails to load (a key this build does not ship)', () => {
    render(<ExerciseSearchResults results={[{ ...BENCH, imageKey: 'from-a-newer-server' }]} term="" onSelect={vi.fn()} emptyMessage="none" />);
    const thumb = thumbOf('Barbell Bench Press');
    fireEvent.error(thumb.querySelector('img'));
    expect(thumb.dataset.thumb).toBe('placeholder');
    expect(thumb.querySelector('img')).toBeNull();
  });

  it('puts the detail line under the name without changing the accessible name', () => {
    render(<ExerciseSearchResults results={[BENCH, PLANK]} term="" onSelect={vi.fn()} emptyMessage="none" />);
    expect(screen.getByRole('button', { name: 'Barbell Bench Press' }).textContent).toContain('Chest');
    expect(screen.getByRole('button', { name: 'Plank' }).textContent).toContain('Abs · Timed');
  });
});

describe('detailLine', () => {
  it("lists the main muscles, at most three, when the name is why it's there", () => {
    expect(detailLine(BENCH, '')).toBe('Chest');
    expect(detailLine(BENCH, 'bench')).toBe('Chest');
    expect(detailLine({ ...BENCH, primaryMuscles: ['chest', 'triceps', 'shoulders', 'lats'] }, '')).toBe(
      'Chest, Triceps, Shoulders',
    );
  });

  it('says why it matched instead, when the name is not the reason', () => {
    expect(detailLine(BENCH, 'flat')).toBe('Also called Flat Bench');
    expect(detailLine(PLANK, 'abs')).toBe('Works Abs · Timed');
  });

  it('marks a timed exercise, and says nothing when there is nothing to say', () => {
    expect(detailLine(PLANK, '')).toBe('Abs · Timed');
    // A catalog row cached before muscles (and the creator fields) existed.
    expect(detailLine({ id: 9, name: 'Old row' }, '')).toBe('');
  });

  it("says who created a household's own exercise, in the Configure sheet's words", () => {
    expect(detailLine(OWN, '')).toBe('Created by you');
    expect(detailLine({ ...OWN, createdByYou: false, createdByName: 'Sam' }, '')).toBe('Created by Sam');
    expect(
      detailLine({ ...OWN, createdByYou: false, createdByName: 'Sam', primaryMuscles: ['chest'], trackingType: 'duration' }, ''),
    ).toBe('Created by Sam · Chest · Timed');
    expect(detailLine({ ...OWN, primaryMuscles: ['chest'] }, 'chest')).toBe('Created by you · Works Chest');
  });

  it('names nobody when no creator is known, and never a library exercise', () => {
    // A revoked login, an old row, or a catalog cached before the fields: no guess, no "null".
    expect(detailLine({ ...OWN, createdByYou: false, createdByName: null }, '')).toBe('');
    expect(detailLine({ ...OWN, createdByYou: undefined, createdByName: undefined }, '')).toBe('');
    expect(detailLine({ ...OWN, createdByYou: false, createdByName: '  ' }, '')).toBe('');
    // A library row carries createdByYou:false and createdByName:null; even a stray name never shows.
    expect(detailLine({ ...BENCH, createdByName: 'Nate' }, '')).toBe('Chest');
  });
});
