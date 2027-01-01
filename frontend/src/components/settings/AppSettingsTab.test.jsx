import { QueryClient, QueryClientProvider, onlineManager } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import AppSettingsTab from './AppSettingsTab';
import { createTag } from '../../api/tags';
import { setBodyWeightTracking } from '../../api/bodyWeights';
import { setMemberVisibility, setMuscleMap, updateDefaultUnit } from '../../api/account';
import { setRestTimerPreference, setStepperIncrements, setSuggestWeights } from '../../api/people';
import { useAuth } from '../../context/AuthContext';
import { useUI } from '../../context/UIContext';
import { useTags } from '../../hooks/useTags';
import { __resetOfflineModeForTests, isOfflinePinned } from '../../lib/offlineMode';
import { getTrainerMessages, setTrainerMessages } from '../../api/reminders';
import { listImports } from '../../api/dataImport';
import { getHistory, getHistoryWindow } from '../../api/sessions';
import { getSubscription } from '../../api/billing';
import { queryKeys } from '../../api/queryKeys';

// Every setting here is household-wide -- no dependence on which person is active. The rest timer
// is per-person but shown for everyone at once, persisted account-side (not localStorage).
// Link is needed now that the Free-tier import prompt offers a route to the billing screen. A
// plain anchor keeps this mock as thin as it was -- the test asserts the href, not routing.
// App settings is a list with a page per setting (Duet loop 5, N14): renderTab(id) opens one, as
// /app/settings/<id> does, and renderTab() is the list.
const mockRoute = { section: undefined };
vi.mock('../../hooks/useWorkoutRunning', () => ({ useWorkoutRunning: () => false }));
vi.mock('react-router-dom', () => ({
  useNavigate: () => vi.fn(),
  useLocation: () => ({ pathname: '/app/settings/data', search: '', state: null }),
  useParams: () => ({ section: mockRoute.section }),
  Link: ({ to, state: _, children, ...rest }) => (
    <a href={to} {...rest}>
      {children}
    </a>
  ),
}));
vi.mock('../../api/tags', () => ({
  createTag: vi.fn(),
  deleteTag: vi.fn(),
  renameTag: vi.fn(),
  listTags: vi.fn(),
}));
vi.mock('../../api/account', () => ({ updateDefaultUnit: vi.fn(), setMemberVisibility: vi.fn(), setMuscleMap: vi.fn() }));
vi.mock('../../api/bodyWeights', () => ({ setBodyWeightTracking: vi.fn() }));
vi.mock('../../api/billing', () => ({ getSubscription: vi.fn() }));
vi.mock('../../api/export', () => ({ downloadAllPeopleZip: vi.fn() }));
vi.mock('../../api/dataImport', () => ({ listImports: vi.fn(), undoImport: vi.fn() }));
vi.mock('../../api/sessions', () => ({ getHistory: vi.fn(), getHistoryWindow: vi.fn() }));
vi.mock('../../api/people', () => ({ setRestTimerPreference: vi.fn(), setStepperIncrements: vi.fn(), setSuggestWeights: vi.fn() }));
vi.mock('../../api/reminders', () => ({ getTrainerMessages: vi.fn(), setTrainerMessages: vi.fn() }));
vi.mock('../../context/AuthContext', () => ({ useAuth: vi.fn() }));
vi.mock('../../context/UIContext', () => ({ useUI: vi.fn() }));
vi.mock('../../context/AppStateContext', () => ({ useAppState: () => ({ activePersonId: 7 }) }));
let mockPrograms = [];
vi.mock('../../hooks/usePrograms', () => ({ usePrograms: () => ({ programs: mockPrograms }) }));
vi.mock('../../hooks/useTags', () => ({ useTags: vi.fn() }));

// The Data card participates in the query cache (an undo invalidates everything derived from
// sets), so the component needs a provider. One helper rather than a wrapper repeated per test.
function renderTab(section, client = new QueryClient({ defaultOptions: { queries: { retry: false } } })) {
  mockRoute.section = section;
  return render(
    <QueryClientProvider client={client}>
      <AppSettingsTab />
    </QueryClientProvider>,
  );
}

describe('AppSettingsTab tag management', () => {
  let refetchTags;

  beforeEach(() => {
    vi.clearAllMocks();
    listImports.mockResolvedValue([]);
    getHistory.mockResolvedValue([{ id: 1 }]);
    getHistoryWindow.mockResolvedValue({ hiddenSessions: 0 });
    onlineManager.setOnline(true);
    createTag.mockResolvedValue({ id: 1, name: 'Legs' });
    refetchTags = vi.fn().mockResolvedValue();
    useAuth.mockReturnValue({ account: { defaultUnit: 'lb' }, people: [], refreshPeople: vi.fn() });
    useUI.mockReturnValue({ openConfirm: vi.fn(), showToast: vi.fn() });
    useTags.mockReturnValue({ tags: [], loading: false, refetch: refetchTags });
  });
  afterEach(() => onlineManager.setOnline(true));

  it('shows an error and does not add a tag when the name is blank', async () => {
    renderTab('tags');

    fireEvent.click(screen.getByRole('button', { name: 'Add' }));

    expect(await screen.findByText('Enter a tag name.')).toBeInTheDocument();
    expect(createTag).not.toHaveBeenCalled();

    fireEvent.change(screen.getByPlaceholderText('New tag name'), { target: { value: 'Legs' } });
    expect(screen.queryByText('Enter a tag name.')).not.toBeInTheDocument();
  });

  it('creates a tag once a name is provided', async () => {
    renderTab('tags');

    fireEvent.change(screen.getByPlaceholderText('New tag name'), { target: { value: 'Legs' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add' }));

    await waitFor(() => expect(createTag).toHaveBeenCalledWith('Legs'));
    expect(refetchTags).toHaveBeenCalled();
  });

  // NUM-F14: "1045 sets", and "the 2 sets and 0 workouts it added" for a file that only added to workouts there.
  it('says what an import brought, and leaves out workouts where it made none', async () => {
    const openConfirm = vi.fn();
    useUI.mockReturnValue({ openConfirm, showToast: vi.fn() });
    useAuth.mockReturnValue({ account: { defaultUnit: 'lb' }, people: [{ id: 7, name: 'Sam' }], refreshPeople: vi.fn() });
    listImports.mockResolvedValue([
      { id: 1, filename: 'all.csv', personName: 'Sam', createdAt: '2026-12-30T12:00:00Z', setCount: 1045, sessionCount: 191 },
      { id: 2, filename: 'two.csv', personName: 'Sam', createdAt: '2026-12-30T12:00:00Z', setCount: 2, sessionCount: 0 },
    ]);
    renderTab('data');
    expect(await screen.findByText((_, el) => el.childElementCount === 0 && /· 1,045 sets$/.test(el.textContent))).toBeInTheDocument();
    for (const button of screen.getAllByRole('button', { name: 'Undo' })) fireEvent.click(button);
    expect(openConfirm.mock.calls.map(([words]) => words.split(' it added')[0])).toEqual([
      'This removes the 1,045 sets and 191 workouts', 'This removes the 2 sets',
    ]);
  });

  it('no longer renders an exercises section', () => {
    renderTab('tags');
    expect(screen.queryByRole('button', { name: '+ Add exercise' })).not.toBeInTheDocument();
    expect(screen.queryByPlaceholderText('Search all exercises to add')).not.toBeInTheDocument();
  });

  // Settings is the one place these are reachable any time, not just at signup or checkout.
  it('links to Terms and Privacy Policy', () => {
    renderTab();

    expect(screen.getByRole('link', { name: 'Terms' })).toHaveAttribute('href', 'https://huddle.fitness/terms.html');
    expect(screen.getByRole('link', { name: 'Privacy Policy' })).toHaveAttribute(
      'href',
      'https://huddle.fitness/privacy.html',
    );
  });

  // The family safety page is for households. A snapshot with no vocab falls back to the family
  // nouns, so it shows there too; a trainer's practice is not told how its clients' "kids" are kept
  // safe.
  it('links the family safety page on a household, and not on a practice', () => {
    renderTab();
    expect(screen.getByRole('link', { name: 'How we keep kids safe' })).toHaveAttribute(
      'href',
      'https://huddle.fitness/family-safety.html',
    );

    cleanup();
    useAuth.mockReturnValue({
      account: { defaultUnit: 'lb', vocab: { account: 'practice', owner: 'trainer', member: 'client', manager: 'assistant' } },
      people: [],
      refreshPeople: vi.fn(),
    });
    renderTab();
    expect(screen.queryByRole('link', { name: 'How we keep kids safe' })).not.toBeInTheDocument();
  });

  // The build stamp existed, but only inside Contact Us's "What gets sent" disclosure -- so finding
  // out which version you were on meant starting a bug report and expanding a panel. It is the
  // first thing any support conversation asks for. ("dev" is what APP_BUILD resolves to under
  // Vitest, which does not apply vite.config.js's define.)
  it('shows which build this is, without having to start a bug report', () => {
    renderTab();

    expect(screen.getByText(/^Huddle · (Build|Version) /)).toBeInTheDocument();
  });

  // HUDDLE is filed with the USPTO. This is the app's one written trademark claim (there is
  // deliberately no ™ on the sign-in lockup or the header), so it must not quietly disappear.
  it('carries the trademark notice in About', () => {
    renderTab();

    expect(
      screen.getByText('Huddle™ and the Huddle logo are trademarks of Starner Consulting Co.')
    ).toBeInTheDocument();
  });
});

describe('AppSettingsTab rest timer toggle', () => {
  let refreshPeople;

  beforeEach(() => {
    vi.clearAllMocks();
    listImports.mockResolvedValue([]);
    getHistory.mockResolvedValue([{ id: 1 }]);
    getHistoryWindow.mockResolvedValue({ hiddenSessions: 0 });
    onlineManager.setOnline(true);
    refreshPeople = vi.fn().mockResolvedValue();
    setRestTimerPreference.mockResolvedValue({});
    useAuth.mockReturnValue({
      account: { defaultUnit: 'lb' },
      people: [
        { id: 7, name: 'Nate', restTimerEnabled: true },
        { id: 8, name: 'Sam', restTimerEnabled: true },
      ],
      refreshPeople,
    });
    useUI.mockReturnValue({ openConfirm: vi.fn(), showToast: vi.fn() });
    useTags.mockReturnValue({ tags: [], loading: false, refetch: vi.fn().mockResolvedValue() });
  });
  afterEach(() => onlineManager.setOnline(true));

  it('renders a toggle for every person and configures each independently', async () => {
    renderTab('rest');

    // A per-person switch for each household member, all shown at once (Duet loop 5, N14).
    expect(screen.getByRole('switch', { name: 'Rest timer for Nate' })).toBeChecked();
    expect(screen.getByRole('switch', { name: 'Rest timer for Sam' })).toBeChecked();

    fireEvent.click(screen.getByRole('switch', { name: 'Rest timer for Nate' }));

    await waitFor(() => expect(setRestTimerPreference).toHaveBeenCalledWith(7, false));
    expect(setRestTimerPreference).not.toHaveBeenCalledWith(8, expect.anything());
    expect(refreshPeople).toHaveBeenCalled();
  });

  // Adults only, and turning it off deletes the weights (Nate, 2026-12-26).
  it('asks whether somebody is an adult before turning body weight on, and before deleting it', () => {
    const openConfirm = vi.fn();
    useUI.mockReturnValue({ openConfirm, showToast: vi.fn() });
    useAuth.mockReturnValue({
      ...useAuth(),
      people: [{ id: 7, name: 'Nate', bodyWeightOn: true }, { id: 8, name: 'Sam', bodyWeightOn: false }],
    });
    renderTab('body-weight');
    fireEvent.click(screen.getByRole('switch', { name: 'Body weight for Sam' }));
    fireEvent.click(screen.getByRole('switch', { name: 'Body weight for Nate' }));

    expect(setBodyWeightTracking).not.toHaveBeenCalled();
    const [[, turnOn, adult], [warning]] = openConfirm.mock.calls;
    expect(adult).toMatchObject({ title: 'Is Sam 18 or older?', confirmLabel: 'Yes, turn on' });
    expect(warning).toMatch(/deletes every weight/);
    act(() => void turnOn());
    expect(setBodyWeightTracking).toHaveBeenCalledWith(8, true);
  });

  it('turns suggested weights on and off for each person', async () => {
    useAuth.mockReturnValue({
      ...useAuth(),
      people: [{ id: 7, name: 'Nate', suggestWeights: true }, { id: 8, name: 'Sam', suggestWeights: false }],
    });
    renderTab();
    expect(await screen.findByRole('link', { name: /Suggested weights\s*On for 1 of 2/ })).toBeInTheDocument();
    cleanup();
    renderTab('suggestions');
    expect(screen.getByRole('switch', { name: 'Suggested weights for Nate' })).toBeChecked();
    fireEvent.click(screen.getByRole('switch', { name: 'Suggested weights for Sam' }));
    await waitFor(() => expect(setSuggestWeights).toHaveBeenCalledWith(8, true));
    expect(refreshPeople).toHaveBeenCalled();
  });

  // One of its two places (Nate, 2026-12-27); the other is the player's routine list (TimedPlayer.test.jsx).
  it('has the switch that says the next exercise, off to start, only where the device can speak', () => {
    renderTab();
    expect(screen.queryByText('Voice cues')).toBeNull();
    cleanup();

    vi.stubGlobal('speechSynthesis', {});
    renderTab();
    expect(screen.getByText('Voice cues')).toBeInTheDocument();
    cleanup();
    renderTab('voice');
    expect(screen.getByRole('switch', { name: 'Voice cues' })).not.toBeChecked();
    // Clear to somebody new (Nate, 2026-12-29): what it is, whose phone, how to stop it, why it may be quiet.
    expect(screen.getByText('Hear what\u2019s next during timed routines.')).toBeInTheDocument();
    expect(screen.getByText(/Only this device speaks\. To turn it on or off during a routine, tap Routine/)).toBeInTheDocument();
    expect(screen.getByText(/only while it\u2019s open on screen/)).toBeInTheDocument();
    vi.unstubAllGlobals();
  });
});

describe('AppSettingsTab offline mode toggle', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    listImports.mockResolvedValue([]);
    getHistory.mockResolvedValue([{ id: 1 }]);
    getHistoryWindow.mockResolvedValue({ hiddenSessions: 0 });
    onlineManager.setOnline(true);
    useAuth.mockReturnValue({ account: { defaultUnit: 'lb' }, people: [], refreshPeople: vi.fn() });
    useUI.mockReturnValue({ openConfirm: vi.fn(), showToast: vi.fn() });
    useTags.mockReturnValue({ tags: [], loading: false, refetch: vi.fn().mockResolvedValue() });
  });

  afterEach(() => {
    __resetOfflineModeForTests();
    onlineManager.setOnline(true);
  });

  it('is a device-wide setting, not scoped to any person', () => {
    renderTab('offline');
    expect(screen.getByRole('switch', { name: 'Offline mode' })).not.toBeChecked();
  });

  it('pins the app offline when switched on, and back on when switched off', () => {
    renderTab('offline');

    fireEvent.click(screen.getByRole('switch', { name: 'Offline mode' }));
    expect(isOfflinePinned()).toBe(true);
    expect(screen.getByRole('switch', { name: 'Offline mode' })).toBeChecked();

    fireEvent.click(screen.getByRole('switch', { name: 'Offline mode' }));
    expect(isOfflinePinned()).toBe(false);
  });
});

describe('AppSettingsTab offline gating', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    listImports.mockResolvedValue([]);
    getHistory.mockResolvedValue([{ id: 1 }]);
    getHistoryWindow.mockResolvedValue({ hiddenSessions: 0 });
    onlineManager.setOnline(false);
    useAuth.mockReturnValue({
      account: { defaultUnit: 'lb' },
      people: [{ id: 7, name: 'Nate', restTimerEnabled: true }],
      refreshPeople: vi.fn(),
    });
    useUI.mockReturnValue({ openConfirm: (_msg, onConfirm) => onConfirm(), showToast: vi.fn() });
    useTags.mockReturnValue({ tags: [{ id: 1, name: 'Legs' }], loading: false, refetch: vi.fn().mockResolvedValue() });
  });

  afterEach(() => onlineManager.setOnline(true));

  it('disables the unit, rest-timer, and tag controls but leaves the Offline Mode toggle itself enabled', () => {
    renderTab('units');
    expect(screen.getByRole('button', { name: 'lb' })).toBeDisabled();
    cleanup();
    renderTab('rest');
    expect(screen.getByRole('switch', { name: 'Rest timer for Nate' })).toBeDisabled();
    cleanup();
    renderTab('tags');
    expect(screen.getByRole('button', { name: 'Add' })).toBeDisabled();
    cleanup();

    // The Offline Mode toggle itself is the one control that must keep working offline --
    // it's how someone gets back online, and it's a purely local setting either way.
    renderTab('offline');
    expect(screen.getByRole('switch', { name: 'Offline mode' })).not.toBeDisabled();
  });

  it('does not call the API when clicking a disabled unit button', () => {
    renderTab('units');

    fireEvent.click(screen.getByRole('button', { name: 'lb' }));

    expect(updateDefaultUnit).not.toHaveBeenCalled();
  });

  // Importing is a Plus feature and the backend answers 403, so a Free household must get the
  // explanation INSTEAD of a control -- offering a button that cannot work is the "spinner over a
  // request that will never succeed" shape the degraded-conditions contract forbids.
  describe('the import entry point', () => {
    it('offers Plus instead of a button on a Free household', () => {
      useAuth.mockReturnValue({
        account: { defaultUnit: 'lb', plan: 'FREE' },
        people: [],
        refreshPeople: vi.fn(),
      });
      renderTab('data');

      expect(screen.queryByRole('button', { name: 'Import data' })).not.toBeInTheDocument();
      expect(screen.getByRole('link', { name: 'Import data Unlock with Plus' })).toHaveAttribute('href', '/app/billing');
    });

    it('offers the real control on a Plus household', () => {
      useAuth.mockReturnValue({
        account: { defaultUnit: 'lb', plan: 'PLUS' },
        people: [],
        refreshPeople: vi.fn(),
      });
      renderTab('data');

      expect(screen.getByRole('button', { name: 'Import data' })).toBeInTheDocument();
      expect(screen.queryByText(/with Plus/)).not.toBeInTheDocument();
    });

    // EXPORTING IS NOT GATED, on either plan. This is the assertion that stops someone "tidying"
    // the two controls into one gate later: a household must always be able to take its own data
    // out, and the privacy policy's self-serve data rights depend on it.
    it('never gates exporting, even on Free', () => {
      useAuth.mockReturnValue({
        account: { defaultUnit: 'lb', plan: 'FREE' },
        people: [],
        refreshPeople: vi.fn(),
      });
      renderTab('data');

      expect(screen.getByRole('button', { name: 'Export all data' })).toBeInTheDocument();
    });

    // An auth snapshot written before billing shipped carries no plan. Showing the real control
    // and letting the server answer beats telling a paying household its import is unavailable.
    it('shows the control when the plan is unknown', () => {
      useAuth.mockReturnValue({
        account: { defaultUnit: 'lb' },
        people: [],
        refreshPeople: vi.fn(),
      });
      renderTab('data');

      expect(screen.getByRole('button', { name: 'Import data' })).toBeInTheDocument();
    });
  });
});

// A member's Settings is trimmed to what is actually theirs. Household-wide controls are hidden
// rather than greyed: they are MANAGE_HOUSEHOLD / DELETE_SHARED_RESOURCE / IMPORT_DATA /
// EXPORT_ACCOUNT_DATA, which a member can never hold, so a dead control would be pure noise.
describe('AppSettingsTab as a member', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useUI.mockReturnValue({ openConfirm: vi.fn(), showToast: vi.fn() });
    useTags.mockReturnValue({ tags: [{ id: 1, name: 'Push' }], isLoading: false });
    listImports.mockResolvedValue([]);
    getHistory.mockResolvedValue([{ id: 1 }]);
    getHistoryWindow.mockResolvedValue({ hiddenSessions: 0 });
    useAuth.mockReturnValue({
      account: { id: 1, defaultUnit: 'lb', plan: 'PLUS' },
      membership: { accountRole: 'MEMBER', personId: 2, membersSeeEveryone: true },
      people: [
        { id: 1, name: 'Nate', isPrimary: true, restTimerEnabled: true },
        { id: 2, name: 'Samuel', isPrimary: false, restTimerEnabled: true },
      ],
      refreshPeople: vi.fn(),
    });
  });

  // The value is genuinely useful to them -- it is what their own new sets get recorded in --
  // while a dead switch communicates only that something is broken.
  // On the list, two rows say so: Units and the muscle highlighter (Duet loop 5, N14).
  it('shows the household unit as a value, not a toggle', async () => {
    renderTab();
    expect(await screen.findAllByText('Set by the household owner')).toHaveLength(3);
    cleanup();
    renderTab('units');
    expect(await screen.findByText('Set by the household owner.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'kg' })).not.toBeInTheDocument();
  });

  it('shows the muscle highlighter as a value, not a toggle', async () => {
    renderTab('muscles');
    await screen.findByText('Set by the household owner.');
    expect(screen.queryByRole('switch', { name: 'Muscle highlighter' })).not.toBeInTheDocument();
  });

  // A sibling's rest-timer preference is not information a member needs, and their own row must
  // stay live -- turning the timer off mid-workout must not require the owner.
  // Asked of nobody who has no trainer: this household is on Plus.
  it('has no trainer reminders on a family plan', async () => {
    renderTab();
    await screen.findByText('Units');
    expect(screen.queryByText(/reminders/i)).not.toBeInTheDocument();
    expect(getTrainerMessages).not.toHaveBeenCalled();
  });

  it('lets a client turn their trainer’s reminders off', async () => {
    useAuth.mockReturnValue({
      ...useAuth(),
      account: { id: 1, defaultUnit: 'lb', plan: 'PRO', vocab: { owner: 'trainer', member: 'client' } },
    });
    getTrainerMessages.mockResolvedValue({ on: true });
    setTrainerMessages.mockResolvedValue({ on: false });
    renderTab();
    expect(await screen.findByRole('link', { name: /Trainer reminders\s*On/ })).toBeInTheDocument();
    cleanup();

    renderTab('reminders');
    const reminders = await screen.findByRole('switch', { name: 'Reminders' });
    expect(reminders).toBeChecked();
    fireEvent.click(reminders);
    await waitFor(() => expect(reminders).not.toBeChecked());
    expect(setTrainerMessages).toHaveBeenCalledWith(false);
  });

  // Seen on lower: a reload right after switching it off restored the copy saved just before.
  it('checks trainer reminders again rather than trusting a copy saved moments ago', async () => {
    useAuth.mockReturnValue({ ...useAuth(), account: { id: 1, defaultUnit: 'lb', plan: 'PRO' } });
    getTrainerMessages.mockResolvedValue({ on: false });
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 60_000 } } });
    client.setQueryData(['trainer-messages'], { on: true });
    renderTab('reminders', client);
    await waitFor(() => expect(screen.getByRole('switch', { name: 'Reminders' })).not.toBeChecked());
  });

  it('leaves suggested weights to a client’s trainer, and to a family member themselves', async () => {
    renderTab();
    expect(await screen.findByRole('link', { name: /^Suggested weights/ })).toBeInTheDocument();
    cleanup();
    useAuth.mockReturnValue({ ...useAuth(), account: { id: 1, defaultUnit: 'lb', plan: 'PRO' } });
    getTrainerMessages.mockResolvedValue({ on: true });
    renderTab();
    expect(await screen.findByRole('link', { name: /^Units/ })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /^Suggested weights/ })).not.toBeInTheDocument();
  });

  it('shows only their own rest-timer row, still interactive', async () => {
    renderTab('rest');
    await screen.findAllByText('Samuel');
    expect(screen.queryByText('Nate')).not.toBeInTheDocument();
    expect(screen.getByRole('switch', { name: 'Rest timer for Samuel' })).toBeEnabled();
  });

  // No Data row on the list, and its address lands on the list rather than on the page.
  it('hides the whole-household export and import section', async () => {
    renderTab();
    expect(await screen.findByRole('link', { name: /^Units/ })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /^Data/ })).not.toBeInTheDocument();
    cleanup();
    renderTab('data');
    expect(await screen.findByRole('link', { name: /^Units/ })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Export all data' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Import data' })).not.toBeInTheDocument();
  });

  // Creating and applying tags stays open to members. Deleting one they didn't create, or one
  // somebody else has already applied, is not -- `deletable` is the server's own answer to "would
  // DELETE succeed for me right now" (TagDto), so the client never re-derives that from raw ids.
  it('hides the delete control on a tag they cannot delete', async () => {
    useTags.mockReturnValue({ tags: [{ id: 1, name: 'Push', deletable: false }], isLoading: false });
    renderTab('tags');
    expect(await screen.findByText('Push')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Delete tag Push' })).not.toBeInTheDocument();
  });

  // The one they made, and nobody else has applied yet.
  it('shows the delete control on a tag the member may delete', async () => {
    useTags.mockReturnValue({ tags: [{ id: 1, name: 'Push', deletable: true }], isLoading: false });
    renderTab('tags');
    expect(await screen.findByText('Push')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Delete tag Push' })).toBeInTheDocument();
  });

  it('leaves adding a tag to the exercise or routine for a trainer’s client', async () => {
    useTags.mockReturnValue({ tags: [{ id: 1, name: 'Push', deletable: true }], isLoading: false });
    renderTab('tags');
    expect(await screen.findByPlaceholderText('New tag name')).toBeInTheDocument();
    cleanup();
    useAuth.mockReturnValue({ ...useAuth(), account: { id: 1, defaultUnit: 'lb', plan: 'PRO', membersSeeEveryone: false } });
    renderTab('tags');
    expect(await screen.findByText(/^The tags on your exercises and routines\./)).toBeInTheDocument();
    expect(screen.getByText('Push')).toBeInTheDocument();
    expect(screen.queryByPlaceholderText('New tag name')).not.toBeInTheDocument();
  });
});

// Pro's member-visibility toggle. The privacy claim on the pricing page is only as good as who is
// allowed to change it, so most of this is about who does NOT see the control.
describe('AppSettingsTab member visibility', () => {
  const PRO_VOCAB = { account: 'practice', owner: 'trainer', member: 'client', manager: 'assistant', group: 'group' };

  function signedInAs(accountRole, account) {
    useAuth.mockReturnValue({
      account,
      membership: accountRole ? { accountRole } : null,
      people: [],
      refreshPeople: vi.fn(),
    });
  }

  beforeEach(() => {
    vi.clearAllMocks();
    listImports.mockResolvedValue([]);
    getHistory.mockResolvedValue([{ id: 1 }]);
    getHistoryWindow.mockResolvedValue({ hiddenSessions: 0 });
    onlineManager.setOnline(true);
    useUI.mockReturnValue({ openConfirm: vi.fn(), showToast: vi.fn() });
    useTags.mockReturnValue({ tags: [], loading: false, refetch: vi.fn() });
    setMemberVisibility.mockResolvedValue({});
  });
  afterEach(() => onlineManager.setOnline(true));

  it("offers the owner of a Pro account both states, in the account's own words", () => {
    signedInAs('OWNER', { defaultUnit: 'lb', plan: 'PRO', membersSeeEveryone: false, vocab: PRO_VOCAB });
    renderTab('privacy');

    expect(screen.getByText('Client privacy')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Client privacy Private' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Client privacy Shared' })).toBeInTheDocument();
  });

  // One tap used to show every client to the others (Nate, 2026-12-26).
  it('asks before Shared, naming how many clients, and changes nothing until Share', async () => {
    const openConfirm = vi.fn();
    useUI.mockReturnValue({ openConfirm, showToast: vi.fn() });
    getSubscription.mockResolvedValue({ plan: 'PRO', clientCount: 6 });
    signedInAs('OWNER', { defaultUnit: 'lb', plan: 'PRO', membersSeeEveryone: false, vocab: PRO_VOCAB });
    const client = new QueryClient();
    renderTab('privacy', client);
    await waitFor(() => expect(client.getQueryData(queryKeys.subscription())).toBeTruthy());

    fireEvent.click(screen.getByRole('button', { name: 'Client privacy Shared' }));

    expect(setMemberVisibility).not.toHaveBeenCalled();
    const [message, share, options] = openConfirm.mock.calls[0];
    expect(options).toMatchObject({ title: 'Let all 6 clients see each other’s workouts?', confirmLabel: 'Share' });
    expect(message).toMatch(/yours included/);
    await act(() => share());
    expect(setMemberVisibility).toHaveBeenCalledWith(true);
  });

  it('leaves the number out when it does not know it', () => {
    const openConfirm = vi.fn();
    useUI.mockReturnValue({ openConfirm, showToast: vi.fn() });
    getSubscription.mockReturnValue(new Promise(() => {}));
    signedInAs('OWNER', { defaultUnit: 'lb', plan: 'PRO', membersSeeEveryone: false, vocab: PRO_VOCAB });
    renderTab('privacy');

    fireEvent.click(screen.getByRole('button', { name: 'Client privacy Shared' }));

    expect(openConfirm.mock.calls[0][2].title).toBe('Let clients see each other’s workouts?');
  });

  it('goes back to Private without asking', async () => {
    const openConfirm = vi.fn();
    useUI.mockReturnValue({ openConfirm, showToast: vi.fn() });
    signedInAs('OWNER', { defaultUnit: 'lb', plan: 'PRO', membersSeeEveryone: true, vocab: PRO_VOCAB });
    renderTab('privacy');

    fireEvent.click(screen.getByRole('button', { name: 'Client privacy Private' }));

    await waitFor(() => expect(setMemberVisibility).toHaveBeenCalledWith(false));
    expect(openConfirm).not.toHaveBeenCalled();
  });

  // Nate, 2027-01-01: it took a running program off the clients' screens without a word.
  it('says first who loses sight of a group program', () => {
    const openConfirm = vi.fn();
    useUI.mockReturnValue({ openConfirm, showToast: vi.fn() });
    signedInAs('OWNER', { defaultUnit: 'lb', plan: 'PRO', membersSeeEveryone: true, vocab: PRO_VOCAB });
    mockPrograms = [{ family: true, people: [7, 8] }, { family: false, people: [9] }];
    renderTab('privacy');
    fireEvent.click(screen.getByRole('button', { name: 'Client privacy Private' }));
    mockPrograms = [];
    expect(openConfirm).toHaveBeenCalledWith('2 people are doing a group program. It’s hidden while this is Private.', expect.any(Function), expect.objectContaining({ title: 'Change to Private?' }));
    expect(setMemberVisibility).not.toHaveBeenCalled();
  });

  // Clicking the state you are already in is a no-op rather than a redundant round trip -- the
  // same guard handleUnitSelect has.
  it('does not re-send the state the account is already in', () => {
    signedInAs('OWNER', { defaultUnit: 'lb', plan: 'PRO', membersSeeEveryone: false, vocab: PRO_VOCAB });
    renderTab('privacy');

    fireEvent.click(screen.getByRole('button', { name: 'Client privacy Private' }));

    expect(setMemberVisibility).not.toHaveBeenCalled();
  });

  // THE IMPORTANT ONE. A MANAGER sees and writes every client, so it is tempting to treat them as
  // an owner -- and `isOwner` was literally `!isMember` until the role existed. Whether the clients
  // can see each other is a promise the account made to the people in it, and it belongs to
  // whoever made it. The server agrees (MANAGE_HOUSEHOLD is owner-only), so offering this would be
  // a control that 403s.
  it('does not offer it to a manager', () => {
    signedInAs('MANAGER', { defaultUnit: 'lb', plan: 'PRO', membersSeeEveryone: false, vocab: PRO_VOCAB });
    renderTab('privacy');

    expect(screen.queryByText('Client privacy')).not.toBeInTheDocument();
  });

  it('does not offer it to a member', () => {
    signedInAs('MEMBER', { defaultUnit: 'lb', plan: 'PRO', membersSeeEveryone: false, vocab: PRO_VOCAB });
    renderTab('privacy');

    expect(screen.queryByText('Client privacy')).not.toBeInTheDocument();
  });

  // Asking for the FEATURE, not the tier. A family plan cannot make its members private at all --
  // that is a promise Free and Plus make, enforced server-side with a 409.
  it('does not offer it on a family tier, even to the owner', () => {
    signedInAs('OWNER', { defaultUnit: 'lb', plan: 'PLUS', membersSeeEveryone: true, vocab: null });
    renderTab('privacy');

    expect(screen.queryByText(/privacy$/)).not.toBeInTheDocument();
  });
});


describe('AppSettingsTab stepper increments', () => {
  let refreshPeople;

  beforeEach(() => {
    vi.clearAllMocks();
    listImports.mockResolvedValue([]);
    getHistory.mockResolvedValue([{ id: 1 }]);
    getHistoryWindow.mockResolvedValue({ hiddenSessions: 0 });
    onlineManager.setOnline(true);
    refreshPeople = vi.fn().mockResolvedValue();
    setStepperIncrements.mockResolvedValue({});
    useAuth.mockReturnValue({
      account: { defaultUnit: 'lb' },
      people: [
        { id: 7, name: 'Nate', weightIncrement: 2.5, durationIncrementSeconds: 5 },
        { id: 8, name: 'Sam', weightIncrement: 1, durationIncrementSeconds: 30 },
      ],
      refreshPeople,
    });
    useUI.mockReturnValue({ openConfirm: vi.fn(), showToast: vi.fn() });
    useTags.mockReturnValue({ tags: [], loading: false, refetch: vi.fn().mockResolvedValue() });
  });
  afterEach(() => onlineManager.setOnline(true));

  it('configures each person independently, and sends the untouched increment back unchanged', async () => {
    renderTab('steppers');

    expect(screen.getByRole('button', { name: 'Weight step 10 lb for Nate' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Time step 15s for Sam' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Weight step 5 lb for Nate' }));

    // Nate's current 5s duration rides along rather than being left out, so a partial payload can
    // never half-apply the pair.
    await waitFor(() => expect(setStepperIncrements).toHaveBeenCalledWith(7, 5, 5));
    expect(setStepperIncrements).not.toHaveBeenCalledWith(8, expect.anything(), expect.anything());
    expect(refreshPeople).toHaveBeenCalled();
  });

  it("changing the time keeps that person's own weight increment", async () => {
    renderTab('steppers');

    fireEvent.click(screen.getByRole('button', { name: 'Time step 10s for Sam' }));

    await waitFor(() => expect(setStepperIncrements).toHaveBeenCalledWith(8, 1, 10));
  });

  it('falls back to the defaults for a person row that predates the columns', async () => {
    useAuth.mockReturnValue({
      account: { defaultUnit: 'lb' },
      people: [{ id: 7, name: 'Nate' }],
      refreshPeople,
    });
    renderTab('steppers');

    fireEvent.click(screen.getByRole('button', { name: 'Time step 30s for Nate' }));

    await waitFor(() => expect(setStepperIncrements).toHaveBeenCalledWith(7, 2.5, 30));
  });

  it('is gated offline like every other Tier-3 setting', async () => {
    onlineManager.setOnline(false);
    renderTab('steppers');

    const pill = screen.getByRole('button', { name: 'Weight step 5 lb for Nate' });
    expect(pill).toBeDisabled();

    fireEvent.click(pill);
    expect(setStepperIncrements).not.toHaveBeenCalled();
  });
});

// Export shouldn't be offered as if there's something to download when there isn't -- it reads as
// unfinished rather than as "nothing here yet". This reuses the exact same signal HistoryTab's own
// Export data button already relies on (getHistory + the Free history window), fanned out across
// every person in the household.
describe('AppSettingsTab "Export all data" enablement', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    listImports.mockResolvedValue([]);
    onlineManager.setOnline(true);
    useUI.mockReturnValue({ openConfirm: vi.fn(), showToast: vi.fn() });
    useTags.mockReturnValue({ tags: [], loading: false, refetch: vi.fn() });
  });
  afterEach(() => onlineManager.setOnline(true));

  function withPeople(people) {
    useAuth.mockReturnValue({ account: { defaultUnit: 'lb' }, people, refreshPeople: vi.fn() });
  }

  it('disables it when nobody in the household has ever logged a workout', async () => {
    getHistory.mockResolvedValue([]);
    getHistoryWindow.mockResolvedValue({ hiddenSessions: 0 });
    withPeople([{ id: 7, name: 'Nate' }, { id: 8, name: 'Sam' }]);
    renderTab('data');

    await waitFor(() => expect(screen.getByRole('button', { name: 'Export all data' })).toBeDisabled());
  });

  it('enables it once anyone in the household has logged a workout', async () => {
    getHistory.mockImplementation((personId) => Promise.resolve(personId === 8 ? [{ id: 1 }] : []));
    getHistoryWindow.mockResolvedValue({ hiddenSessions: 0 });
    withPeople([{ id: 7, name: 'Nate' }, { id: 8, name: 'Sam' }]);
    renderTab('data');

    await waitFor(() => expect(screen.getByRole('button', { name: 'Export all data' })).not.toBeDisabled());
  });

  // A Free household's sessions before the window floor are simply absent from getHistory, but the
  // export itself is full-history and unclamped -- so there IS something to download even though
  // History's own list (and this same check on an empty getHistory alone) would say otherwise.
  it('enables it when a session exists only outside the Free history window', async () => {
    getHistory.mockResolvedValue([]);
    getHistoryWindow.mockResolvedValue({ hiddenSessions: 1 });
    withPeople([{ id: 7, name: 'Nate' }]);
    renderTab('data');

    await waitFor(() => expect(screen.getByRole('button', { name: 'Export all data' })).not.toBeDisabled());
  });
});

// The account-wide muscle highlighter switch: off by default, owner-only (MANAGE_HOUSEHOLD).
describe('AppSettingsTab muscle highlighter', () => {
  function signedInAs(accountRole, account) {
    const refreshPeople = vi.fn().mockResolvedValue();
    useAuth.mockReturnValue({
      account,
      membership: accountRole ? { accountRole } : null,
      people: [],
      refreshPeople,
    });
    return refreshPeople;
  }

  beforeEach(() => {
    vi.clearAllMocks();
    listImports.mockResolvedValue([]);
    getHistory.mockResolvedValue([{ id: 1 }]);
    getHistoryWindow.mockResolvedValue({ hiddenSessions: 0 });
    onlineManager.setOnline(true);
    useUI.mockReturnValue({ openConfirm: vi.fn(), showToast: vi.fn() });
    useTags.mockReturnValue({ tags: [], loading: false, refetch: vi.fn() });
    setMuscleMap.mockResolvedValue({});
  });
  afterEach(() => onlineManager.setOnline(true));

  // A snapshot from before the setting has no field at all: that is off, its default.
  it('reads as Off for an account that predates the setting, and says why it starts off', () => {
    signedInAs('OWNER', { defaultUnit: 'lb', plan: 'PLUS' });
    renderTab('muscles');

    expect(screen.getByRole('switch', { name: 'Muscle highlighter' })).not.toBeChecked();
    expect(screen.getByText(/off by default so each household can decide/)).toBeInTheDocument();
  });

  it('sends the new value when the owner turns it on, then refreshes the account', async () => {
    const refreshPeople = signedInAs('OWNER', { defaultUnit: 'lb', plan: 'PLUS', muscleMapEnabled: false });
    renderTab('muscles');

    fireEvent.click(screen.getByRole('switch', { name: 'Muscle highlighter' }));

    await waitFor(() => expect(setMuscleMap).toHaveBeenCalledWith(true));
    await waitFor(() => expect(refreshPeople).toHaveBeenCalled());
  });

  // A switch has no "tap the state it is already in", so the old same-value guard has nothing to
  // test; what stays true is that it reads the account's value.
  it('reads On for an account that has it on, and turning it off sends false', async () => {
    signedInAs('OWNER', { defaultUnit: 'lb', plan: 'PLUS', muscleMapEnabled: true });
    renderTab('muscles');

    expect(screen.getByRole('switch', { name: 'Muscle highlighter' })).toBeChecked();
    fireEvent.click(screen.getByRole('switch', { name: 'Muscle highlighter' }));
    await waitFor(() => expect(setMuscleMap).toHaveBeenCalledWith(false));
  });

  // The server refuses it (MANAGE_HOUSEHOLD is owner-only), so a manager gets the value instead.
  it('does not offer the switch to a manager', () => {
    signedInAs('MANAGER', { defaultUnit: 'lb', plan: 'PRO', muscleMapEnabled: true });
    renderTab('muscles');

    expect(screen.queryByRole('switch', { name: 'Muscle highlighter' })).not.toBeInTheDocument();
    expect(screen.getByText('Set by the household owner.')).toBeInTheDocument();
    // On the list, two rows: the muscle highlighter and the default unit (MANAGE_HOUSEHOLD, which a
    // manager -- a family's trusted member -- does not hold either, so it shows the value).
    cleanup();
    renderTab();
    expect(screen.getAllByText('Set by the household owner')).toHaveLength(3);
  });

  it('needs a connection to change', () => {
    onlineManager.setOnline(false);
    signedInAs('OWNER', { defaultUnit: 'lb', plan: 'PLUS', muscleMapEnabled: false });
    renderTab('muscles');

    expect(screen.getByRole('switch', { name: 'Muscle highlighter' })).toBeDisabled();
  });
});
