import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { settle } from '../../lib/motion';
import WelcomeModal from './WelcomeModal';

function renderModal(overrides = {}) {
  return render(<WelcomeModal name="Nate" onAccept={vi.fn()} onDismiss={vi.fn()} {...overrides} />);
}

describe('WelcomeModal', () => {
  it('titles the dialog "Welcome to Huddle"', () => {
    renderModal();
    expect(screen.getByRole('dialog', { name: 'Welcome to Huddle' })).toBeInTheDocument();
  });

  // "Let’s go" must read as a postponement of the tour, not a one-way door -- the tour is replayable, and this
  // is the one place that says so.
  it('mentions that the tour can be restarted from Help', () => {
    renderModal();
    expect(screen.getByText(/Help/)).toBeInTheDocument();
  });

  // Nate, 2026-12-30: the big button goes straight to Log ("so it does exactly what 'not now' does today"), and
  // the tour is the second one.
  it('puts "Let’s go" first and "Show me around" second, the quiet one', () => {
    renderModal();
    const buttons = screen.getAllByRole('button');
    expect(buttons.map((b) => b.textContent)).toEqual(['Let’s go', 'Show me around']);
    expect(buttons.map((b) => b.classList.contains('dark-card-button--quiet'))).toEqual([false, true]);
  });

  it('calls onAccept when "Show me around" is clicked', () => {
    const onAccept = vi.fn();
    renderModal({ onAccept });
    fireEvent.click(screen.getByRole('button', { name: 'Show me around' }));
    expect(onAccept).toHaveBeenCalledTimes(1);
  });

  it('goes on without the tour when "Let’s go" is clicked', () => {
    const onDismiss = vi.fn();
    renderModal({ onDismiss });
    fireEvent.click(screen.getByRole('button', { name: 'Let’s go' }));
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });

  it('takes Escape for "Let’s go", and keeps a tap beside the card from closing it', () => {
    const onDismiss = vi.fn();
    renderModal({ onDismiss });
    const dialog = screen.getByRole('dialog');
    fireEvent.click(dialog.parentElement);
    expect(onDismiss).not.toHaveBeenCalled();
    fireEvent.keyDown(dialog, { key: 'Escape' });
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });

  // Nate's pick, 2026-12-30: "Day 1", with "at least" the Huddle logo on it.
  it('says Day 1 under the logo, and welcomes the person by name', () => {
    renderModal();
    const dialog = screen.getByRole('dialog');
    expect(dialog).toHaveTextContent('Day 1');
    expect(within(dialog).getByRole('img', { name: 'Huddle' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Welcome, Nate' })).toBeInTheDocument();
  });

  it.each([['Maximiliana Rose', 'Welcome, Maximiliana'], ['Mary Ann', 'Welcome, Mary Ann'], [undefined, 'Welcome']])(
    'greets %s without running off the card',
    (name, words) => {
      renderModal({ name });
      expect(screen.getByRole('heading', { name: words })).toBeInTheDocument();
    },
  );

  // Nate, 2026-12-30: "I don't like the turning", "too jerky". The 1 comes straight down, on one curve.
  it('drops the 1 straight down in one movement, and turns nothing', () => {
    const moves = [];
    Element.prototype.animate = function animate(frames) { moves.push({ el: this, frames }); return { cancel() {} }; };
    renderModal();
    expect(JSON.stringify(moves.map((m) => m.frames))).not.toMatch(/rotate/);
    const falls = moves.filter((m) => m.el.className === 'day-one-digit' && m.frames[0].transform);
    expect(falls).toHaveLength(1);
    expect(falls[0].frames).toEqual([{ transform: expect.stringMatching(/^translateY\(-[\d.]+px\)$/) }, { transform: 'none' }]);
    settle();
    delete Element.prototype.animate;
  });

  // So a copy change fails here, rather than surfacing as a strict-mode violation in an unrelated
  // Playwright spec that happens to select one of these by substring.
  it('keeps the control names mutually non-containing', () => {
    const names = ['Show me around', 'Let’s go'];
    for (const a of names) {
      for (const b of names) {
        if (a !== b) expect(b.toLowerCase()).not.toContain(a.toLowerCase());
      }
    }
  });
});
