import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { MutationObserver, onlineManager } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import UserMenu from './UserMenu';
import { useAuth } from '../../context/AuthContext';
import { queryClient, LOG_SET_MUTATION_KEY } from '../../lib/queryClient';
import { getQueuedWriteCount } from '../../hooks/useOutboxCount';
import { logLiveSet } from '../../api/sets';
import { TOUR_ANCHORS } from '../onboarding/tourSteps';

const mockNavigate = vi.fn();
vi.mock('react-router-dom', async (importOriginal) => {
  const actual = await importOriginal();
  return { ...actual, useNavigate: () => mockNavigate };
});
vi.mock('../../context/AuthContext', () => ({ useAuth: vi.fn() }));
// The web's real appReviewUrl unless a test switches to the App Store app's answer.
const nativeEnv = vi.hoisted(() => ({ inApp: false, openInBrowser: vi.fn() }));
vi.mock('../../lib/native', async (importOriginal) => {
  const actual = await importOriginal();
  return {
    ...actual,
    appReviewUrl: (storeUrl) => (nativeEnv.inApp && storeUrl ? `${storeUrl}?action=write-review` : actual.appReviewUrl(storeUrl)),
    openInBrowser: (...args) => nativeEnv.openInBrowser(...args),
  };
});
// Needed only by the in-flight case below: an unmocked dispatch would make a real jsdom fetch,
// which fails and lands the write on failureCount > 0 -- a state the OLD predicate counted too, so
// the test would pass either way and guard nothing. A never-resolving mock is what holds the write
// in the one state that actually distinguishes them.
vi.mock('../../api/sets', () => ({
  logLiveSet: vi.fn(),
  logSetIntoSession: vi.fn(),
  editSet: vi.fn(),
  deleteSet: vi.fn(),
  listSessionSets: vi.fn(),
}));

function renderMenu() {
  return render(
    <MemoryRouter>
      <UserMenu />
    </MemoryRouter>,
  );
}

function openMenu() {
  fireEvent.click(screen.getByRole('button', { name: /Account/ }));
}

// Queue a paused (offline) log-set write on the app's singleton client -- the source UserMenu reads
// its "unsynced changes" count from. Paused means the mutationFn never runs, so no real request.
function queueOfflineWrite() {
  onlineManager.setOnline(false);
  const observer = new MutationObserver(queryClient, {
    ...queryClient.getMutationDefaults(LOG_SET_MUTATION_KEY),
    mutationKey: LOG_SET_MUTATION_KEY,
  });
  observer
    .mutate({ mode: 'live', personId: 7, exerciseId: 1, weight: 100, reps: 5, idempotencyKey: 'k1', clientLoggedAt: 't' })
    .catch(() => {});
}

// The other half of the space: a write ONLINE and genuinely on the wire, held there by a
// never-resolving mock. Not paused, never failed -- the exact state the banner's count omits.
function startInFlightWrite() {
  onlineManager.setOnline(true);
  logLiveSet.mockReturnValue(new Promise(() => {}));
  const observer = new MutationObserver(queryClient, {
    ...queryClient.getMutationDefaults(LOG_SET_MUTATION_KEY),
    mutationKey: LOG_SET_MUTATION_KEY,
  });
  observer
    .mutate({ mode: 'live', personId: 7, exerciseId: 1, weight: 100, reps: 5, idempotencyKey: 'k2', clientLoggedAt: 't' })
    .catch(() => {});
}

describe('UserMenu', () => {
  beforeEach(() => {
    mockNavigate.mockClear();
    vi.clearAllMocks();
  });

  afterEach(() => {
    // Drop the paused mutation WITHOUT resuming it (resuming would fire a real request in jsdom).
    queryClient.getMutationCache().clear();
    onlineManager.setOnline(true);
  });

  describe('Rate Huddle', () => {
    const LISTING = 'https://apps.apple.com/us/app/huddle-workout-tracker/id6826555272';
    afterEach(() => {
      nativeEnv.inApp = false;
    });

    it('is not in the web menu, even with a listing URL configured', () => {
      useAuth.mockReturnValue({ people: [], logout: vi.fn(), isAdmin: false, client: { appStoreUrl: LISTING } });
      renderMenu();
      openMenu();
      expect(screen.getByRole('menuitem', { name: 'Contact us' })).toBeInTheDocument();
      expect(screen.queryByRole('menuitem', { name: 'Rate Huddle' })).not.toBeInTheDocument();
    });

    it("opens the App Store's write-a-review page from the app's menu", () => {
      nativeEnv.inApp = true;
      useAuth.mockReturnValue({ people: [], logout: vi.fn(), isAdmin: false, client: { appStoreUrl: LISTING } });
      renderMenu();
      openMenu();
      fireEvent.click(screen.getByRole('menuitem', { name: 'Rate Huddle' }));
      expect(nativeEnv.openInBrowser).toHaveBeenCalledWith(`${LISTING}?action=write-review`);
      expect(screen.queryByRole('menuitem', { name: 'Rate Huddle' })).not.toBeInTheDocument();
    });

    it('is not in the app menu while the listing URL is not configured', () => {
      nativeEnv.inApp = true;
      useAuth.mockReturnValue({ people: [], logout: vi.fn(), isAdmin: false, client: { appStoreUrl: '' } });
      renderMenu();
      openMenu();
      expect(screen.queryByRole('menuitem', { name: 'Rate Huddle' })).not.toBeInTheDocument();
    });
  });

  // Cheap and high-value: stops a refactor silently deleting an attribute nothing else in this
  // file references. Checked on the trigger itself, not the (unrelated) menu content.
  it('anchors the trigger button for the onboarding tour', () => {
    useAuth.mockReturnValue({ people: [], logout: vi.fn(), isAdmin: false });
    const { container } = renderMenu();
    expect(container.querySelector(`[data-tour-anchor="${TOUR_ANCHORS.ACCOUNT_MENU}"]`)).not.toBeNull();
  });

  // The trigger used to always print the household's PRIMARY person's name, which for a member is
  // somebody else -- so a member signed in as themselves saw the OWNER's name in their own header,
  // reading as "logged in as Nate" while actually signed in as Sam. It has to show the VIEWER, the
  // same selfPersonId-first fallback AppShell already uses for the default active person.
  it("shows the member's own name, not the household primary's", () => {
    useAuth.mockReturnValue({
      people: [
        { id: 1, name: 'Nate', isPrimary: true },
        { id: 2, name: 'Sam', isPrimary: false },
      ],
      membership: { accountRole: 'MEMBER', personId: 2 },
      logout: vi.fn(),
      isAdmin: false,
    });
    renderMenu();
    // Regex, not an exact string: the trigger's accessible name also carries the disclosure
    // triangle glyph, same as every other assertion on this button in this file.
    expect(screen.getByRole('button', { name: /^Sam/ })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Nate/ })).not.toBeInTheDocument();
  });

  // An owner's membership carries no personId at all (an owner need not correspond to a person),
  // so the fallback to the primary must still hold -- unaffected by this change.
  it("falls back to the household primary's name for an owner", () => {
    useAuth.mockReturnValue({
      people: [
        { id: 1, name: 'Nate', isPrimary: true },
        { id: 2, name: 'Sam', isPrimary: false },
      ],
      membership: { accountRole: 'OWNER', personId: null },
      logout: vi.fn(),
      isAdmin: false,
    });
    renderMenu();
    expect(screen.getByRole('button', { name: /^Nate/ })).toBeInTheDocument();
  });

  // Check-ins only makes sense as a coaching workflow -- a family already has a person switcher
  // and a profile. PlanFeature.CHECK_INS gates the menu item only (CheckInController itself
  // carries no plan check), same ENTRY-POINT-ONLY shape as Clients/Roster below.
  describe('Check-ins', () => {
    it('is hidden on Free and Plus', () => {
      useAuth.mockReturnValue({ people: [], logout: vi.fn(), isAdmin: false, account: { plan: 'PLUS' } });
      renderMenu();
      openMenu();

      expect(screen.queryByRole('menuitem', { name: 'Check-ins' })).not.toBeInTheDocument();
    });

    it('shows for a Pro owner', () => {
      useAuth.mockReturnValue({ people: [], logout: vi.fn(), isAdmin: false, account: { plan: 'PRO' } });
      renderMenu();
      openMenu();

      const item = screen.getByRole('menuitem', { name: 'Check-ins' });
      fireEvent.click(item);
      expect(mockNavigate).toHaveBeenCalledWith('/app/check-ins', { state: { from: '/' } });
    });

    // Every role, including a private client: recording your own weigh-in is half of what the
    // feature is for, so the plan gate must not become a role gate too.
    it('shows for a Pro member as well as the owner', () => {
      useAuth.mockReturnValue({
        people: [],
        logout: vi.fn(),
        isAdmin: false,
        account: { plan: 'PRO' },
        membership: { accountRole: 'MEMBER', personId: 2 },
      });
      renderMenu();
      openMenu();

      expect(screen.getByRole('menuitem', { name: 'Check-ins' })).toBeInTheDocument();
    });
  });

  // Who gets Family is familyAccess.js's rule (Nate, 2026-12-27). Its own tests cover the rule and the page
  // covers the address; these are the menu's half, so a link is never offered to someone the page turns away.
  describe('Family', () => {
    const HOUSEHOLD = [{ id: 1, name: 'Dad', isPrimary: true }, { id: 2, name: 'Sam' }];
    const menuAs = (auth) => {
      useAuth.mockReturnValue({ people: HOUSEHOLD, logout: vi.fn(), isAdmin: false, ...auth });
      renderMenu();
      // The trigger is named for the person once there is one, so openMenu()'s "Account" is not on it.
      fireEvent.click(screen.getByRole('button', { name: /^Dad/ }));
    };
    const family = () => screen.queryByRole('menuitem', { name: 'Family' });

    it('is first in the menu for a household of two or more, on Free and on Plus', () => {
      menuAs({ account: { plan: 'FREE' } });
      expect(screen.getAllByRole('menuitem')[0]).toBe(family());
      fireEvent.click(family());
      expect(mockNavigate).toHaveBeenCalledWith('/app/family', { state: { from: '/' } });
    });

    it('is offered on Plus too', () => {
      menuAs({ account: { plan: 'PLUS' } });
      expect(family()).toBeInTheDocument();
    });

    it('is not offered to a trainer, whose clients are not a family', () => {
      menuAs({ account: { plan: 'PRO' } });
      expect(family()).not.toBeInTheDocument();
    });

    it('is not offered to a household of one', () => {
      menuAs({ account: { plan: 'PLUS' }, people: [HOUSEHOLD[0]] });
      expect(family()).not.toBeInTheDocument();
    });

    it('is not offered to a sign-in that cannot see everyone', () => {
      menuAs({ account: { plan: 'PLUS', membersSeeEveryone: false } });
      expect(family()).not.toBeInTheDocument();
    });
  });

  it('does not show the Admin Portal item for a non-admin user', () => {
    useAuth.mockReturnValue({ people: [], logout: vi.fn(), isAdmin: false });
    renderMenu();
    openMenu();

    expect(screen.queryByRole('menuitem', { name: 'Admin Portal' })).not.toBeInTheDocument();
  });

  it('shows the Admin Portal item for an admin user and navigates to /admin on click', () => {
    useAuth.mockReturnValue({ people: [], logout: vi.fn(), isAdmin: true });
    renderMenu();
    openMenu();

    const adminItem = screen.getByRole('menuitem', { name: 'Admin Portal' });
    fireEvent.click(adminItem);

    // Every menu item now carries the originating route as navigation state, so Contact Us can
    // record which screen a bug report came from. Asserted explicitly rather than loosened to
    // `expect.anything()` -- the state is behaviour this menu is responsible for.
    expect(mockNavigate).toHaveBeenCalledWith('/admin', { state: { from: '/' } });
  });

  it('offers Contact us above Sign out and navigates with the originating screen', () => {
    useAuth.mockReturnValue({ people: [], logout: vi.fn(), isAdmin: false });
    renderMenu();
    openMenu();

    const items = screen.getAllByRole('menuitem').map((el) => el.textContent);
    expect(items).toContain('Contact us');
    expect(items.indexOf('Contact us')).toBeLessThan(items.indexOf('Sign out'));

    fireEvent.click(screen.getByRole('menuitem', { name: 'Contact us' }));
    // The `from` is what lets a bug report say which screen it came from.
    expect(mockNavigate).toHaveBeenCalledWith('/app/contact', { state: { from: '/' } });
  });

  it('offers Help directly above Contact us, so self-serve comes before asking a human', () => {
    useAuth.mockReturnValue({ people: [], logout: vi.fn(), isAdmin: false });
    renderMenu();
    openMenu();

    const items = screen.getAllByRole('menuitem').map((el) => el.textContent);
    // Adjacency, not just order: the two belong together as an escalation ladder, and a new
    // item slipped between them would break that reading without failing a looser assertion.
    expect(items.indexOf('Contact us') - items.indexOf('Help')).toBe(1);

    fireEvent.click(screen.getByRole('menuitem', { name: 'Help' }));
    expect(mockNavigate).toHaveBeenCalledWith('/app/help', { state: { from: '/' } });
  });

  it('keeps every menu label mutually non-containing, so Playwright substring matching stays unambiguous', () => {
    useAuth.mockReturnValue({ people: [], logout: vi.fn(), isAdmin: true });
    renderMenu();
    openMenu();

    // Playwright's getByRole(name:) is a case-insensitive SUBSTRING match, so one label
    // containing another makes a selector on the shorter one ambiguous across this whole
    // screen. "Help" was added under that constraint; this is what keeps the next label honest.
    const labels = screen.getAllByRole('menuitem').map((el) => el.textContent.toLowerCase());
    for (const a of labels) {
      const containedBy = labels.filter((b) => b !== a && b.includes(a));
      expect(containedBy, `"${a}" is a substring of ${JSON.stringify(containedBy)}`).toEqual([]);
    }
  });

  it('logs out immediately when there are no unsynced changes', () => {
    const logout = vi.fn();
    useAuth.mockReturnValue({ people: [], logout, isAdmin: false });
    renderMenu();
    openMenu();

    fireEvent.click(screen.getByRole('menuitem', { name: 'Sign out' }));
    expect(logout).toHaveBeenCalledOnce();
  });

  it('warns before discarding queued offline writes on logout, and only logs out on confirm', async () => {
    const logout = vi.fn();
    useAuth.mockReturnValue({ people: [], logout, isAdmin: false });
    queueOfflineWrite();
    await waitFor(() => expect(getQueuedWriteCount(queryClient)).toBe(1));

    renderMenu();
    openMenu();
    fireEvent.click(screen.getByRole('menuitem', { name: 'Sign out' }));

    // The warning appears and logout is NOT called yet -- no silent data loss.
    expect(screen.getByText(/synced yet/i)).toBeInTheDocument();
    expect(logout).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('menuitem', { name: /Sign out anyway/i }));
    expect(logout).toHaveBeenCalledOnce();
  });

  // The gap this guard had. Logout clears the in-memory outbox AND its persisted copy, so a write
  // that is merely ON THE WIRE loses its retry with nothing left to replay from -- yet the banner's
  // display count deliberately reports 0 for it, and that is what the guard used to ask. Narrow in
  // practice (the serial outbox scope means only the LAST write of a drain is ever in flight), but
  // AuthContext's logout comment claims outright that this warning makes the discard "a confirmed
  // choice, not silent data loss".
  it('warns when the only unsynced write is still in flight -- the case the banner count ignores', async () => {
    const logout = vi.fn();
    useAuth.mockReturnValue({ people: [], logout, isAdmin: false });
    startInFlightWrite();
    await waitFor(() => expect(logLiveSet).toHaveBeenCalled());
    // Pinned deliberately: this is the value the guard used to read, and why it stayed silent.
    expect(getQueuedWriteCount(queryClient)).toBe(0);

    renderMenu();
    openMenu();
    fireEvent.click(screen.getByRole('menuitem', { name: 'Sign out' }));

    expect(screen.getByText(/synced yet/i)).toBeInTheDocument();
    expect(logout).not.toHaveBeenCalled();
  });

  // AppShellSkeleton renders a real Header so the boot paint matches the loaded one, but that
  // whole tree is unmounted the moment ProtectedRoute swaps in AppShell -- taking `open` with it.
  // A menu opened during boot therefore closed itself with no sign the tap was discarded (a 2.7s
  // window under load; see docs/incidents/2026-08-13-e2e-parallel-flakiness.md). The trigger stays
  // rendered so the layout doesn't shift -- it just isn't armed until the real Header mounts.
  it('does not open a menu that boot is about to discard', () => {
    useAuth.mockReturnValue({ people: [], logout: vi.fn(), isAdmin: false });
    render(
      <MemoryRouter>
        <UserMenu booting />
      </MemoryRouter>,
    );

    const trigger = screen.getByRole('button', { name: /Account/ });
    expect(trigger).toBeVisible();
    expect(trigger).toBeDisabled();

    fireEvent.click(trigger);
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
    expect(screen.queryByRole('menuitem', { name: 'Sign out' })).not.toBeInTheDocument();
  });

  it('is armed once boot is done', () => {
    useAuth.mockReturnValue({ people: [], logout: vi.fn(), isAdmin: false });
    renderMenu();

    expect(screen.getByRole('button', { name: /Account/ })).toBeEnabled();
    openMenu();
    expect(screen.getByRole('menuitem', { name: 'Sign out' })).toBeInTheDocument();
  });

  // Switching household. The account menu is the only way in, so what it offers -- and what it says
  // before it acts -- is the whole feature's surface.
  describe('switch household', () => {
    const TWO = [
      { accountId: 1, accountName: "Nate's House", accountRole: 'OWNER' },
      { accountId: 2, accountName: 'The Wilsons', accountRole: 'MEMBER' },
    ];

    function authWith(overrides = {}) {
      return {
        people: [],
        logout: vi.fn(),
        isAdmin: false,
        account: { id: 1 },
        accounts: TWO,
        switchAccount: vi.fn().mockResolvedValue(undefined),
        ...overrides,
      };
    }

    it('offers nothing to switch to when the login has one household', () => {
      useAuth.mockReturnValue(authWith({ accounts: [TWO[0]] }));
      renderMenu();
      openMenu();

      expect(screen.queryByRole('menuitem', { name: /Switch to/ })).not.toBeInTheDocument();
    });

    // An older auth snapshot carries no households at all. That must read as "nowhere to go" and
    // hide the entry, not throw -- the field is additive and its absence is meaningful, which is
    // why it needed no SNAPSHOT_VERSION bump.
    it('hides the entry rather than erroring when households is absent', () => {
      useAuth.mockReturnValue(authWith({ accounts: undefined }));
      renderMenu();
      openMenu();

      expect(screen.queryByRole('menuitem', { name: /Switch to/ })).not.toBeInTheDocument();
    });

    it('lists the OTHER households by name, never the one already open', () => {
      useAuth.mockReturnValue(authWith());
      renderMenu();
      openMenu();

      expect(screen.getByRole('menuitem', { name: 'Switch to The Wilsons' })).toBeInTheDocument();
      expect(screen.queryByRole('menuitem', { name: /Switch to Nate/ })).not.toBeInTheDocument();
    });

    it('switches straight away when nothing is queued', async () => {
      const auth = authWith();
      useAuth.mockReturnValue(auth);
      renderMenu();
      openMenu();

      fireEvent.click(screen.getByRole('menuitem', { name: 'Switch to The Wilsons' }));

      await waitFor(() => expect(auth.switchAccount).toHaveBeenCalledWith(2));
      await waitFor(() => expect(mockNavigate).toHaveBeenCalledWith('/app/log'));
    });

    /**
     * ⚠️ THE WORDING IS THE TEST. Logging out CLEARS this device's outbox, so its confirm says the
     * work "will be lost". Switching household does not: the outgoing household's queued writes
     * stay on their own IndexedDB key, so they are suspended and come back on switching back.
     *
     * Telling someone their work is about to be destroyed when it is not is its own kind of bug --
     * it pushes people into waiting out a sync they never needed to wait for. This pins the two
     * apart so a later tidy-up cannot collapse them into one message.
     */
    it('warns about SUSPENSION, not loss, when writes are still queued', async () => {
      useAuth.mockReturnValue(authWith());
      renderMenu();
      queueOfflineWrite();
      await waitFor(() => expect(getQueuedWriteCount(queryClient)).toBe(1));
      openMenu();

      fireEvent.click(screen.getByRole('menuitem', { name: 'Switch to The Wilsons' }));

      const dialog = await screen.findByRole('alertdialog', { name: 'Unsynced changes' });
      expect(dialog).toHaveTextContent(/stay saved here and sync when you switch back/i);
      expect(dialog).not.toHaveTextContent(/lost/i);
    });

    it('does not switch until the queued-writes notice is acknowledged', async () => {
      const auth = authWith();
      useAuth.mockReturnValue(auth);
      renderMenu();
      queueOfflineWrite();
      await waitFor(() => expect(getQueuedWriteCount(queryClient)).toBe(1));
      openMenu();

      fireEvent.click(screen.getByRole('menuitem', { name: 'Switch to The Wilsons' }));
      await screen.findByRole('alertdialog', { name: 'Unsynced changes' });
      expect(auth.switchAccount).not.toHaveBeenCalled();

      fireEvent.click(screen.getByRole('menuitem', { name: 'Switch anyway' }));
      await waitFor(() => expect(auth.switchAccount).toHaveBeenCalledWith(2));
    });

    it('stays put when the notice is declined', async () => {
      const auth = authWith();
      useAuth.mockReturnValue(auth);
      renderMenu();
      queueOfflineWrite();
      await waitFor(() => expect(getQueuedWriteCount(queryClient)).toBe(1));
      openMenu();

      fireEvent.click(screen.getByRole('menuitem', { name: 'Switch to The Wilsons' }));
      await screen.findByRole('alertdialog', { name: 'Unsynced changes' });
      fireEvent.click(screen.getByRole('button', { name: 'Stay here' }));

      expect(auth.switchAccount).not.toHaveBeenCalled();
      expect(screen.getByRole('menuitem', { name: 'Switch to The Wilsons' })).toBeInTheDocument();
    });

    // A failed switch tore nothing down -- establishSession only commits after /me answers -- so
    // the person is still in the household they were already in, and the menu is still usable.
    it('leaves the session intact when the switch fails', async () => {
      const auth = authWith({ switchAccount: vi.fn().mockRejectedValue(new Error('offline')) });
      useAuth.mockReturnValue(auth);
      renderMenu();
      openMenu();

      fireEvent.click(screen.getByRole('menuitem', { name: 'Switch to The Wilsons' }));

      await waitFor(() => expect(auth.switchAccount).toHaveBeenCalled());
      expect(mockNavigate).not.toHaveBeenCalled();
    });
  });
});

it('walks its items with the arrow keys, round the ends', () => {
  renderMenu();
  openMenu();
  const items = screen.getAllByRole('menuitem').filter((el) => !el.disabled);
  const key = (name) => fireEvent.keyDown(document.activeElement, { key: name });
  key('End');
  expect(items.at(-1)).toHaveFocus();
  key('ArrowDown');
  expect(items[0]).toHaveFocus();
  key('ArrowUp');
  expect(items.at(-1)).toHaveFocus();
});

// 2.7's end user test, ACC-F14: the focus went to the top of the page.
it('gives the focus back to its button on Escape', () => {
  renderMenu();
  openMenu();
  fireEvent.keyDown(document.activeElement, { key: 'End' });
  fireEvent.keyDown(document.activeElement, { key: 'Escape' });
  expect(document.activeElement).toHaveAttribute('aria-haspopup', 'menu');
});
