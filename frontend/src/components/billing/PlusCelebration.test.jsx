import { fireEvent, render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useAuth } from '../../context/AuthContext';
import { settle } from '../../lib/motion';
import { PLAN_FEATURES } from '../../utils/planFeatures';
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
    expect(screen.queryByText(PLANS.PLUS.opened.tiles[0].label)).not.toBeInTheDocument();
  });

  // Nate, 2026-12-30: "make sure you account for all the major things they have access to now, I want them to feel
  // like it was worth it." So it is held against what the plan really turns on, not against the sales copy: a feature
  // added to a plan fails here until this screen names it, and nothing is promised that the plan doesn't open.
  it.each(['PLUS', 'PRO'])('names everything %s turns on, and nothing else', (plan) => {
    const { tiles: shown, also } = PLANS[plan].opened;
    const said = new Set([...shown.flatMap((t) => t.opens), ...(also?.opens ?? [])]);
    expect([...said].sort()).toEqual([...PLAN_FEATURES[plan]].sort());
    show(plan);
    expect(tiles()).toEqual(shown.map((t) => t.label));
    if (also) expect(screen.getByText(also.text)).toBeInTheDocument();
  });

  // Nate, 2026-12-30: "shorten up the words there. For example, reword reminders to clients to 'client reminders'".
  it('says each thing in three short words at most', () => {
    const labels = ['PLUS', 'PRO'].flatMap((plan) => PLANS[plan].opened.tiles.map((t) => t.label));
    expect(labels).toContain('Client reminders');
    expect(labels.filter((l) => l.length > 16 || l.split(' ').length > 3)).toEqual([]);
  });

  it('shows the household its own faces: three, and how many more', () => {
    names('Nate', 'Maya', 'Theo', 'Sam', 'Ida');
    show('PLUS');
    expect(screen.getByText('For everyone in your household.')).toBeInTheDocument();
    const login = screen.getByText('Personal logins').closest('li');
    expect([...login.querySelectorAll('.unlocks-who > *')].map((el) => el.textContent)).toEqual(['N', 'M', 'T', '+2']);
  });

  it('doesn’t speak of a household to somebody training alone', () => {
    names('Nate');
    show('PLUS');
    expect(screen.queryByText(/household/)).not.toBeInTheDocument();
    expect(document.querySelectorAll('.unlocks-who .person-circle')).toHaveLength(1);
  });

  // Nate, 2026-12-30: "Only one image has color though and I like that. Could you liven the others up as well."
  it.each(['PLUS', 'PRO'])('draws every %s picture in more than one color', (plan) => {
    names('Nate', 'Maya', 'Theo');
    show(plan);
    const seen = [...document.querySelectorAll('.unlocks-open')].map((pic) => new Set(
      [...pic.querySelectorAll('*')].flatMap((el) => [el.getAttribute('fill'), el.getAttribute('stroke'), el.style.background, el.style.getPropertyValue('--app-color')])
        .filter((c) => c && c !== 'none'),
    ).size);
    expect(seen).toHaveLength(PLANS[plan].opened.tiles.length);
    expect(Math.min(...seen)).toBeGreaterThan(1);
  });

  // Nate, 2026-12-30: "I want you to put the AI logos on there."
  it('shows the logos of the AI apps, and names them to a screen reader', () => {
    show('PLUS');
    const ai = screen.getByText('Ask your AI').closest('li');
    expect([...ai.querySelectorAll('.ai-app-tile')].map((el) => el.dataset.kind)).toEqual(['claude', 'chatgpt', 'grok']);
    expect(screen.getByText('With Claude, ChatGPT or Grok')).toBeInTheDocument();
  });

  // Every tile gets a padlock while it plays, and none of them stays.
  it('opens a padlock on every tile without turning anything, and is all open when it is stopped', () => {
    const frames = [];
    Element.prototype.animate = (f) => { frames.push(f); return { cancel() {} }; };
    show('PLUS');
    expect(document.querySelectorAll('.unlocks-lock')).toHaveLength(PLANS.PLUS.opened.tiles.length);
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
