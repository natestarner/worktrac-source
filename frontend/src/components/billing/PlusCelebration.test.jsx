import { fireEvent, render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useAuth } from '../../context/AuthContext';
import { settle } from '../../lib/motion';
import PlusCelebration from './PlusCelebration';
import { PLANS } from './planCopy';

vi.mock('../../context/AuthContext', () => ({ useAuth: vi.fn() }));

const names = (...all) => useAuth.mockReturnValue({ people: all.map((name, i) => ({ id: i + 1, name })) });
const show = (plan, onDismiss = vi.fn()) => {
  render(<PlusCelebration plan={plan} onDismiss={onDismiss} />);
  return screen.getByRole('dialog');
};
const tiles = () => screen.getAllByRole('listitem').map((li) => li.querySelector('.unlocks-label').textContent);

describe('PlusCelebration', () => {
  beforeEach(() => names('Nate', 'Maya'));

  // Nate, 2026-12-30: "something other than confetti", and "at least" the Huddle logo on it.
  it('is a named dialog with the logo, and no confetti', () => {
    const dialog = show('PLUS');
    expect(dialog).toHaveAccessibleName('Welcome to Huddle Plus');
    expect(within(dialog).getByRole('img', { name: 'Huddle' })).toBeInTheDocument();
    expect(dialog.outerHTML).not.toMatch(/confetti/i);
  });

  it('closes on Done and on Escape, and not on a tap anywhere else', () => {
    const onDismiss = vi.fn();
    const dialog = show('PLUS', onDismiss);
    fireEvent.click(screen.getByRole('heading', { name: 'It’s all open' }));
    expect(onDismiss).not.toHaveBeenCalled();
    fireEvent.keyDown(dialog, { key: 'Escape' });
    expect(onDismiss).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    expect(onDismiss).toHaveBeenCalledTimes(2);
  });

  // ⚠️ The tier, and what that tier just unlocked. This said "Welcome to Huddle Plus" under a line
  // about history, records and import -- so a trainer finishing a Pro checkout was congratulated on
  // four things they already had and none of the four they had paid for.
  it('welcomes a Pro checkout to Pro, and names what Pro unlocked', () => {
    expect(show('PRO')).toHaveAccessibleName('Welcome to Huddle Pro');
    expect(tiles()).toEqual(PLANS.PRO.opened.tiles.map((t) => t.label));
    expect(screen.getByText('For you and your clients.')).toBeInTheDocument();
    expect(screen.queryByText(PLANS.PLUS.opened.tiles[0].label)).not.toBeInTheDocument();
  });

  // TestFlight 1.4 (2026-11-25): the welcome named three unlocks in a sentence, and left the rest out. Everything the
  // billing screen sold is still said, as a tile or in the line under them, by the same ids.
  it.each(['PLUS', 'PRO'])('leaves nothing out of what %s adds', (plan) => {
    const { benefits, opened } = PLANS[plan];
    expect(opened.tiles).toHaveLength(4);
    expect([...opened.tiles.map((t) => t.id), ...opened.also.ids].sort()).toEqual(benefits.map((b) => b.id).sort());
    show(plan);
    expect(screen.getByText(opened.also.text)).toBeInTheDocument();
  });

  it('shows the household its own faces: three, and how many more', () => {
    names('Nate', 'Maya', 'Theo', 'Sam', 'Ida');
    show('PLUS');
    expect(screen.getByText('For everyone in your household.')).toBeInTheDocument();
    const login = screen.getByText('A login for each person').closest('li');
    expect([...login.querySelectorAll('.unlocks-who > *')].map((el) => el.textContent)).toEqual(['N', 'M', 'T', '+2']);
  });

  it('doesn’t speak of a household to somebody training alone', () => {
    names('Nate');
    show('PLUS');
    expect(screen.queryByText(/household/)).not.toBeInTheDocument();
    expect(document.querySelectorAll('.unlocks-who .person-circle')).toHaveLength(1);
  });

  // Every tile gets a padlock while it plays, and none of them stays.
  it('opens four padlocks without turning anything, and is all open when it is stopped', () => {
    const frames = [];
    Element.prototype.animate = (f) => { frames.push(f); return { cancel() {} }; };
    show('PLUS');
    expect(document.querySelectorAll('.unlocks-lock')).toHaveLength(4);
    expect(JSON.stringify(frames)).not.toMatch(/rotate/);
    settle();
    expect(document.querySelectorAll('.unlocks-lock, .unlocks-shut, .unlocks-glow')).toHaveLength(0);
    delete Element.prototype.animate;
  });

  // History that wasn't on screen was never taken away (billing.md), so no words say "locked".
  it('never says anything was locked', () => {
    for (const plan of ['PLUS', 'PRO']) expect(JSON.stringify(PLANS[plan].opened)).not.toMatch(/lock/i);
  });

  // ⚠️ The OPPOSITE call from PlanBadge's, deliberately. The badge renders nothing for a tier it
  // does not recognise, because it is permanent chrome that self-corrects on the next /me. This is
  // a one-shot congratulation over a payment that has already succeeded, and showing nothing after
  // a successful checkout reads as "did that work?".
  //
  // FREE is the case the first fix missed, and the one e2e caught. `planCopy('FREE')` returns a real
  // entry whose `opened` is null, so a fallback keyed on "did planCopy return something" sailed
  // past it. FREE is reachable here for a real window: the auth snapshot still says FREE between a
  // checkout landing and /me catching up, and stays FREE indefinitely when the webhook rather than
  // the reconcile applies the purchase. Nobody celebrates arriving at Free.
  it.each([undefined, 'ENTERPRISE', 'FREE'])('welcomes to Plus when the tier is %s', (plan) => {
    expect(show(plan)).toHaveAccessibleName('Welcome to Huddle Plus');
    expect(tiles()).toEqual(PLANS.PLUS.opened.tiles.map((t) => t.label));
  });
});
