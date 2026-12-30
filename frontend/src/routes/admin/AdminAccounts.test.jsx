import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import AdminAccounts from './AdminAccounts';
import { listAccounts, grantComp, revokeComp, setEarlyAccess, setSharingOff } from '../../api/admin';
import { useUI } from '../../context/UIContext';

vi.mock('../../api/admin', () => ({
  listAccounts: vi.fn(),
  grantComp: vi.fn(),
  revokeComp: vi.fn(),
  setEarlyAccess: vi.fn(),
  setSharingOff: vi.fn(),
}));

vi.mock('../../context/UIContext', () => ({ useUI: vi.fn() }));

function account(overrides = {}) {
  return {
    id: 1,
    name: 'The Starners',
    primaryPersonName: 'Nate',
    userEmail: 'nate@example.com',
    role: 'USER',
    defaultUnit: 'lb',
    createdAt: '2026-01-01T00:00:00Z',
    peopleCount: 3,
    loginCount: 1,
    sessionCount: 10,
    setCount: 100,
    lastActivityAt: '2026-09-01T00:00:00Z',
    plan: 'FREE',
    subscriptionStatus: 'FREE',
    billingInterval: null,
    currentPeriodEnd: null,
    cancelAtPeriodEnd: false,
    comped: false,
    compNote: null,
    compGrantable: true,
    clientSeats: null,
    stripeCustomerId: null,
    ...overrides,
  };
}

// Runs the confirm callback immediately, so a test can assert what the action DID rather than only
// that a dialog was requested.
let confirmMessage = '';
function immediateConfirm() {
  return {
    openConfirm: vi.fn((message, onConfirm) => {
      confirmMessage = message;
      return onConfirm();
    }),
    showToast: vi.fn(),
  };
}

describe('AdminAccounts plan grants', () => {
  beforeEach(() => {
    localStorage.clear();
    confirmMessage = '';
    vi.clearAllMocks();
    useUI.mockReturnValue(immediateConfirm());
    grantComp.mockResolvedValue(undefined);
    revokeComp.mockResolvedValue(undefined);
  });

  async function renderWith(row) {
    listAccounts.mockResolvedValue([row]);
    render(<AdminAccounts />);
    await screen.findByText('The Starners');
  }

  it('grants Plus with no band, because a household tier has no seats', async () => {
    await renderWith(account());

    fireEvent.click(screen.getByRole('button', { name: 'Change plan' }));
    fireEvent.click(screen.getByRole('button', { name: 'Grant plan' }));

    await waitFor(() =>
      expect(grantComp).toHaveBeenCalledWith(1, { plan: 'PLUS', band: null, note: '' }),
    );
  });

  // The band selector is ABSENT rather than disabled for a household tier: sending a band with
  // Plus is a 400, so there is nothing to choose rather than something to grey out.
  it('offers a client band only for Pro, and sends it', async () => {
    await renderWith(account());
    fireEvent.click(screen.getByRole('button', { name: 'Change plan' }));

    expect(screen.queryByLabelText(/client band/i)).toBeNull();

    fireEvent.change(screen.getByLabelText(/^plan$/i), { target: { value: 'PRO' } });
    fireEvent.change(screen.getByLabelText(/client band/i), { target: { value: 'PRACTICE' } });
    fireEvent.click(screen.getByRole('button', { name: 'Grant plan' }));

    await waitFor(() =>
      expect(grantComp).toHaveBeenCalledWith(1, { plan: 'PRO', band: 'PRACTICE', note: '' }),
    );
  });

  // A control the server will refuse must not be offered. `compGrantable` is the server's own
  // answer, not a rule re-derived here.
  it('does not offer a grant to a household paying through Stripe', async () => {
    await renderWith(account({ compGrantable: false, stripeCustomerId: 'cus_123' }));

    const button = screen.getByRole('button', { name: 'Change plan' });
    expect(button).toBeDisabled();
    expect(button.getAttribute('title')).toMatch(/stripe/i);
  });

  // In-App Purchase: only the subscriber can cancel an App Store subscription, so the reason says
  // that rather than sending the admin to Stripe, and the billing column says where it is billed --
  // and that a sandbox one is App Review's, not a customer's.
  it('says an App Store household is billed through the App Store, sandbox included, and why it cannot be comped', async () => {
    await renderWith(account({
      plan: 'PLUS',
      subscriptionStatus: 'ACTIVE',
      currentPeriodEnd: '2026-12-14T00:00:00Z',
      compGrantable: false,
      billingSource: 'APP_STORE',
      storeEnvironment: 'SANDBOX',
      storeSubscriptionId: '2000000999',
    }));

    expect(screen.getByText('App Store (sandbox)')).toBeInTheDocument();
    expect(screen.getByTitle('App Store subscription')).toHaveTextContent('2000000999');
    const button = screen.getByRole('button', { name: 'Change plan' });
    expect(button).toBeDisabled();
    expect(button.getAttribute('title')).toMatch(/App Store/);
    expect(button.getAttribute('title')).not.toMatch(/stripe/i);
  });

  // ...but a comped household with a Stripe row beside it must still be reachable, or the grant
  // could never be taken back.
  it('still opens for a comped household even when a grant would be refused', async () => {
    await renderWith(account({ comped: true, plan: 'PLUS', compGrantable: false }));

    const row = screen.getByRole('button', { name: 'Change plan' });
    expect(row).toBeEnabled();
    fireEvent.click(row);

    expect(screen.getByRole('button', { name: 'Update grant' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Remove grant' })).toBeEnabled();
  });

  // ⚠️ Regression guard. The form used to open on Starter for every Pro household, so an admin
  // editing only the note and pressing Update silently rewrote a Practice band (40) down to 5.
  // A band is a ceiling on adding rather than a revocation, so nothing visibly broke -- it just
  // refused their next client, for a reason nobody could have traced back to this screen.
  it('opens on the band the household actually has, not the first one', async () => {
    await renderWith(account({ comped: true, plan: 'PRO', clientSeats: 40, compNote: 'trainer' }));

    fireEvent.click(screen.getByRole('button', { name: 'Change plan' }));
    expect(screen.getByLabelText(/client band/i)).toHaveValue('PRACTICE');

    // Updating only the note must leave the band exactly where it was.
    fireEvent.change(screen.getByLabelText(/reason/i), { target: { value: 'trainer, renewed' } });
    fireEvent.click(screen.getByRole('button', { name: 'Update grant' }));

    await waitFor(() =>
      expect(grantComp).toHaveBeenCalledWith(1, {
        plan: 'PRO',
        band: 'PRACTICE',
        note: 'trainer, renewed',
      }),
    );
  });

  it('reads the unlimited band back from a null ceiling', async () => {
    await renderWith(account({ comped: true, plan: 'PRO', clientSeats: null }));

    fireEvent.click(screen.getByRole('button', { name: 'Change plan' }));
    expect(screen.getByLabelText(/client band/i)).toHaveValue('UNLIMITED');
  });

  it('removing a grant warns that member logins pause, and that nothing is deleted', async () => {
    await renderWith(account({ comped: true, plan: 'PLUS', compNote: 'Founding household' }));

    fireEvent.click(screen.getByRole('button', { name: 'Change plan' }));
    fireEvent.click(screen.getByRole('button', { name: 'Remove grant' }));

    await waitFor(() => expect(revokeComp).toHaveBeenCalledWith(1));
    expect(confirmMessage).toMatch(/pause/i);
    expect(confirmMessage).toMatch(/no workouts are deleted/i);
  });

  it('shows whether a plan is monthly or yearly, which Pro band it is, and how full that band is', async () => {
    listAccounts.mockResolvedValue([
      account({ id: 1, name: 'Monthly Plus', plan: 'PLUS', billingInterval: 'MONTH' }),
      account({
        id: 2,
        name: 'Yearly Practice',
        plan: 'PRO',
        billingInterval: 'YEAR',
        clientSeats: 40,
        clientCount: 31,
      }),
      account({ id: 3, name: 'Comped Unlimited', plan: 'PRO', comped: true, clientSeats: null, clientCount: 12 }),
      account({ id: 4, name: 'Odd Seats', plan: 'PRO', billingInterval: 'MONTH', clientSeats: 7, clientCount: 3 }),
      account({ id: 5, name: 'Just Free', plan: 'FREE' }),
    ]);
    render(<AdminAccounts />);

    expect(await screen.findByText('Monthly')).toBeInTheDocument();
    expect(screen.getByText('Practice · 31 of 40 · Yearly')).toBeInTheDocument();
    expect(screen.getByText('Unlimited · 12 clients')).toBeInTheDocument();
    expect(screen.getByText('3 of 7 · Monthly')).toBeInTheDocument();

    fireEvent.change(screen.getByRole('searchbox', { name: 'Filter Households' }), {
      target: { value: 'yearly' },
    });
    expect(screen.getByText('Yearly Practice')).toBeInTheDocument();
    expect(screen.queryByText('Monthly Plus')).not.toBeInTheDocument();
    expect(screen.queryByText('Just Free')).not.toBeInTheDocument();
  });

  it('puts the billing id on the row, where it can be copied and filtered', async () => {
    listAccounts.mockResolvedValue([
      account({
        id: 1,
        name: 'Stripe Household',
        plan: 'PLUS',
        subscriptionStatus: 'ACTIVE',
        billingSource: 'STRIPE',
        stripeCustomerId: 'cus_copyme',
      }),
      account({
        id: 2,
        name: 'Store Household',
        plan: 'PLUS',
        subscriptionStatus: 'ACTIVE',
        billingSource: 'GOOGLE_PLAY',
        storeSubscriptionId: 'gp-sub-77',
      }),
    ]);
    render(<AdminAccounts />);

    expect(await screen.findByTitle('Stripe customer')).toHaveTextContent('cus_copyme');
    expect(screen.getByTitle('Google Play subscription')).toHaveTextContent('gp-sub-77');

    fireEvent.change(screen.getByRole('searchbox', { name: 'Filter Households' }), {
      target: { value: 'cus_copyme' },
    });
    expect(screen.getByText('Stripe Household')).toBeInTheDocument();
    expect(screen.queryByText('Store Household')).not.toBeInTheDocument();
  });

  it('shows the reason a household was comped', async () => {
    await renderWith(account({ comped: true, plan: 'PLUS', compNote: 'Founding household' }));

    expect(screen.getByTitle(/Founding household/)).toBeInTheDocument();
  });

  // A gated write with no outbox behind it: if it fails, saying so is the only option left.
  it('surfaces the server refusal instead of failing silently', async () => {
    await renderWith(account());
    grantComp.mockRejectedValue(new Error('This household is paying through Stripe.'));

    fireEvent.click(screen.getByRole('button', { name: 'Change plan' }));
    fireEvent.click(screen.getByRole('button', { name: 'Grant plan' }));

    expect(await screen.findByText(/paying through Stripe/i)).toBeInTheDocument();
  });
});

describe('AdminAccounts early access', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useUI.mockReturnValue(immediateConfirm());
  });

  it('switches an unreleased feature on for one household, then reloads the list', async () => {
    listAccounts
      .mockResolvedValueOnce([account({ earlyAccess: { family_routines: false } })])
      .mockResolvedValueOnce([account({ earlyAccess: { family_routines: true } })]);
    setEarlyAccess.mockResolvedValue(undefined);
    render(<AdminAccounts />);
    const box = await screen.findByRole('checkbox', { name: 'Family routines for The Starners' });
    expect(box).not.toBeChecked();
    fireEvent.click(box);
    await waitFor(() => expect(setEarlyAccess).toHaveBeenCalledWith(1, 'family_routines', true));
    await waitFor(() => expect(screen.getByRole('checkbox', { name: 'Family routines for The Starners' })).toBeChecked());
  });

  // What Huddle does about somebody who shares what they shouldn't (Nate, 2026-12-28).
  it('switches a household’s sharing off, then reloads the list', async () => {
    listAccounts.mockResolvedValueOnce([account()]).mockResolvedValueOnce([account({ sharingOff: true })]);
    setSharingOff.mockResolvedValue(undefined);
    render(<AdminAccounts />);
    const box = await screen.findByRole('checkbox', { name: 'Sharing for The Starners' });
    expect(box).toBeChecked();
    fireEvent.click(box);
    await waitFor(() => expect(setSharingOff).toHaveBeenCalledWith(1, true));
    await waitFor(() => expect(screen.getByRole('checkbox', { name: 'Sharing for The Starners' })).not.toBeChecked());
  });

  it('has no early access column while every feature is released', async () => {
    listAccounts.mockResolvedValue([account({ earlyAccess: {} })]);
    render(<AdminAccounts />);
    await screen.findByText('The Starners');
    expect(screen.getByText('Sharing')).toBeInTheDocument();
    expect(screen.queryByText('Early access')).not.toBeInTheDocument();
  });
});
