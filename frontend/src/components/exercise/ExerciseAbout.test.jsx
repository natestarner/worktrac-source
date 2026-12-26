import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import ExerciseAboutStrip from './ExerciseAboutStrip';
import ExerciseAboutSheet, { ExerciseAboutContent } from './ExerciseAboutSheet';

const BENCH = { primary: ['chest'], secondary: ['shoulders', 'triceps'] };
const NONE = { primary: [], secondary: [] };
const ON = { on: true, canChange: true, owner: 'household owner' };
const OFF = { on: false, canChange: true, owner: 'household owner' };

describe('ExerciseAboutStrip', () => {
  function renderStrip(muscles, extra = {}) {
    const onOpen = vi.fn();
    const utils = render(
      <ExerciseAboutStrip
        muscles={muscles}
        onOpen={onOpen}
        actions={<button type="button">Customize this exercise</button>}
        {...extra}
      />,
    );
    return { onOpen, ...utils };
  }

  it('opens the sheet from a line that names the muscles', () => {
    const { onOpen } = renderStrip(BENCH);
    fireEvent.click(screen.getByRole('button', { name: 'About this exercise: works Chest, helped by Shoulders and Triceps' }));
    expect(onOpen).toHaveBeenCalledTimes(1);
    expect(screen.getByText('Chest')).toBeTruthy();
  });

  // The strip's box must be the same whether or not the exercise has muscles -- a custom exercise,
  // a temp row created offline, a catalog cached before the fields existed. The steppers sit below.
  it('renders the same slots for an exercise with no muscles', () => {
    const withMuscles = renderStrip(BENCH);
    const slots = withMuscles.container.querySelector('.exercise-strip').children.length;
    withMuscles.unmount();

    const without = renderStrip(NONE);
    expect(without.container.querySelector('.exercise-strip').children.length).toBe(slots);
    expect(screen.getByRole('button', { name: 'About this exercise' })).toHaveTextContent('About this exercise');
  });

  it('puts the actions in their own row under the About line', () => {
    const { container } = renderStrip(BENCH);
    const strip = container.querySelector('.exercise-strip');
    expect(strip.firstElementChild.firstElementChild.className).toContain('exercise-strip-about');
    expect(strip.lastElementChild.className).toBe('exercise-strip-actions');
    expect(strip.lastElementChild.textContent).toBe('Customize this exercise');
  });

  // The sheet is about the muscles, so the tags beside them are text and not part of what opens it.
  it('puts the tags after the muscles, outside the button', () => {
    const tags = [{ id: 1, name: 'Barbell' }, { id: 2, name: 'Push' }];
    render(<ExerciseAboutStrip muscles={BENCH} tags={tags} onOpen={() => {}} actions={null} />);
    const about = screen.getByRole('button', { name: /^About this exercise/ });
    expect(about).toHaveTextContent('Chest');
    expect(about).not.toHaveTextContent('Barbell');
    expect(about.nextElementSibling).toHaveTextContent('BarbellPush');
  });

  // The About line's glyph is a small line icon (2026-11-08), not the shaded body thumbnail it
  // replaced; the body lives only in the sheet.
  it('draws the About line with a glyph, not a body diagram', () => {
    const { container } = renderStrip(BENCH);
    const icon = container.querySelector('.exercise-strip-icon svg');
    expect(icon.getAttribute('width')).toBe('16');
    expect(container.querySelector('.body-map')).toBeNull();
  });
});

describe('ExerciseAboutSheet', () => {
  function renderSheet(props) {
    const onChooseFigure = vi.fn();
    const onClose = vi.fn();
    render(
      <MemoryRouter>
        <ExerciseAboutSheet exerciseName="Barbell Bench Press" muscles={BENCH} bodyFigure={null} onChooseFigure={onChooseFigure} onClose={onClose} muscleMap={ON} {...props} />
      </MemoryRouter>,
    );
    return { onChooseFigure, onClose };
  }

  // No question first: with nothing chosen it draws the male body at once (Nate, 2026-11-08), and
  // the switch is right there under it.
  it('draws the male body straight away when no body has been chosen, and reports a switch', () => {
    const { onChooseFigure } = renderSheet();
    expect(screen.queryByText('Which body should the muscle diagram show?')).toBeNull();
    expect(screen.getByRole('img', { name: 'Front of the body' })).toBeTruthy();
    expect(screen.getByRole('img', { name: 'Back of the body' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Show a male body' }).getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByRole('button', { name: 'Show a female body' }).getAttribute('aria-pressed')).toBe('false');
    expect(onChooseFigure).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Show a female body' }));
    expect(onChooseFigure).toHaveBeenCalledWith('female');
  });

  it('draws the female body once it is chosen', () => {
    renderSheet({ bodyFigure: 'female' });
    expect(screen.getByRole('img', { name: 'Front of the body' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Show a female body' }).getAttribute('aria-pressed')).toBe('true');
  });

  it('draws front and back once a body is chosen, with the switch still offered', () => {
    renderSheet({ bodyFigure: 'male' });
    expect(screen.getByRole('img', { name: 'Front of the body' })).toBeTruthy();
    expect(screen.getByRole('img', { name: 'Back of the body' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Show a male body' }).getAttribute('aria-pressed')).toBe('true');
  });

  // Colour is never the only carrier: every muscle is also named, under its role.
  it('lists primary and secondary muscles in words', () => {
    renderSheet({ bodyFigure: 'male' });
    expect(screen.getByText('Primary muscles')).toBeTruthy();
    expect(screen.getByText('Secondary muscles')).toBeTruthy();
    expect(screen.getByText('Shoulders')).toBeTruthy();
    expect(screen.getByText('Triceps')).toBeTruthy();
  });

  it('says so plainly when nothing is listed, without asking about bodies', () => {
    renderSheet({ muscles: NONE });
    expect(screen.getByText('No muscles are listed for this exercise yet.')).toBeTruthy();
    expect(screen.queryByRole('group', { name: 'Body diagram' })).toBeNull();
  });

  it('offers to describe an undescribed exercise when the caller allows it', () => {
    const onAddMuscles = vi.fn();
    renderSheet({ muscles: NONE, onAddMuscles });
    fireEvent.click(screen.getByRole('button', { name: 'Add muscles worked' }));
    expect(onAddMuscles).toHaveBeenCalled();
  });

  it('offers nothing to add when the caller does not (a library exercise, a temp row)', () => {
    renderSheet({ muscles: NONE });
    expect(screen.queryByRole('button', { name: 'Add muscles worked' })).toBeNull();
  });

  it('closes from its X', () => {
    const { onClose } = renderSheet({ bodyFigure: 'male' });
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(onClose).toHaveBeenCalled();
  });

  // The muscle highlighter is off: the note, with a link to Settings, stands where the bodies and
  // the switch would be. The muscle names stay -- they are text.
  it('shows the note instead of the diagram while the muscle highlighter is off', () => {
    renderSheet({ bodyFigure: 'male', muscleMap: OFF });
    expect(screen.queryByRole('img', { name: 'Front of the body' })).toBeNull();
    expect(screen.queryByRole('group', { name: 'Body diagram' })).toBeNull();
    expect(screen.getByTestId('muscle-map-off')).toHaveTextContent(
      'Want to see these muscles on a body diagram? Turn on the muscle highlighter in App settings.',
    );
    expect(screen.getByRole('link', { name: 'App settings' })).toHaveAttribute('href', '/app/settings/muscles');
    expect(screen.getByText('Primary muscles')).toBeTruthy();
    expect(screen.getByText('Triceps')).toBeTruthy();
  });

  it('draws no body while it is off, even with no body chosen yet', () => {
    renderSheet({ bodyFigure: null, muscleMap: OFF });
    expect(screen.queryByRole('img', { name: 'Front of the body' })).toBeNull();
    expect(screen.queryByRole('group', { name: 'Body diagram' })).toBeNull();
  });

  // Only the owner can turn it on, so anyone else is told who can.
  it('names who can turn it on when this login cannot', () => {
    renderSheet({ bodyFigure: 'male', muscleMap: { on: false, canChange: false, owner: 'trainer' } });
    expect(screen.getByTestId('muscle-map-off')).toHaveTextContent(
      'Body diagrams are turned off. Your trainer can turn on the muscle highlighter in App settings.',
    );
  });

  // The routine editor's preview: leaving would throw the unsaved routine away.
  it('names Settings without linking there when the caller says leaving would lose work', () => {
    render(
      <ExerciseAboutContent exerciseName="Barbell Bench Press" muscles={BENCH} bodyFigure="male" onChooseFigure={vi.fn()} muscleMap={OFF} settingsLink={false} />,
    );
    expect(screen.getByTestId('muscle-map-off')).toHaveTextContent('Turn on the muscle highlighter in App settings.');
    expect(screen.queryByRole('link')).toBeNull();
  });

  // A caller that forgets the prop gets the note, never a body.
  it('is off when no setting is passed', () => {
    render(
      <MemoryRouter>
        <ExerciseAboutContent exerciseName="Barbell Bench Press" muscles={BENCH} bodyFigure="male" onChooseFigure={vi.fn()} />
      </MemoryRouter>,
    );
    expect(screen.queryByRole('img', { name: 'Front of the body' })).toBeNull();
    expect(screen.getByTestId('muscle-map-off')).toBeTruthy();
  });
});

// The sheet's head is the exercise's picture beside its muscle names (2026-12-16): with the
// highlighter off, the default, the sheet was two lists of words.
describe('ExerciseAboutSheet picture', () => {
  function renderSheet(props) {
    render(
      <MemoryRouter>
        <ExerciseAboutSheet exerciseName="Barbell Bench Press" muscles={BENCH} bodyFigure={null} onChooseFigure={vi.fn()} onClose={vi.fn()} muscleMap={OFF} {...props} />
      </MemoryRouter>,
    );
  }

  it('draws the exercise’s picture at the top, before the muscle lists', () => {
    renderSheet({ picture: { imageKey: 'barbell-bench-press' } });
    const head = document.querySelector('.exercise-about-head');
    const thumb = head.querySelector('.exercise-thumb');
    expect(thumb.dataset.thumb).toBe('image');
    expect(thumb.querySelector('img').getAttribute('src')).toMatch(/exercise-images\/barbell-bench-press\.webp$/);
    expect(head.firstElementChild).toBe(thumb);
    expect(head.querySelector('.exercise-about-lists')).not.toBeNull();
  });

  it('draws the dumbbell when there is no picture, so every sheet has the same head', () => {
    renderSheet({});
    expect(document.querySelector('.exercise-about-head .exercise-thumb').dataset.thumb).toBe('placeholder');
  });

  it('keeps the picture beside the "none listed" line for an undescribed exercise', () => {
    renderSheet({ muscles: NONE, picture: null, onAddMuscles: vi.fn() });
    const head = document.querySelector('.exercise-about-head');
    expect(head.querySelector('.exercise-thumb')).not.toBeNull();
    expect(head.textContent).toContain('No muscles are listed for this exercise yet.');
    expect(screen.getByRole('button', { name: 'Add muscles worked' })).toBeTruthy();
  });

  it('keeps the picture decorative: no image role, no name', () => {
    renderSheet({ picture: { imageKey: 'barbell-bench-press' } });
    expect(screen.queryByRole('img', { name: /bench/i })).toBeNull();
    expect(document.querySelector('.exercise-about-head .exercise-thumb').getAttribute('aria-hidden')).toBe('true');
  });
});
