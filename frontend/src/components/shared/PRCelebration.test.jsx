import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import PRCelebration from './PRCelebration';
import { useUI } from '../../context/UIContext';

vi.mock('../../context/UIContext', () => ({ useUI: vi.fn() }));

// The celebration payload is { exerciseName, picture, prs: [{ type, valueText, caption, gain }], climb, firstTime }.
// ExerciseDetail decides every string; this component only lays them out. That split is the fix
// for the weighted-hold regression pinned below -- see PRCelebration.jsx's header.
function celebrate(exerciseName, prs, firstTime = false) {
  return { exerciseName, prs, firstTime };
}

// The large number is drawn as "208" beside a small "lb", so it is asked for by its whole text.
const bigNumber = () => document.querySelector('.pr-card-number').textContent;
const caption = () => document.querySelector('.pr-card-caption').textContent;

describe('PRCelebration', () => {
  it('renders nothing when there is no active celebration', () => {
    useUI.mockReturnValue({ celebration: null, dismissCelebration: vi.fn() });
    const { container } = render(<PRCelebration />);
    expect(container).toBeEmptyDOMElement();
  });

  it('shows the weight/1RM calc for a weighted PR', () => {
    useUI.mockReturnValue({
      celebration: celebrate('Bench Press', [
        { type: 'est1rm', label: 'Est. 1RM', valueText: '208 lb', caption: '185 lb × 5' },
      ]),
      dismissCelebration: vi.fn(),
    });
    render(<PRCelebration />);

    expect(bigNumber()).toBe('208 lb');
    expect(caption()).toBe('Est. 1RM · 185 lb × 5');
  });

  it('shows reps instead of the weight/1RM calc for a bodyweight PR', () => {
    useUI.mockReturnValue({
      celebration: celebrate('Pull-Up', [
        { type: 'est1rm', label: 'Most reps', valueText: '12 reps', caption: 'Bodyweight' },
      ]),
      dismissCelebration: vi.fn(),
    });
    render(<PRCelebration />);

    expect(bigNumber()).toBe('12 reps');
    // ⚠️ THE BADGE MUST NOT SAY "Est. 1RM" HERE. A bodyweight record is a rep count, and calling
    // it an estimated 1RM is the "rep count wearing a costume" mistake trends.md forbids -- the
    // rule is name all three cases or name none.
    expect(screen.queryByText(/Est\. 1RM/)).not.toBeInTheDocument();
    expect(caption()).toBe('Most reps · Bodyweight');
  });

  // THE REGRESSION. The caption used to be a boolean this component turned into the literal word
  // "Bodyweight", and ExerciseDetail set it for every hold -- so a hold logged WITH weight on it
  // was captioned "Bodyweight", contradicting the number the person had just typed.
  it('names the load on a weighted hold instead of calling it bodyweight', () => {
    useUI.mockReturnValue({
      celebration: celebrate('Weighted Plank', [
        { type: 'est1rm', label: 'Longest time', valueText: '1:00', caption: 'Weighted · 25 lb' },
      ]),
      dismissCelebration: vi.fn(),
    });
    render(<PRCelebration />);

    expect(bigNumber()).toBe('1:00');
    expect(caption()).toBe('Longest time · Weighted · 25 lb');
  });

  it('draws a clock beside Longest time, and a trophy for a loaded estimate', () => {
    useUI.mockReturnValue({
      celebration: celebrate('Plank', [
        {
          type: 'est1rm',
          label: 'Longest time',
          valueText: '1:00',
          caption: 'Bodyweight',
          set: { durationSeconds: 60, weight: 0, reps: 0 },
        },
      ]),
      dismissCelebration: vi.fn(),
    });
    const hold = render(<PRCelebration />);
    expect(hold.container.querySelector('[data-glyph="longestTime"]')).toBeInTheDocument();
    hold.unmount();

    useUI.mockReturnValue({
      celebration: celebrate('Bench Press', [
        { type: 'est1rm', label: 'Est. 1RM', valueText: '208 lb', caption: '185 lb × 5', set: { weight: 185, reps: 5 } },
      ]),
      dismissCelebration: vi.fn(),
    });
    const loaded = render(<PRCelebration />);
    expect(loaded.container.querySelector('[data-glyph="est1rm"]')).toBeInTheDocument();
    expect(loaded.container.querySelector('[data-glyph="longestTime"]')).not.toBeInTheDocument();
  });

  // The other half: an unweighted hold IS a bodyweight hold, so that caption stays correct there.
  // Only the weighted case was ever wrong.
  it('still says bodyweight for a hold with no weight on it', () => {
    useUI.mockReturnValue({
      celebration: celebrate('Plank', [
        { type: 'est1rm', label: 'Longest time', valueText: '1:00', caption: 'Bodyweight' },
      ]),
      dismissCelebration: vi.fn(),
    });
    render(<PRCelebration />);

    expect(bigNumber()).toBe('1:00');
    expect(caption()).toBe('Longest time · Bodyweight');
  });

  describe('more than one record at once', () => {
    // ONE overlay, not a queue. Three queued overlays at the old 2800ms each would have blocked
    // the screen for 8.4 seconds between sets.
    it('renders a row per record taken, under a single headline', () => {
      useUI.mockReturnValue({
        celebration: celebrate('Deadlift', [
          { type: 'heaviest', valueText: '315 lb', caption: '315 lb × 3' },
          { type: 'est1rm', valueText: '346.5 lb', caption: 'Est. 1RM · 315 lb × 3' },
        ]),
        dismissCelebration: vi.fn(),
      });
      render(<PRCelebration />);

      expect(screen.getAllByText('New PR!')).toHaveLength(1);
      // The estimate is the large one, since its caption names the whole set. The rest are rows.
      expect(bigNumber()).toBe('346.5 lb');
      expect(within(screen.getByRole('list')).getByText('315 lb')).toBeInTheDocument();
    });

    // The headline is pinned copy: ~18 e2e specs assert getByText('New PR!'), and Playwright's
    // substring match is case-insensitive but still includes the "!", so "2 new PRs!" would match
    // none of them.
    it('keeps the headline as "New PR!" even with three records', () => {
      useUI.mockReturnValue({
        celebration: celebrate('Squat', [
          { type: 'heaviest', valueText: '225 lb', caption: '225 lb × 5' },
          { type: 'est1rm', valueText: '262.5 lb', caption: 'Est. 1RM · 225 lb × 5' },
          { type: 'sessionVolume', valueText: '5400 lb', caption: '5 sets this workout' },
        ]),
        dismissCelebration: vi.fn(),
      });
      render(<PRCelebration />);

      expect(screen.getByText('New PR!')).toBeInTheDocument();
      const rows = screen.getAllByRole('listitem').map((row) => row.textContent);
      expect(rows).toEqual(['Top weight225 lb', 'Volume5400 lb']);
    });
  });

  describe('a person’s very first set', () => {
    // Same card, quieter, once per person: see PRCelebration.jsx's header.
    const STARTING_MARK = [{ type: 'startingMark', valueText: '135 lb × 8' }];
    const confettiIn = (container) =>
      container.querySelectorAll('.confetti-piece');

    it('congratulates, shows the set, and says why no more cards come today', () => {
      useUI.mockReturnValue({ celebration: celebrate('Barbell Bench Press', STARTING_MARK, true), dismissCelebration: vi.fn() });
      const { container } = render(<PRCelebration />);

      expect(screen.getByRole('dialog', { name: 'Your first set in Huddle!' })).toBeInTheDocument();
      expect(screen.getByText('135 lb × 8')).toBeInTheDocument();
      expect(screen.getByText('Barbell Bench Press')).toBeInTheDocument();
      expect(screen.getByText('Today sets your starting marks. Beat one next time, and you’ll get the confetti.')).toBeInTheDocument();
      // Not a record: no "New PR!", no record badge, no confetti.
      expect(screen.queryByText('New PR!')).not.toBeInTheDocument();
      expect(screen.queryByTitle(/Personal record|Est\. 1RM|Top weight/i)).not.toBeInTheDocument();
      expect(confettiIn(container)).toHaveLength(0);
      // The same exits as every celebration.
      expect(screen.getByRole('button', { name: 'Nice' })).toBeInTheDocument();
    });

    it('names the person when the caller passes one', () => {
      useUI.mockReturnValue({
        celebration: { ...celebrate('Barbell Bench Press', STARTING_MARK, true), personFirstName: 'Sam' },
        dismissCelebration: vi.fn(),
      });
      render(<PRCelebration />);

      expect(screen.getByRole('dialog', { name: 'Sam’s first set in Huddle!' })).toBeInTheDocument();
      expect(screen.getByText('Today sets Sam’s starting marks. Beat one next time, and there’ll be confetti.')).toBeInTheDocument();
    });

    it('dismisses on Escape, the button and a scrim tap, like the full card', () => {
      const dismissCelebration = vi.fn();
      useUI.mockReturnValue({ celebration: celebrate('Plank', STARTING_MARK, true), dismissCelebration });
      const { container } = render(<PRCelebration />);

      fireEvent.keyDown(document, { key: 'Escape' });
      fireEvent.click(screen.getByRole('button', { name: 'Nice' }));
      fireEvent.click(container.firstChild);
      expect(dismissCelebration.mock.calls.length).toBeGreaterThanOrEqual(3);
    });

    it('stays when the second tap of a double tap on Log set lands on it', () => {
      const dismiss = vi.fn();
      const now = vi.spyOn(performance, 'now').mockReturnValue(1000);
      useUI.mockReturnValue({ celebration: celebrate('Bench Press', [{ type: 'est1rm', label: 'Est. 1RM', valueText: '208 lb', caption: '185 lb × 5' }]), dismissCelebration: dismiss });
      render(<PRCelebration />);
      const nice = document.querySelector('[data-dismiss]');
      now.mockReturnValue(1200);
      fireEvent.click(nice, { detail: 2 });
      expect(dismiss).not.toHaveBeenCalled();
      now.mockReturnValue(1600);
      fireEvent.click(nice, { detail: 1 });
      expect(dismiss).toHaveBeenCalledTimes(1);
      now.mockRestore();
    });

    it('keeps the confetti, the record badge and "New PR!" for a genuine record', () => {
      useUI.mockReturnValue({
        celebration: celebrate('Overhead Press', [{ type: 'est1rm', label: 'Est. 1RM', valueText: '115 lb', caption: '105 lb × 3' }]),
        dismissCelebration: vi.fn(),
      });
      const { container } = render(<PRCelebration />);

      expect(screen.getByRole('dialog', { name: 'New PR!' })).toBeInTheDocument();
      expect(caption()).toBe('Est. 1RM · 105 lb × 3');
      expect(screen.queryByText(/starting marks/)).not.toBeInTheDocument();
      expect(confettiIn(container).length).toBeGreaterThan(0);
      // Across the whole screen, not only on the card (Nate, 2026-12-26).
      expect(container.querySelector('.confetti-fall').closest('.pr-card')).toBeNull();
    });
  });

  describe('what it beat, and the climb', () => {
    const POINTS = [
      { value: 191.2, startedAt: '2026-01-05T10:00:00Z', label: '191.2 lb', bare: '191.2' },
      { value: 215, startedAt: '2026-02-05T10:00:00Z', label: '215 lb', bare: '215' },
      { value: 228, startedAt: '2026-03-05T10:00:00Z', label: '228 lb', bare: '228' },
    ];
    const RECORD = {
      ...celebrate('Bench Press', [
        { type: 'heaviest', valueText: '180 lb', caption: 'for 8 reps', gain: { words: '5 lb', short: '+5 lb' } },
        { type: 'est1rm', label: 'Est. 1RM', valueText: '228 lb', caption: '180 lb × 8', gain: { words: '13 lb', short: '+13 lb' } },
      ]),
      climb: { points: POINTS, gain: { words: '36.8 lb', short: '+36.8 lb' }, prs: 4, past: false },
    };
    function open(celebration = RECORD) {
      const dismissCelebration = vi.fn();
      useUI.mockReturnValue({ celebration, dismissCelebration });
      return { ...render(<PRCelebration />), dismissCelebration };
    }

    it('says how much the lead record beat, and each other one beside its row', () => {
      open();
      expect(screen.getByText('Beat your best by 13 lb')).toBeInTheDocument();
      expect(within(screen.getByRole('listitem')).getByText('+5 lb')).toBeInTheDocument();
    });

    it('leaves that line out when the old best is unknown', () => {
      open({ ...RECORD, prs: [{ ...RECORD.prs[1], gain: null }] });
      expect(screen.queryByText(/Beat your best/)).not.toBeInTheDocument();
    });

    it('draws the climb with its gain, its start and how many PRs it took', () => {
      open();
      expect(document.querySelector('.pr-climb')).toHaveAccessibleName(/^From 191\.2 lb on Jan 5.* to 228 lb today$/);
      expect(document.querySelector('.pr-card-climb-gain')).toHaveTextContent('+36.8 lb');
      expect(document.querySelector('.pr-card-climb-since')).toHaveTextContent(/^since Jan 5.*, over 4 PRs$/);
    });

    it('turns by button and by arrow key, and never closes for it', () => {
      const { dismissCelebration } = open();
      fireEvent.click(screen.getByRole('button', { name: 'See your climb' }));
      expect(screen.getByRole('button', { name: 'Back to the record' })).toBeInTheDocument();
      fireEvent.keyDown(document, { key: 'ArrowLeft' });
      expect(screen.getByRole('button', { name: 'See your climb' })).toBeInTheDocument();
      fireEvent.keyDown(document, { key: 'ArrowRight' });
      expect(screen.getByRole('button', { name: 'Back to the record' })).toBeInTheDocument();
      expect(dismissCelebration).not.toHaveBeenCalled();
    });

    it('keeps the card for a tap on the graph, and still closes on Nice, Escape and the scrim', () => {
      const { container, dismissCelebration } = open();
      fireEvent.click(document.querySelector('.pr-climb'));
      expect(dismissCelebration).not.toHaveBeenCalled();
      fireEvent.keyDown(document, { key: 'Escape' });
      expect(dismissCelebration).toHaveBeenCalledTimes(1);
      fireEvent.click(container.firstChild);
      expect(dismissCelebration).toHaveBeenCalledTimes(2);
      fireEvent.click(screen.getByRole('button', { name: 'Nice' }));
      expect(dismissCelebration.mock.calls.length).toBeGreaterThan(2);
    });

    it('has one page and no way to turn it without a climb', () => {
      open({ ...RECORD, climb: null });
      expect(screen.queryByRole('button', { name: 'See your climb' })).not.toBeInTheDocument();
      expect(screen.getAllByRole('button')).toHaveLength(1);
      fireEvent.keyDown(document, { key: 'ArrowRight' });
      expect(screen.getByText('New PR!')).toBeInTheDocument();
    });

    it('shows the exercise’s drawing, its icon, or the dumbbell', () => {
      const shows = (picture, kind) => {
        const { container, unmount } = open({ ...RECORD, picture });
        expect(container.querySelector('.pr-card-picture [data-thumb]')).toHaveAttribute('data-thumb', kind);
        unmount();
      };
      shows({ name: 'Bench Press', imageKey: 'barbell-bench-press' }, 'image');
      shows({ name: 'Dad’s Row', imageKey: 'icon-initials' }, 'icon');
      shows({ name: 'Bench Press', imageKey: null }, 'placeholder');
      shows(undefined, 'placeholder');
    });
  });

  // A persistent full-screen scrim is an app-bricking shape if it can ever fail to close, so each
  // exit is pinned separately -- none of them may depend on the others. (The fourth exit, a
  // reload, is structural: this state lives in UIContext memory and is never persisted.)
  describe('every way out', () => {
    function renderOpen() {
      const dismissCelebration = vi.fn();
      useUI.mockReturnValue({
        celebration: celebrate('Row', [{ type: 'est1rm', valueText: '150 lb', caption: 'Est. 1RM · 135 lb × 8' }]),
        dismissCelebration,
      });
      const utils = render(<PRCelebration />);
      return { ...utils, dismissCelebration };
    }

    it('dismisses on the footer button', () => {
      const { dismissCelebration } = renderOpen();
      fireEvent.click(screen.getByRole('button', { name: 'Nice' }));
      expect(dismissCelebration).toHaveBeenCalled();
    });

    it('dismisses on Escape', () => {
      const { dismissCelebration } = renderOpen();
      fireEvent.keyDown(document, { key: 'Escape' });
      expect(dismissCelebration).toHaveBeenCalled();
    });

    // Eight e2e specs dismiss this with a scrim click, and frontend-core.md names that as the
    // reason this is deliberately NOT a Modal (which never closes on a backdrop tap).
    it('dismisses on a scrim tap', () => {
      const { container, dismissCelebration } = renderOpen();
      fireEvent.click(container.firstChild);
      expect(dismissCelebration).toHaveBeenCalled();
    });

    // ⚠️ A tap on the CARD dismisses too, and that is load-bearing rather than incidental: the
    // e2e helpers and ~18 specs dismiss this with `getByText('New PR!').click()`, and that text is
    // the title, inside the panel. A stopPropagation on the panel makes the card inert and hangs
    // every one of them on an intercepted click -- which is exactly what happened when one was
    // added. It is also the kinder behaviour: there is nothing to lose by dismissing a
    // congratulation, so the whole overlay is one target.
    it('dismisses on a tap on the card itself, not just the scrim', () => {
      const { dismissCelebration } = renderOpen();
      fireEvent.click(screen.getByText('New PR!'));
      expect(dismissCelebration).toHaveBeenCalled();
    });
  });

  it('is a labelled dialog and puts focus inside itself', () => {
    useUI.mockReturnValue({
      celebration: celebrate('Row', [{ type: 'est1rm', valueText: '150 lb', caption: 'Est. 1RM · 135 lb × 8' }]),
      dismissCelebration: vi.fn(),
    });
    render(<PRCelebration />);

    const dialog = screen.getByRole('dialog');
    expect(dialog).toHaveAttribute('aria-modal', 'true');
    expect(screen.getByRole('button', { name: 'Nice' })).toHaveFocus();
  });
});
