import { fireEvent, screen, waitFor } from '@testing-library/react';
import { Link, MemoryRouter, Route, Routes, useLocation, useSearchParams } from 'react-router-dom';
import { onlineManager } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import BillingTab from './BillingTab';
import { listLogins } from '../../api/logins';
import { renderWithQuery } from '../../test/queryWrapper';
import { chooseProBand, chosenProBand, proPriceLine } from '../../test/proBands';
import { useAuth } from '../../context/AuthContext';
import { useUI } from '../../context/UIContext';
import {
  createCheckoutSession,
  createPortalSession,
  getSubscription,
  reconcileCheckout,
} from '../../api/billing';

vi.mock('../../context/AuthContext', () => ({ useAuth: vi.fn() }));
vi.mock('../../context/UIContext', () => ({ useUI: vi.fn() }));
vi.mock('../../api/billing', () => ({
  getSubscription: vi.fn(),
  createCheckoutSession: vi.fn(),
  createPortalSession: vi.fn(),
  reconcileCheckout: vi.fn(),
}));
// Stripe.js is loaded lazily inside EmbeddedCheckout and would reach for the network; the mount
// itself is covered by e2e, where a real iframe can exist.
vi.mock('./EmbeddedCheckout', () => ({
  default: () => <div data-testid="stripe-embedded-checkout" />,
}));
vi.mock('../../api/logins', () => ({ listLogins: vi.fn() }));

function render(account, subscription, { logins = [], membership, url = '/app/billing' } = {}) {
  useAuth.mockReturnValue({
    account,
    refreshPeople: vi.fn().mockResolvedValue(),
    // The real useAccountAccess reads this; an owner is the default because every existing case
    // in this file is one.
    membership: membership ?? { accountRole: 'OWNER', personId: 1, status: 'ACTIVE' },
  });
  getSubscription.mockResolvedValue(subscription ?? null);
  listLogins.mockResolvedValue(logins);
  return renderWithQuery(
    <MemoryRouter initialEntries={[url]}>
      <BillingTab />
    </MemoryRouter>,
  );
}

describe('BillingTab', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    onlineManager.setOnline(true);
    useUI.mockReturnValue({ releaseOnboarding: vi.fn(), showToast: vi.fn() });
  });

  afterEach(() => {
    onlineManager.setOnline(true);
    // jsdom does not implement scrollIntoView at all, so the Pro-intent tests below ASSIGN it
    // rather than spy on it (vi.spyOn throws on a property that does not exist). Deleting restores
    // jsdom's real state -- absent -- which is the state the production guard is written for.
    delete Element.prototype.scrollIntoView;
  });

  it('offers the upgrade with yearly preselected on a Free household', async () => {
    render({ id: 1, plan: 'FREE' });

    expect(await screen.findByRole('button', { name: 'Upgrade to Plus' })).toBeInTheDocument();
    // Yearly leads because the marketing pricing card headlines $29/year -- the price must not
    // change shape between the page they just read and the screen they pay on.
    expect(screen.getByRole('radio', { name: /Yearly/ })).toBeChecked();
    expect(screen.getByRole('radio', { name: /Monthly/ })).not.toBeChecked();
  });

  // The fine print used to name Terms/Privacy without linking to them -- someone deciding
  // whether to pay had no way to actually read what they were agreeing to.
  it('links "Terms" and "Privacy Policy" in the fine print to the marketing site', async () => {
    render({ id: 1, plan: 'FREE' });
    await screen.findByRole('button', { name: 'Upgrade to Plus' });

    expect(screen.getByRole('link', { name: 'Terms' })).toHaveAttribute('href', 'https://huddle.fitness/terms.html');
    expect(screen.getByRole('link', { name: 'Privacy Policy' })).toHaveAttribute(
      'href',
      'https://huddle.fitness/privacy.html',
    );
  });

  // Free is permanent, so deferring costs nothing -- this is an equal-weight escape, not fine
  // print, especially for someone routed here straight from marketing's "Go Plus".
  it('offers a way to stay on Free to someone arriving from sign-up', async () => {
    render({ id: 1, plan: 'FREE' }, null, { url: '/app/billing?intent=plus' });

    expect(await screen.findByRole('button', { name: /Start with Free/ })).toBeInTheDocument();
  });

  // From the menu or the Go Plus badge the household is already on Free; offering to "start" it
  // read as a mistake.
  it('does not offer to start Free to a household opening billing from the app', async () => {
    render({ id: 1, plan: 'FREE' });

    expect(await screen.findByRole('button', { name: 'Upgrade to Plus' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Start with Free/ })).toBeNull();
  });

  // Midday UTC, not midnight: dates render in the VIEWER's local time (see utils/datetime.js),
  // so a midnight-UTC instant is the previous day for anyone west of Greenwich and this assertion
  // would pass or fail depending on who ran it. Midday is the same local date everywhere anyone
  // will realistically run these tests.
  it('shows the renewal date for an active Plus household', async () => {
    render(
      { id: 1, plan: 'PLUS' },
      { plan: 'PLUS', status: 'ACTIVE', currentPeriodEnd: '2026-09-27T12:00:00Z' },
    );

    expect(await screen.findByText(/Renews Sep 27, 2026/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Upgrade to Plus' })).not.toBeInTheDocument();
  });

  // The reassurance that makes cancelling non-frightening: they keep everything through the
  // period they already paid for.
  it('says "until", not "renews", once a subscription is cancelling', async () => {
    render(
      { id: 1, plan: 'PLUS' },
      {
        plan: 'PLUS',
        status: 'CANCELED',
        cancelAtPeriodEnd: true,
        currentPeriodEnd: '2026-09-27T12:00:00Z',
      },
    );

    expect(await screen.findByText(/Plus until Sep 27, 2026/)).toBeInTheDocument();
    expect(screen.getByText(/you keep everything until then/)).toBeInTheDocument();
  });

  // Access continues through Stripe's retry window, so this is a nudge to fix the card rather
  // than a lockout -- cutting access mid-dunning turns a recoverable failure into a cancellation.
  it('nudges a past-due household without taking Plus away', async () => {
    render({ id: 1, plan: 'PLUS' }, { plan: 'PLUS', status: 'PAST_DUE' });

    expect(await screen.findByText(/couldn.t take your last payment/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Manage billing' })).toBeInTheDocument();
  });

  it('tells a comped household it is on the house, with nothing to manage', async () => {
    render({ id: 1, plan: 'PLUS' }, { plan: 'PLUS', status: 'FREE', comped: true });

    expect(await screen.findByText(/on the house/i)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Manage billing' })).not.toBeInTheDocument();
  });

  // THE degraded case. The plan comes from the auth snapshot, which is present on a cold offline
  // boot -- so an unreachable server must never make a paying household look Free.
  it('still shows Plus when the subscription request fails', async () => {
    useAuth.mockReturnValue({ account: { id: 1, plan: 'PLUS' }, refreshPeople: vi.fn() });
    getSubscription.mockRejectedValue(new Error('network'));

    renderWithQuery(
      <MemoryRouter>
        <BillingTab />
      </MemoryRouter>,
    );

    expect(await screen.findByText('Huddle Plus')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Upgrade to Plus' })).not.toBeInTheDocument();
  });

  // Tier-3: a payment is not idempotent, so it must be refused up front rather than queued.
  it('disables the upgrade offline and never reaches the network', async () => {
    render({ id: 1, plan: 'FREE' });
    const upgrade = await screen.findByRole('button', { name: 'Upgrade to Plus' });

    onlineManager.setOnline(false);

    await waitFor(() => expect(upgrade).toBeDisabled());
    expect(createCheckoutSession).not.toHaveBeenCalled();
  });

  it('opens the Stripe portal in a new tab rather than navigating away', async () => {
    const open = vi.spyOn(window, 'open').mockImplementation(() => null);
    createPortalSession.mockResolvedValue({ url: 'https://billing.stripe.com/session/test' });
    render({ id: 1, plan: 'PLUS' }, { plan: 'PLUS', status: 'ACTIVE' });

    fireEvent.click(await screen.findByRole('button', { name: 'Manage billing' }));

    // A navigation would hand an installed PWA's session to Safari with no reliable way back.
    await waitFor(() =>
      expect(open).toHaveBeenCalledWith(
        'https://billing.stripe.com/session/test',
        '_blank',
        'noopener,noreferrer',
      ),
    );
    open.mockRestore();
  });

  it('goes back from the payment form to the plans, not off the page', async () => {
    createCheckoutSession.mockResolvedValue({ clientSecret: 'cs_secret', publishableKey: 'pk_test' });
    render({ id: 1, plan: 'FREE' });
    fireEvent.click(await screen.findByRole('button', { name: 'Upgrade to Plus' }));
    await screen.findByTestId('stripe-embedded-checkout');

    fireEvent.click(screen.getByRole('button', { name: '← Back' }));
    expect(screen.queryByTestId('stripe-embedded-checkout')).toBeNull();
    expect(await screen.findByRole('button', { name: 'Upgrade to Plus' })).toBeInTheDocument();
  });

  it('mounts Stripe checkout once a session is created', async () => {
    createCheckoutSession.mockResolvedValue({ clientSecret: 'cs_secret', publishableKey: 'pk_test' });
    render({ id: 1, plan: 'FREE' });

    fireEvent.click(await screen.findByRole('button', { name: 'Upgrade to Plus' }));

    expect(await screen.findByTestId('stripe-embedded-checkout')).toBeInTheDocument();
    // ⚠️ The TIER is asserted, not just the interval. This read toHaveBeenCalledWith('YEAR') and
    // passed for months while the screen could only ever sell Plus -- an omitted plan is read by
    // the server as PLUS, so a Pro button calling it this way would have silently sold the wrong
    // tier and taken the wrong money.
    expect(createCheckoutSession).toHaveBeenCalledWith('YEAR', { plan: 'PLUS', band: null });
  });

  // The moment a checkout actually lands. releaseOnboarding must wait for the celebration to be
  // dismissed -- releasing it the instant reconcile resolves would let the welcome tour stack a
  // second overlay on top of a celebration nobody asked to see behind it yet.
  it('celebrates a successful checkout, then releases onboarding only once dismissed', async () => {
    const releaseOnboarding = vi.fn();
    useUI.mockReturnValue({ releaseOnboarding, showToast: vi.fn() });
    useAuth.mockReturnValue({ account: { id: 1, plan: 'PLUS' }, refreshPeople: vi.fn().mockResolvedValue() });
    getSubscription.mockResolvedValue({ plan: 'PLUS', status: 'ACTIVE' });
    reconcileCheckout.mockResolvedValue({});

    renderWithQuery(
      <MemoryRouter initialEntries={['/app/billing?checkout=cs_test123']}>
        <BillingTab />
      </MemoryRouter>,
    );

    expect(await screen.findByRole('dialog', { name: 'Welcome to Huddle Plus' })).toBeInTheDocument();
    expect(reconcileCheckout).toHaveBeenCalledWith('cs_test123');
    expect(releaseOnboarding).not.toHaveBeenCalled();

    // This sign-in still says Free (/me hasn't answered yet): the page under it is the paid one all the same.
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    expect(screen.queryByRole('button', { name: 'Upgrade to Plus' })).not.toBeInTheDocument();

    expect(releaseOnboarding).toHaveBeenCalled();
    expect(screen.queryByRole('dialog', { name: 'Welcome to Huddle Plus' })).not.toBeInTheDocument();
  });

  // A real StrictMode double-invoke race (mount -> cleanup -> mount racing an in-flight
  // reconcileCheckout()) is what actually caused a real, confirmed local-dev bug here -- see
  // BillingTab.jsx's own comment above this effect. It is deliberately NOT covered by a test in
  // this file: measured directly that jsdom/RTL does not reproduce React's real double-invoke
  // timing for this effect no matter how the mock's promise is scheduled (tried a real
  // setTimeout-deferred mock, wrapped in <StrictMode> explicitly -- only one invocation ever
  // fired). A unit test asserting this would pass on both the buggy and the fixed code, which is
  // worse than no test, since it reads as coverage that isn't there. The real regression guard is
  // in e2e (billing.spec.ts), which runs against an actual browser and the actual dev server.

  // The webhook is the backstop for a reconcile that fails to reach the server -- this must stay
  // a delay, never a lost payment, and certainly never a celebration for a plan change that hasn't
  // actually landed yet.
  it('does not celebrate when the reconcile itself fails', async () => {
    const showToast = vi.fn();
    useUI.mockReturnValue({ releaseOnboarding: vi.fn(), showToast });
    useAuth.mockReturnValue({ account: { id: 1, plan: 'FREE' }, refreshPeople: vi.fn().mockResolvedValue() });
    getSubscription.mockResolvedValue(null);
    reconcileCheckout.mockRejectedValue(new Error('network'));

    renderWithQuery(
      <MemoryRouter initialEntries={['/app/billing?checkout=cs_test456']}>
        <BillingTab />
      </MemoryRouter>,
    );

    await waitFor(() => expect(showToast).toHaveBeenCalledWith(
      'Payment received. Your plan will update shortly.',
      { tone: 'info' },
    ));
    expect(screen.queryByRole('dialog', { name: 'Welcome to Huddle Plus' })).not.toBeInTheDocument();
  });

  // The reconcile goes out to Stripe, so it can still be in flight when the person taps away. Its
  // `finally` strips ?checkout= with setSearchParams, which React Router resolves against the BILLING
  // route -- so it navigated back to Billing from wherever they had gone. Found by the simulator
  // flow 03-checkout-return-link (lower, 2026-10-25): History loaded, then Billing came back.
  it('does not pull the person back to Billing when the reconcile finishes after they have left', async () => {
    const showToast = vi.fn();
    useUI.mockReturnValue({ releaseOnboarding: vi.fn(), showToast });
    useAuth.mockReturnValue({ account: { id: 1, plan: 'FREE' }, refreshPeople: vi.fn().mockResolvedValue() });
    getSubscription.mockResolvedValue(null);
    let rejectReconcile;
    reconcileCheckout.mockReturnValue(new Promise((_, reject) => { rejectReconcile = reject; }));
    function Where() {
      return <output data-testid="where">{useLocation().pathname}</output>;
    }

    renderWithQuery(
      <MemoryRouter initialEntries={['/app/billing?checkout=cs_test_leave']}>
        <Link to="/app/history">Go to History</Link>
        <Where />
        <Routes>
          <Route path="/app/billing" element={<BillingTab />} />
          <Route path="/app/history" element={<p>History screen</p>} />
        </Routes>
      </MemoryRouter>,
    );
    await waitFor(() => expect(reconcileCheckout).toHaveBeenCalledWith('cs_test_leave'));

    fireEvent.click(screen.getByText('Go to History'));
    expect(await screen.findByText('History screen')).toBeInTheDocument();

    rejectReconcile(new Error('No such checkout.session'));
    // The catch has run once the toast is up; its finally (the strip) runs right after it. Then give
    // the navigation that strip would cause time to land, and look ONCE -- a polling waitFor would
    // pass on its first look, before the bounce, which is how a first draft of this passed on the bug.
    await waitFor(() => expect(showToast).toHaveBeenCalled());
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(screen.getByTestId('where')).toHaveTextContent('/app/history');
    expect(screen.getByText('History screen')).toBeInTheDocument();
  });

  // ── Arriving from the trainer page's ?plan=pro CTAs ─────────────────────────────────────────

  // This screen leads with Plus and keeps the Pro card deliberately quiet and below it -- right
  // for the families who are most of its readers, wrong for a trainer who named Pro on the way in
  // and would otherwise land looking at somebody else's offer. ?intent=pro starts them scrolled to
  // the card they came for, and changes nothing else about the screen.
  //
  // jsdom implements no layout and no scrollIntoView, so what is asserted is the CALL and the node
  // it was made on -- which is the part that can regress. That it clears the sticky chrome is CSS
  // (.pro-upgrade-anchor's scroll-margin-top) and is not assertable here at all.
  // ⚠️ The query string has to be read back off the ROUTER, not off window.location: MemoryRouter
  // keeps its history in memory and never touches the real URL, so asserting on
  // window.location.search would pass against a completely broken strip -- it is '' either way.
  function SearchProbe() {
    const [params] = useSearchParams();
    return <div data-testid="search">{params.toString()}</div>;
  }

  function mockScrollIntoView() {
    const spy = vi.fn();
    Element.prototype.scrollIntoView = spy;
    return spy;
  }

  function renderWithIntent(search) {
    useAuth.mockReturnValue({
      account: { id: 1, plan: 'FREE' },
      refreshPeople: vi.fn().mockResolvedValue(),
      membership: { accountRole: 'OWNER', personId: 1, status: 'ACTIVE' },
    });
    getSubscription.mockResolvedValue(null);
    listLogins.mockResolvedValue([]);
    return renderWithQuery(
      <MemoryRouter initialEntries={[`/app/billing${search}`]}>
        <BillingTab />
        <SearchProbe />
      </MemoryRouter>,
    );
  }

  it('scrolls the Pro card into view when arriving with ?intent=pro', async () => {
    const scrollIntoView = mockScrollIntoView();

    renderWithIntent('?intent=pro');
    await screen.findByRole('button', { name: 'Subscribe to Pro' });

    await waitFor(() => expect(scrollIntoView).toHaveBeenCalled());
    // The anchor is the section LABEL, not the card body: scrolling to the card alone parks
    // "Training clients?" just above the viewport and loses the line saying what the card is.
    expect(scrollIntoView.mock.instances[0]).toHaveTextContent('Training clients?');
  });

  it('leaves the screen where it is for an ordinary arrival', async () => {
    const scrollIntoView = mockScrollIntoView();

    renderWithIntent('');
    await screen.findByRole('button', { name: 'Subscribe to Pro' });

    expect(scrollIntoView).not.toHaveBeenCalled();
  });

  // Stripped for the same reason the checkout param is: a reload or a shared link must not replay
  // the jump. Both halves matter -- the scroll happened, AND the URL no longer asks for it.
  // A second param rides along deliberately. It makes the assertion non-vacuous -- an empty probe
  // would also match a probe that reports nothing at all -- and pins the thing most likely to go
  // wrong in a rewrite: the strip removes ONE key rather than replacing the whole query string,
  // which matters because ?checkout= can legitimately be in the URL at the same time.
  it('strips the intent param once it has acted on it, leaving the rest of the query alone', async () => {
    mockScrollIntoView();

    renderWithIntent('?intent=pro&keep=yes');
    await screen.findByRole('button', { name: 'Subscribe to Pro' });

    await waitFor(() => expect(screen.getByTestId('search')).toHaveTextContent('keep=yes'));
    expect(screen.getByTestId('search').textContent).not.toContain('intent');
  });

  // ── Warning an owner before they downgrade ──────────────────────────────────────────────────

  const PLUS_ACCOUNT = { name: 'Starner', plan: 'PLUS' };
  const PLUS_SUB = { plan: 'PLUS', status: 'ACTIVE', currentPeriodEnd: '2027-01-01T00:00:00Z' };

  /**
   * ⚠️ This is the LAST screen of ours an owner sees before they can downgrade. Cancelling happens
   * in Stripe's hosted portal, which we do not control and cannot add a confirmation step to — so
   * if the warning is not here, it is nowhere, and an owner finds out that other people's logins
   * stopped working from those people.
   */
  it('warns, by name and by count, whose logins a downgrade would pause', async () => {
    render(PLUS_ACCOUNT, PLUS_SUB, {
      logins: [
        { personId: 1, personName: 'Nate', status: 'ACTIVE', isSelf: true },
        { personId: 2, personName: 'Sam', status: 'ACTIVE', isSelf: false },
        { personId: 3, personName: 'Alex', status: 'ACTIVE', isSelf: false },
      ],
    });

    expect(await screen.findByText(/2 personal logins will stop working/)).toBeInTheDocument();
    // Named, not just counted -- "Sam and Alex" is actionable where "2 members" is not.
    expect(screen.getByText(/Sam and Alex/)).toBeInTheDocument();
    // And the reassurance travels with it, or the warning reads as a threat to their data.
    expect(screen.getByText(/Nothing is deleted/)).toBeInTheDocument();
  });

  // The owner's own login is never paused by a downgrade, so counting it would overstate the cost
  // of cancelling -- and in a household with no member logins at all, by exactly one.
  it('never counts the owner’s own login', async () => {
    render(PLUS_ACCOUNT, PLUS_SUB, {
      logins: [{ personId: 1, personName: 'Nate', status: 'ACTIVE', isSelf: true }],
    });

    await screen.findByText('Huddle Plus');
    expect(screen.queryByText(/will stop working/)).not.toBeInTheDocument();
  });

  // An outstanding invitation has nobody signing in yet, so there is nothing to pause.
  it('counts only accepted logins, not outstanding invitations', async () => {
    render(PLUS_ACCOUNT, PLUS_SUB, {
      logins: [
        { personId: 1, personName: 'Nate', status: 'ACTIVE', isSelf: true },
        { personId: 2, personName: 'Sam', status: 'INVITED', isSelf: false },
      ],
    });

    await screen.findByText('Huddle Plus');
    expect(screen.queryByText(/will stop working/)).not.toBeInTheDocument();
  });

  it('says it in the singular for one login', async () => {
    render(PLUS_ACCOUNT, PLUS_SUB, {
      logins: [{ personId: 2, personName: 'Sam', status: 'ACTIVE', isSelf: false }],
    });

    expect(await screen.findByText(/1 personal login will stop working/)).toBeInTheDocument();
  });

  /**
   * ⚠️ /api/account/logins requires MANAGE_LOGINS, which is owner-only, so asking as a member is a
   * request the app already knows will 403. Not making it is the same rule as not offering a
   * control that can only fail.
   */
  it('never asks for the login list as a member', async () => {
    render(PLUS_ACCOUNT, PLUS_SUB, {
      membership: { accountRole: 'MEMBER', personId: 2, status: 'ACTIVE' },
    });

    await screen.findByText('Huddle Plus');
    expect(listLogins).not.toHaveBeenCalled();
  });

});

// The trainer path off the Free screen. Pro was fully buyable over the API for several commits
// while every button here sold Plus -- an omitted plan is read by the server as PLUS -- so these
// assert the tier and band that actually reach checkout, not merely that a button exists.
describe('BillingTab Pro upgrade', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    onlineManager.setOnline(true);
    useUI.mockReturnValue({ releaseOnboarding: vi.fn(), showToast: vi.fn() });
    createCheckoutSession.mockResolvedValue({ clientSecret: 'cs_secret', publishableKey: 'pk_test' });
  });

  const renderTab = () => render({ id: 1, plan: 'FREE' }, { plan: 'FREE', status: null });

  it('offers Pro alongside Plus on the Free screen', async () => {
    renderTab();

    expect(await screen.findByRole('button', { name: 'Subscribe to Pro' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Upgrade to Plus' })).toBeInTheDocument();
  });

  // ⚠️ THE ONE THAT WOULD HAVE CAUGHT THE ORIGINAL BUG. Selling Pro at Plus's price is a silent
  // failure: checkout succeeds, the money is taken, and the trainer gets a tier they did not buy.
  it('sends the Pro tier and the chosen band to checkout', async () => {
    renderTab();

    await chooseProBand('PRACTICE');
    fireEvent.click(screen.getByRole('button', { name: 'Subscribe to Pro' }));

    await waitFor(() =>
      expect(createCheckoutSession).toHaveBeenCalledWith('MONTH', { plan: 'PRO', band: 'PRACTICE' }));
  });

  // The smallest band, because a trainer arriving here has one or two clients far more often than
  // forty -- pre-selecting a bigger one quotes a price they did not ask for.
  it('starts on the smallest band', async () => {
    renderTab();

    await screen.findByRole('group', { name: 'How many clients?' });
    expect(chosenProBand()).toBe('STARTER');
    expect(proPriceLine()).toBe('$19 a month');
    // Each band shows its own price on its row (N15).
    expect(screen.getByText('$19 / mo')).toBeInTheDocument();
  });

  // ── The Pro card owns its own interval ──────────────────────────────────────────────────────
  // It used to be the PLUS card's radio group, which silently priced Pro too: App Review (1.3.0,
  // 2026-11-23) could not find the monthly Pro plans because the screen sat on Yearly, and nothing
  // on the Pro card said where its billing period was set.

  // Monthly first, as for-trainers.html's price table leads with Monthly -- while Plus keeps Yearly.
  it('starts the Pro card on monthly, with its own control, while Plus stays on yearly', async () => {
    renderTab();

    expect(await screen.findByRole('radio', { name: 'Pro monthly' })).toBeChecked();
    expect(screen.getByRole('radio', { name: 'Pro yearly' })).not.toBeChecked();
    expect(screen.getByRole('radiogroup', { name: 'Pay monthly or yearly?' })).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: /^Yearly/ })).toBeChecked();
  });

  it('switches Pro to yearly from the Pro card, and checks out Pro yearly', async () => {
    renderTab();

    fireEvent.click(await screen.findByRole('radio', { name: 'Pro yearly' }));
    expect(proPriceLine()).toMatch(/^\$190 a year · .*, billed yearly$/);
    fireEvent.click(screen.getByRole('button', { name: 'Subscribe to Pro' }));

    await waitFor(() =>
      expect(createCheckoutSession).toHaveBeenCalledWith('YEAR', { plan: 'PRO', band: 'STARTER' }));
  });

  // N15: the saving beside Yearly is computed from the chosen band's own prices.
  it("marks Yearly with the chosen band's computed saving", async () => {
    renderTab();

    const yearly = await screen.findByRole('radio', { name: 'Pro yearly' });
    expect(yearly.closest('label')).toHaveTextContent('Save 17%');
    await chooseProBand('UNLIMITED');
    expect(screen.getByRole('radio', { name: 'Pro yearly' }).closest('label')).toHaveTextContent('Save 17%');
  });

  // ⚠️ The two cards are NOT linked any more. Each half fails against the old shared interval.
  it("the Plus card's interval no longer moves Pro's price", async () => {
    renderTab();

    fireEvent.click(await screen.findByRole('radio', { name: /^Monthly/ }));
    expect(screen.getByRole('radio', { name: 'Pro monthly' })).toBeChecked();
    expect(proPriceLine()).toBe('$19 a month');

    fireEvent.click(screen.getByRole('radio', { name: 'Pro yearly' }));
    // Plus is still monthly: changing Pro moved nothing on the Plus card.
    expect(screen.getByRole('radio', { name: /^Monthly/ })).toBeChecked();
    fireEvent.click(screen.getByRole('button', { name: 'Upgrade to Plus' }));
    await waitFor(() =>
      expect(createCheckoutSession).toHaveBeenCalledWith('MONTH', { plan: 'PLUS', band: null }));
  });

  // Unlimited is the band App Review could not find. On the web it is sold both ways.
  it('Unlimited is reachable on the Pro card at either interval on the web', async () => {
    renderTab();

    await chooseProBand('UNLIMITED');
    expect(proPriceLine()).toBe('$149 a month');
    fireEvent.click(screen.getByRole('radio', { name: 'Pro yearly' }));
    expect(chosenProBand()).toBe('UNLIMITED');
    expect(proPriceLine()).toMatch(/^\$1,490 a year/);
  });

  it('still sends Plus from the Plus button', async () => {
    renderTab();

    fireEvent.click(await screen.findByRole('button', { name: 'Upgrade to Plus' }));

    await waitFor(() =>
      expect(createCheckoutSession).toHaveBeenCalledWith('YEAR', { plan: 'PLUS', band: null }));
  });

  // ⚠️ THE TIER THIS SCREEN SAYS YOU ARE ON. Every string in the paid summary was the literal
  // "Plus" while the branch that renders it asks isPaidPlan -- true for Pro. So a trainer who had
  // just paid for Pro was shown "Huddle Plus" under a list of Plus's four benefits, with none of
  // the four they had actually bought. The billing screen is the one place somebody checks what
  // they are paying for, which makes it the worst place in the app to name the wrong tier.
  describe('the paid summary names the tier it is actually on', () => {
    const PRO = { id: 1, plan: 'PRO', vocab: { account: 'practice', owner: 'trainer', member: 'client', manager: 'assistant' } };

    it('says Huddle Pro, not Huddle Plus, on a Pro account', async () => {
      render(PRO, { plan: 'PRO', status: 'ACTIVE', clientSeats: 15 });

      expect(await screen.findByText('Huddle Pro')).toBeInTheDocument();
      expect(screen.queryByText('Huddle Plus')).not.toBeInTheDocument();
    });

    // Pro's benefits are the INCREMENT over Plus (see planCopy), so the screen has to show both
    // lists -- a Pro account still has full history, import and member logins.
    it('lists what Pro adds as well as everything Plus includes', async () => {
      render(PRO, { plan: 'PRO', status: 'ACTIVE', clientSeats: 15 });

      expect(await screen.findByText('What Pro includes')).toBeInTheDocument();
      expect(screen.getByText(/Clients can't see each other/)).toBeInTheDocument();
      expect(screen.getByText(/Your whole history/)).toBeInTheDocument();
    });

    // What the band bought, in the words the checkout dropdown used, AND the band's own name --
    // "Studio" -- so a trainer can tell which band they are on without opening the Portal.
    it('names the band and how many clients it covers', async () => {
      render(PRO, { plan: 'PRO', status: 'ACTIVE', clientSeats: 15 });

      expect(await screen.findByText('Studio: Covers up to 15 clients.')).toBeInTheDocument();
    });

    // ⚠️ Null seats and unlimited seats are different absences. SubscriptionDto carries null for
    // BOTH a household tier and an Unlimited band, so the tier is what tells them apart.
    it('says there is no limit on the Unlimited band, rather than nothing at all', async () => {
      render(PRO, { plan: 'PRO', status: 'ACTIVE', clientSeats: null });

      expect(await screen.findByText(/No limit on how many clients/)).toBeInTheDocument();
    });

    // The "12" in "12 of 15 clients" -- usage, not just the allowance.
    it('names how many of the band is actually used once the server reports it', async () => {
      render(PRO, { plan: 'PRO', status: 'ACTIVE', clientSeats: 5, clientCount: 2 });

      expect(await screen.findByText('Starter: 2 of 5 clients.')).toBeInTheDocument();
    });

    it('counts usage on the Unlimited band too', async () => {
      render(PRO, { plan: 'PRO', status: 'ACTIVE', clientSeats: null, clientCount: 8 });

      expect(await screen.findByText('Unlimited: 8 clients, no limit.')).toBeInTheDocument();
    });

    it('says nothing about seats on a household tier, which has none', async () => {
      render({ id: 1, plan: 'PLUS' }, { plan: 'PLUS', status: 'ACTIVE', clientSeats: null });

      expect(await screen.findByText('Huddle Plus')).toBeInTheDocument();
      expect(screen.queryByText(/Covers up to/)).not.toBeInTheDocument();
      expect(screen.queryByText(/No limit on how many/)).not.toBeInTheDocument();
    });

    // ⚠️ THE BUG: this line used to be a blanket "Everything in Huddle, with no limits" whenever
    // the subscription query hadn't reported a currentPeriodEnd yet -- true of Plus, false of a
    // Pro Starter household sitting on a very real 5-client ceiling. None of the fixtures above set
    // currentPeriodEnd, so every one of them exercises this path; this test names the claim itself.
    it('never claims Pro has no limits, even before a renewal date has loaded', async () => {
      render(PRO, { plan: 'PRO', status: 'ACTIVE', clientSeats: 5 });

      await screen.findByText('Huddle Pro');
      expect(screen.queryByText(/with no limits/)).not.toBeInTheDocument();
    });

    // The Plus household this line was actually written for keeps its original, true claim.
    it('still says Plus has no limits before a renewal date has loaded', async () => {
      render({ id: 1, plan: 'PLUS' }, { plan: 'PLUS', status: 'ACTIVE' });

      expect(await screen.findByText('Everything in Huddle, with no limits.')).toBeInTheDocument();
    });

    // The one upgrade path a paying household gets: Plus -> Pro, right on its own plan screen.
    it('offers an upgrade to Pro from the Plus summary', async () => {
      render({ id: 1, plan: 'PLUS' }, { plan: 'PLUS', status: 'ACTIVE' });
      await screen.findByText('Huddle Plus');

      const upgrade = screen.getByRole('button', { name: 'Subscribe to Pro' });
      fireEvent.click(upgrade);

      await waitFor(() =>
        expect(createCheckoutSession).toHaveBeenCalledWith('MONTH', { plan: 'PRO', band: 'STARTER' }));
    });

    // The PLUS screen has no Plus interval control at all, so before the Pro card carried its own a
    // Plus household could only ever be sold Pro yearly from here.
    it('lets a Plus household choose Pro yearly on the Pro card', async () => {
      render({ id: 1, plan: 'PLUS' }, { plan: 'PLUS', status: 'ACTIVE' });
      await screen.findByText('Huddle Plus');

      fireEvent.click(screen.getByRole('radio', { name: 'Pro yearly' }));
      expect(proPriceLine()).toMatch(/^\$190 a year/);
      fireEvent.click(screen.getByRole('button', { name: 'Subscribe to Pro' }));

      await waitFor(() =>
        expect(createCheckoutSession).toHaveBeenCalledWith('YEAR', { plan: 'PRO', band: 'STARTER' }));
    });

    // Pro itself has nowhere further up to go -- the card belongs to Plus only.
    it('does not offer a Pro upgrade from the Pro summary itself', async () => {
      render(PRO, { plan: 'PRO', status: 'ACTIVE', clientSeats: 15 });

      await screen.findByText('Huddle Pro');
      expect(screen.queryByRole('button', { name: 'Subscribe to Pro' })).not.toBeInTheDocument();
    });

    // A tier added server-side after this bundle shipped (resilience.md axis D). Describing it
    // with Plus's benefits would be the bug above in a new disguise; the plan key is merely ugly.
    it('does not describe an unrecognised paid tier as Plus', async () => {
      render({ id: 1, plan: 'TEAM' }, { plan: 'TEAM', status: 'ACTIVE' });

      expect(await screen.findByText('Huddle TEAM')).toBeInTheDocument();
      expect(screen.queryByText(/Your whole history/)).toBeInTheDocument();
      expect(screen.queryByText('What Plus includes')).not.toBeInTheDocument();
    });
  });
});
