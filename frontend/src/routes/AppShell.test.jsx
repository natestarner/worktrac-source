import { useEffect } from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import AppShell from './AppShell';
import { pathOnSwitch } from '../components/timed/playRoutes';
import { useAuth } from '../context/AuthContext';
import { useAppState } from '../context/AppStateContext';
import { useUI } from '../context/UIContext';
import { migrateLegacyRestTimerPrefs } from '../lib/restTimerMigration';
import { tryForceUpdate } from '../lib/swUpdate';
import { isOnboardingPending, markOnboardingPending } from '../lib/onboardingPending';
import { REFRESH_INDICATOR_SLOT_ID } from '../components/shared/RefreshIndicator';

vi.mock('../context/AuthContext', () => ({ useAuth: vi.fn() }));
vi.mock('../context/AppStateContext', () => ({ useAppState: vi.fn() }));
vi.mock('../context/UIContext', () => ({ useUI: vi.fn() }));
vi.mock('../lib/restTimerMigration', () => ({ migrateLegacyRestTimerPrefs: vi.fn() }));
vi.mock('../lib/swUpdate', () => ({ tryForceUpdate: vi.fn() }));
// AppShell's own job here is the update-trigger wiring and the chrome composition -- its child
// components (already covered by their own tests) are stubbed out so a render doesn't need their
// full dependency graph. The three chrome bars carry a `data-chrome` marker rather than rendering
// null, because WHICH of them lands inside the sticky .app-chrome box is AppShell's decision and
// nothing else asserts it.
vi.mock('../components/layout/Header', () => ({ default: () => <div data-chrome="header" /> }));
vi.mock('../components/layout/PersonPillBar', () => ({ default: () => <div data-chrome="person" /> }));
vi.mock('../components/layout/TabsNav', () => ({ default: () => <div data-chrome="tabs" /> }));
vi.mock('../components/shared/Toast', () => ({ default: () => null }));
vi.mock('../components/shared/ConfirmDialog', () => ({ default: () => null }));
vi.mock('../components/shared/PRCelebration', () => ({ default: () => null }));
vi.mock('../components/layout/SessionBar', () => ({ default: () => null }));
vi.mock('../components/shared/OfflineBanner', () => ({ default: () => null }));
vi.mock('../components/shared/ConnectionTroubleBanner', () => ({ default: () => null }));
// ProductTour's own dependency graph (two catalog hooks, react-router's navigate, focus/scroll
// management) is covered by ProductTour.test.jsx -- here only WHEN it mounts matters, so it's
// stubbed to a marker like the chrome bars above.
vi.mock('../components/onboarding/ProductTour', () => ({ default: () => <div data-testid="product-tour" /> }));
vi.mock('../components/onboarding/WelcomeModal', () => ({
  default: ({ onAccept, onDismiss }) => (
    <div data-testid="welcome-modal">
      <button onClick={onAccept}>mock-accept</button>
      <button onClick={onDismiss}>mock-dismiss</button>
    </div>
  ),
}));

function baseAppState(overrides = {}) {
  return {
    activePersonId: 7,
    selectPerson: vi.fn(),
    lastTab: '/app/log',
    lastLogPath: '/app/log',
    setLastTab: vi.fn(),
    restTimersByPerson: {},
    routinePlacesByPerson: {},
    setRestTimer: vi.fn(),
    ...overrides,
  };
}

function baseUI(overrides = {}) {
  return { restTimers: {}, startRestTimer: vi.fn(), releaseOnboarding: vi.fn(), ...overrides };
}

// Exposes react-router's navigate() to the test so a "section switch" can be driven the same way
// a real NavLink click would -- MemoryRouter's initialEntries only applies on first mount, so
// changing route mid-test needs an actual navigate() call, not a rerender with different props.
function NavCapture({ onReady, where }) {
  const navigate = useNavigate();
  where.pathname = useLocation().pathname;
  useEffect(() => onReady(navigate), [navigate, onReady]);
  return null;
}

function renderShell({ initialPath = '/app/log' } = {}) {
  const queryClient = new QueryClient();
  let navigateFn;
  const where = { pathname: null };
  // A FRESH tree must be built for every render call (initial AND rerender) -- two requirements
  // that fight each other if you get either wrong:
  //  - Same SHAPE every time (same component types at each position). A differently-shaped tree
  //    (e.g. dropping the NavCapture sibling) shifts everything after it to a new child index;
  //    React reconciles that as a type mismatch and REMOUNTS the whole subtree from scratch (fresh
  //    AppShell instance, refs reset to the new render's values -- silently hiding the exact
  //    "did this value change" transition these tests exist to catch).
  //  - Freshly-created element objects, not the literal same ones reused by reference. React's
  //    fiber reconciler bails out of re-rendering a function component (AppShell never re-runs at
  //    all) when an element's props are REFERENTIALLY IDENTICAL to last time and nothing internal
  //    to it changed -- exactly what happens if you pass the exact same pre-built JSX tree object
  //    to `rerender()` twice, since AppShell takes no props and its behavior here depends only on
  //    the (externally mocked) useAppState() return value, which React has no visibility into.
  function buildTree() {
    return (
      <QueryClientProvider client={queryClient}>
        <MemoryRouter initialEntries={[initialPath]}>
          <NavCapture onReady={(nav) => { navigateFn = nav; }} where={where} />
          <Routes>
            <Route path="/app/log" element={<AppShell />} />
            <Route path="/app/log/exercise/:exerciseId" element={<AppShell />} />
            <Route path="/app/history" element={<AppShell />} />
            <Route path="/app/trends/exercise/:exerciseId" element={<AppShell />} />
            <Route path="/app/shared/*" element={<AppShell />} />
            {/* The billing route matters here: the onboarding deferral is keyed on being ON it. */}
            <Route path="/app/billing" element={<AppShell />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>
    );
  }
  const utils = render(buildTree());
  return {
    ...utils,
    queryClient,
    where,
    navigate: (path, options) => act(() => navigateFn(path, options)),
    rerenderApp: () => act(() => utils.rerender(buildTree())),
  };
}

// Left open, Log came back to the old day and the next set went into it (Duet, 2026-12-25).
describe('AppShell and a past workout being edited', () => {
  const editing = { editingSession: { id: 5, startedAt: '2026-12-22T18:00:00Z' } };
  const doneEditingSession = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
    useAuth.mockReturnValue({ people: [{ id: 7, name: 'Nate', isPrimary: true }], refreshPeople: vi.fn() });
    useUI.mockReturnValue(baseUI());
    migrateLegacyRestTimerPrefs.mockResolvedValue(false);
  });

  function openEditor() {
    useAppState.mockReturnValue(baseAppState());
    const shell = renderShell();
    useAppState.mockReturnValue(baseAppState({ ...editing, doneEditingSession }));
    shell.rerenderApp();
    return shell;
  }

  it('stays open on the Log screens and on the way through an exercise’s own page and its workouts', () => {
    const { navigate } = openEditor();
    navigate('/app/log/exercise/42');
    navigate('/app/trends/exercise/42', { state: { from: 'log' } });
    navigate('/app/history', { state: { historyExerciseFilter: { exerciseId: 42, fromTrends: true }, from: 'log' } });
    // As History leaves its own entry once it has read it.
    navigate('/app/history', { replace: true, state: { from: 'log' } });
    navigate('/app/trends/exercise/42', { state: { from: 'log' } });
    navigate('/app/log/exercise/42');
    expect(doneEditingSession).not.toHaveBeenCalled();
  });

  // With them up it looked like logging a new workout, and a tap on either closed it (Nate, 2026-12-30).
  it('hides the names and the tabs on the Log screens, and only there', () => {
    const { container, navigate } = openEditor();
    const shell = container.querySelector('.app-shell');
    expect(shell).toHaveClass('app-shell--searching');
    navigate('/app/log/exercise/42');
    expect(shell).toHaveClass('app-shell--searching');
    navigate('/app/trends/exercise/42', { state: { from: 'log' } });
    expect(shell).not.toHaveClass('app-shell--searching');
  });

  it('closes on any other screen', () => {
    openEditor().navigate('/app/billing');
    expect(doneEditingSession).toHaveBeenCalledTimes(1);
  });

  it('closes on a reload, and an exercise that belonged to it goes to the Log page', () => {
    useAppState.mockReturnValue(baseAppState({ ...editing, doneEditingSession, lastLogPath: '/app/log/exercise/42' }));
    const { where } = renderShell({ initialPath: '/app/log/exercise/42' });
    expect(doneEditingSession).toHaveBeenCalledTimes(1);
    expect(where.pathname).toBe('/app/log');
  });

  it('is never closed by an update reloading the page', () => {
    openEditor().navigate('/app/log/exercise/42');
    expect(tryForceUpdate).not.toHaveBeenCalled();
  });
});

describe('AppShell forced-reload triggers', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useAuth.mockReturnValue({ people: [{ id: 7, name: 'Nate', isPrimary: true }, { id: 8, name: 'Sam' }], refreshPeople: vi.fn() });
    useUI.mockReturnValue(baseUI());
    migrateLegacyRestTimerPrefs.mockResolvedValue(false);
  });

  afterEach(() => vi.restoreAllMocks());

  it('does not call tryForceUpdate on initial mount', () => {
    useAppState.mockReturnValue(baseAppState());
    renderShell();

    expect(tryForceUpdate).not.toHaveBeenCalled();
  });

  // A switch re-runs the lastTab effect with the PREVIOUS person's path still in the URL. Filed under
  // the new person, it set their lastLogPath to the other person's exercise whenever their own last
  // tab was not a Log screen, so their Log tab opened it.
  it("switching person never records the previous person's screen as the new person's", () => {
    useAppState.mockReturnValue(baseAppState({ activePersonId: 7, lastTab: '/app/log/exercise/42' }));
    const { rerenderApp, where } = renderShell({ initialPath: '/app/log/exercise/42' });
    const setLastTab = vi.mocked(useAppState)().setLastTab;
    setLastTab.mockClear();

    useAppState.mockReturnValue({ ...vi.mocked(useAppState)(), activePersonId: 8, lastTab: '/app/history' });
    rerenderApp();

    expect(where.pathname).toBe('/app/history');
    expect(setLastTab).not.toHaveBeenCalledWith('/app/log/exercise/42');
    expect(setLastTab).toHaveBeenCalledWith('/app/history');
  });

  // Whoever is picked at the top is who a shared routine is added for (Nate, 2026-12-29), so picking them stays on it.
  it.each(['/app/shared/AbCdE12345', '/app/shared/program/AbCdE12345'])('switching person stays on %s', (path) => {
    useAppState.mockReturnValue(baseAppState({ activePersonId: 7 }));
    const { rerenderApp, where } = renderShell({ initialPath: path });
    useAppState.mockReturnValue(baseAppState({ activePersonId: 8, lastTab: '/app/history' }));
    rerenderApp();
    expect(where.pathname).toBe(path);
  });

  // On a small phone "Working out now" was above the screen: the Log page kept the last person's scroll.
  it.each([
    ['starts at the top of their Log page', '/app/log', true],
    ['leaves the scroll alone on their open exercise', '/app/log/exercise/42', false],
  ])('switching to somebody %s', (_, theirs, toTop) => {
    useAppState.mockReturnValue(baseAppState({ activePersonId: 7 }));
    const { rerenderApp, where } = renderShell({ initialPath: '/app/log/exercise/42' });
    const scrollTo = vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
    useAppState.mockReturnValue(baseAppState({ activePersonId: 8, lastTab: theirs }));
    rerenderApp();
    expect(where.pathname).toBe(theirs);
    expect(scrollTo.mock.calls).toEqual(toTop ? [[0, 0]] : []);
    scrollTo.mockRestore();
  });

  it('switching person calls tryForceUpdate with the OUTGOING person, before navigating', () => {
    useAppState.mockReturnValue(baseAppState({ activePersonId: 7 }));
    const { rerenderApp, queryClient } = renderShell();

    useAppState.mockReturnValue(baseAppState({ activePersonId: 8 }));
    rerenderApp();

    expect(tryForceUpdate).toHaveBeenCalledWith(queryClient, 7);
  });

  it('switching section calls tryForceUpdate for the current person', () => {
    useAppState.mockReturnValue(baseAppState({ activePersonId: 7 }));
    const { navigate, queryClient } = renderShell({ initialPath: '/app/log' });

    navigate('/app/history');

    expect(tryForceUpdate).toHaveBeenCalledWith(queryClient, 7);
  });

  it('does not call tryForceUpdate again for a route change to the SAME path', () => {
    useAppState.mockReturnValue(baseAppState({ activePersonId: 7 }));
    const { navigate } = renderShell({ initialPath: '/app/log' });

    navigate('/app/log');

    expect(tryForceUpdate).not.toHaveBeenCalled();
  });

  // An open exercise is a route (/app/log/exercise/<id>), so opening or switching one is a path
  // change like a section switch.
  it('switching exercise calls tryForceUpdate for the current person', () => {
    useAppState.mockReturnValue(baseAppState({ activePersonId: 7 }));
    const { navigate, queryClient } = renderShell({ initialPath: '/app/log/exercise/41' });

    navigate('/app/log/exercise/42');

    expect(tryForceUpdate).toHaveBeenCalledWith(queryClient, 7);
  });

  it('regaining tab visibility calls tryForceUpdate for the current person', () => {
    useAppState.mockReturnValue(baseAppState({ activePersonId: 7 }));
    const { queryClient } = renderShell();

    Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true });
    act(() => document.dispatchEvent(new Event('visibilitychange')));

    expect(tryForceUpdate).toHaveBeenCalledWith(queryClient, 7);
  });

  it('does not call tryForceUpdate when the tab becomes hidden', () => {
    useAppState.mockReturnValue(baseAppState({ activePersonId: 7 }));
    renderShell();

    Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true });
    act(() => document.dispatchEvent(new Event('visibilitychange')));

    expect(tryForceUpdate).not.toHaveBeenCalled();
  });
});

// jsdom computes no layout, so these assert the STRUCTURE that produces the sticky behaviour --
// which bar sits inside the single `position: sticky` box -- and leave the pixels to
// e2e/tests/sticky-chrome.spec.ts, which scrolls a real browser.
describe('AppShell sticky chrome', () => {
  const solo = [{ id: 7, name: 'Nate', isPrimary: true }];
  const household = [{ id: 7, name: 'Nate', isPrimary: true }, { id: 8, name: 'Sam' }];

  function mountWith(people) {
    useAuth.mockReturnValue({ people, refreshPeople: vi.fn() });
    useAppState.mockReturnValue(baseAppState());
    return renderShell();
  }

  const inChrome = (container) =>
    [...container.querySelectorAll('.app-chrome [data-chrome]')].map((el) => el.dataset.chrome);
  const allBars = (container) => [...container.querySelectorAll('[data-chrome]')].map((el) => el.dataset.chrome);

  beforeEach(() => {
    vi.clearAllMocks();
    useUI.mockReturnValue(baseUI());
    migrateLegacyRestTimerPrefs.mockResolvedValue(false);
  });

  afterEach(() => vi.restoreAllMocks());

  it('sticks only the tab bar for a one-person household', () => {
    const { container } = mountWith(solo);

    expect(inChrome(container)).toEqual(['tabs']);
  });

  it('sticks the person bar too once a second person exists', () => {
    const { container } = mountWith(household);

    expect(inChrome(container)).toEqual(['person', 'tabs']);
  });

  it('never sticks the Huddle lockup, whatever the household size', () => {
    expect(inChrome(mountWith(solo).container)).not.toContain('header');
    expect(inChrome(mountWith(household).container)).not.toContain('header');
  });

  // The bars only change which box they live in -- what someone SEES at the top of an unscrolled
  // page must be identical either way. Moving the person bar out of the chrome by rendering it
  // somewhere else in the flow would satisfy the assertions above and break this one.
  it('renders the same visual order in both cases', () => {
    expect(allBars(mountWith(solo).container)).toEqual(['header', 'person', 'tabs']);
    expect(allBars(mountWith(household).container)).toEqual(['header', 'person', 'tabs']);
  });

  // The load-bearing half of keeping the sticky region a contiguous suffix: the refresh
  // indicator's slot is absolutely positioned on the chrome's bottom edge, so if it ever fell
  // outside the sticky box it would scroll away with the page (see RefreshIndicator.jsx).
  it('keeps the refresh-indicator slot inside the sticky box in both cases', () => {
    for (const people of [solo, household]) {
      const { container } = mountWith(people);
      expect(container.querySelector(`.app-chrome #${REFRESH_INDICATOR_SLOT_ID}`)).not.toBeNull();
    }
  });

  it('moves the person bar into the chrome when a household grows from one to two', () => {
    useAppState.mockReturnValue(baseAppState());
    useAuth.mockReturnValue({ people: solo, refreshPeople: vi.fn() });
    const { container, rerenderApp } = renderShell();
    expect(inChrome(container)).toEqual(['tabs']);

    useAuth.mockReturnValue({ people: household, refreshPeople: vi.fn() });
    rerenderApp();

    expect(inChrome(container)).toEqual(['person', 'tabs']);
    expect(allBars(container)).toEqual(['header', 'person', 'tabs']);
  });
});

// Resuming a rest timer that was running when the document died. UIContext is in-memory, so the
// persisted start in AppStateContext is the only record it survives on.
//
// ⚠️ This ran for the ACTIVE person only, and that shipped a bug: with two people in the household,
// reloading while person A was selected blanked person B's ring entirely -- and it came back only
// if you switched to B, which restored their timer as a side effect of them becoming active. The
// ring exists precisely to answer "is anyone ELSE ready to go", so the one person it was guaranteed
// to fail for was the one it was built for. A single-person household could never reproduce it.
describe('AppShell rest timer resume', () => {
  const NOW = 1700000000000;

  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    useAuth.mockReturnValue({ people: [{ id: 7, name: 'Nate', isPrimary: true }, { id: 8, name: 'Sam' }], refreshPeople: vi.fn() });
    useUI.mockReturnValue(baseUI());
    migrateLegacyRestTimerPrefs.mockResolvedValue(false);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("resumes EVERY person's timer, not just the active one's", () => {
    const startRestTimer = vi.fn();
    useUI.mockReturnValue(baseUI({ startRestTimer }));
    useAppState.mockReturnValue(
      baseAppState({
        activePersonId: 7,
        restTimersByPerson: {
          7: { startedAt: NOW - 30000, targetSeconds: 90 },
          8: { startedAt: NOW - 45000, targetSeconds: 120 },
        },
      }),
    );

    renderShell();

    expect(startRestTimer).toHaveBeenCalledWith(7, 90, NOW - 30000);
    // The one that used to be dropped on the floor.
    expect(startRestTimer).toHaveBeenCalledWith(8, 120, NOW - 45000);
  });

  it('resumes a non-active person even when the active person has no timer at all', () => {
    const startRestTimer = vi.fn();
    useUI.mockReturnValue(baseUI({ startRestTimer }));
    useAppState.mockReturnValue(
      baseAppState({ activePersonId: 7, restTimersByPerson: { 8: { startedAt: NOW - 10000, targetSeconds: 90 } } }),
    );

    renderShell();

    expect(startRestTimer).toHaveBeenCalledWith(8, 90, NOW - 10000);
  });

  it('falls back to the default target for a slice persisted before targets existed', () => {
    const startRestTimer = vi.fn();
    useUI.mockReturnValue(baseUI({ startRestTimer }));
    useAppState.mockReturnValue(
      baseAppState({ restTimersByPerson: { 7: { startedAt: NOW - 5000, targetSeconds: null } } }),
    );

    renderShell();

    expect(startRestTimer).toHaveBeenCalledWith(7, 90, NOW - 5000);
  });

  // Close the app on Friday, reopen on Monday: a naive resume computes three days of elapsed and
  // lights the ring for a workout that ended before the weekend.
  it('discards a start already past the ceiling instead of resuming it', () => {
    const startRestTimer = vi.fn();
    const setRestTimer = vi.fn();
    useUI.mockReturnValue(baseUI({ startRestTimer }));
    useAppState.mockReturnValue(
      baseAppState({ setRestTimer, restTimersByPerson: { 8: { startedAt: NOW - 3 * 24 * 60 * 60 * 1000, targetSeconds: 90 } } }),
    );

    renderShell();

    expect(startRestTimer).not.toHaveBeenCalled();
    // Cleared against THAT person, not whoever happens to be active -- the whole reason the action
    // takes a personId.
    expect(setRestTimer).toHaveBeenCalledWith({ personId: 8 });
  });

  it('does not re-adopt a timer that is already running in memory', () => {
    const startRestTimer = vi.fn();
    useUI.mockReturnValue(
      baseUI({ startRestTimer, restTimers: { 7: { startedAt: NOW - 30000, targetSeconds: 90, elapsed: 30 } } }),
    );
    useAppState.mockReturnValue(
      baseAppState({ restTimersByPerson: { 7: { startedAt: NOW - 30000, targetSeconds: 90 } } }),
    );

    renderShell();

    expect(startRestTimer).not.toHaveBeenCalled();
  });

  it('does nothing when nobody in the household is resting', () => {
    const startRestTimer = vi.fn();
    const setRestTimer = vi.fn();
    useUI.mockReturnValue(baseUI({ startRestTimer }));
    useAppState.mockReturnValue(baseAppState({ setRestTimer, restTimersByPerson: {} }));

    renderShell();

    expect(startRestTimer).not.toHaveBeenCalled();
    expect(setRestTimer).not.toHaveBeenCalled();
  });
});

// The first-run welcome modal. New registrations only -- the flag is armed by
// AuthContext.confirmEmail, never by an ordinary login, and it's account-scoped so a shared
// device with more than one household never shows the wrong one's welcome modal.
describe('AppShell welcome modal', () => {
  const solo = [{ id: 7, name: 'Nate', isPrimary: true }];

  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    useAppState.mockReturnValue(baseAppState());
    useUI.mockReturnValue(baseUI());
    migrateLegacyRestTimerPrefs.mockResolvedValue(false);
  });

  afterEach(() => {
    localStorage.clear();
    vi.restoreAllMocks();
  });

  it('renders when the flag is set for the current account', () => {
    useAuth.mockReturnValue({ people: solo, refreshPeople: vi.fn(), account: { id: 1 } });
    markOnboardingPending(1);

    renderShell();

    expect(screen.getByTestId('welcome-modal')).toBeInTheDocument();
  });

  it('does not render when nothing is pending for this account', () => {
    useAuth.mockReturnValue({ people: solo, refreshPeople: vi.fn(), account: { id: 1 } });

    renderShell();

    expect(screen.queryByTestId('welcome-modal')).not.toBeInTheDocument();
  });

  // The billing deferral. A household that registered via marketing's "Go Plus" is routed straight
  // to /app/billing, and the welcome modal must not interrupt them mid-purchase -- the tour comes
  // AFTER the money decision. The durable flag (lib/onboardingPending.js) is deliberately NOT
  // touched by any of this: it still says "this account has never been onboarded", which stays
  // true the whole time.
  it('does not render while deferred and still on the billing screen', () => {
    const releaseOnboarding = vi.fn();
    useAuth.mockReturnValue({ people: solo, refreshPeople: vi.fn(), account: { id: 1 } });
    useUI.mockReturnValue(baseUI({ onboardingDeferred: true, releaseOnboarding }));
    markOnboardingPending(1);

    renderShell({ initialPath: '/app/billing' });

    expect(screen.queryByTestId('welcome-modal')).not.toBeInTheDocument();
    // Still ON the decision, so the gate must stay closed.
    expect(releaseOnboarding).not.toHaveBeenCalled();
    // Deferred, not consumed: the flag has to survive so the modal can still appear once the
    // billing decision resolves. Clearing it here would cost that household the tour entirely.
    expect(isOnboardingPending(1)).toBe(true);
  });

  // The release is keyed on the ROUTE, not on BillingTab unmounting. StrictMode double-invokes
  // effects (mount -> cleanup -> mount), so an unmount cleanup fired while the billing screen was
  // still up and let the modal appear over the very decision it exists to protect. RTL does not
  // wrap in StrictMode, so only the e2e caught that -- as an "intercepts pointer events" failure.
  it('releases the deferral once the household is no longer on billing', () => {
    const releaseOnboarding = vi.fn();
    useAuth.mockReturnValue({ people: solo, refreshPeople: vi.fn(), account: { id: 1 } });
    useUI.mockReturnValue(baseUI({ onboardingDeferred: true, releaseOnboarding }));
    markOnboardingPending(1);

    renderShell({ initialPath: '/app/log' });

    expect(releaseOnboarding).toHaveBeenCalled();
  });

  it('renders as soon as the deferral is released', () => {
    useAuth.mockReturnValue({ people: solo, refreshPeople: vi.fn(), account: { id: 1 } });
    useUI.mockReturnValue(baseUI({ onboardingDeferred: true }));
    markOnboardingPending(1);

    const { rerenderApp } = renderShell({ initialPath: '/app/billing' });
    expect(screen.queryByTestId('welcome-modal')).not.toBeInTheDocument();

    // The gate is in AppShell's effect dependencies, so the modal appears on that flip with no
    // further plumbing -- this asserts that wiring, not just the suppressed state.
    useUI.mockReturnValue(baseUI({ onboardingDeferred: false }));
    rerenderApp();

    expect(screen.getByTestId('welcome-modal')).toBeInTheDocument();
  });

  it("does not render a DIFFERENT account's pending flag onto the active account", () => {
    useAuth.mockReturnValue({ people: solo, refreshPeople: vi.fn(), account: { id: 2 } });
    markOnboardingPending(1); // a different account entirely, e.g. a shared device

    renderShell();

    expect(screen.queryByTestId('welcome-modal')).not.toBeInTheDocument();
  });

  it('"Show me around" clears the flag and starts the tour', () => {
    const startTour = vi.fn();
    useAuth.mockReturnValue({ people: solo, refreshPeople: vi.fn(), account: { id: 1 } });
    useUI.mockReturnValue(baseUI({ startTour }));
    markOnboardingPending(1);

    renderShell();
    fireEvent.click(screen.getByText('mock-accept'));

    expect(screen.queryByTestId('welcome-modal')).not.toBeInTheDocument();
    expect(startTour).toHaveBeenCalledTimes(1);
    expect(isOnboardingPending(1)).toBe(false);
  });

  it('"Not now" clears the flag WITHOUT starting the tour', () => {
    const startTour = vi.fn();
    useAuth.mockReturnValue({ people: solo, refreshPeople: vi.fn(), account: { id: 1 } });
    useUI.mockReturnValue(baseUI({ startTour }));
    markOnboardingPending(1);

    renderShell();
    fireEvent.click(screen.getByText('mock-dismiss'));

    expect(screen.queryByTestId('welcome-modal')).not.toBeInTheDocument();
    expect(startTour).not.toHaveBeenCalled();
    expect(isOnboardingPending(1)).toBe(false);
  });
});

describe('AppShell product tour mounting', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useAuth.mockReturnValue({ people: [{ id: 7, name: 'Nate', isPrimary: true }], refreshPeople: vi.fn() });
    useAppState.mockReturnValue(baseAppState());
    migrateLegacyRestTimerPrefs.mockResolvedValue(false);
  });

  it('does not mount ProductTour while no tour is running', () => {
    useUI.mockReturnValue(baseUI());
    renderShell();

    expect(screen.queryByTestId('product-tour')).not.toBeInTheDocument();
  });

  it('mounts ProductTour once a tour starts', () => {
    useUI.mockReturnValue(baseUI());
    const { rerenderApp } = renderShell();
    expect(screen.queryByTestId('product-tour')).not.toBeInTheDocument();

    useUI.mockReturnValue(baseUI({ tour: { stepIndex: 0 } }));
    rerenderApp();

    expect(screen.getByTestId('product-tour')).toBeInTheDocument();
  });
});

// The white screen this app has now been reported with three times (2026-08-25, 2026-08-31,
// 2026-09-02). `if (!activePersonId) return null` is a literally empty #root, which
// boot-watchdog.js reports as "Huddle couldn't load" after seven seconds -- reproduced end to end
// in a real browser on 2026-09-02: #root emptied at 0.15s and the watchdog fired on schedule, with
// nothing actually broken except that no person was selected.
//
// The empty-people case is the one that latches. Nothing will ever select a person, and
// RECONCILE_PEOPLE's result is written to localStorage synchronously, so every later boot starts
// here too -- which is why "clearing site data" was the only reported cure.
describe('AppShell never renders an empty #root', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useUI.mockReturnValue(baseUI());
    migrateLegacyRestTimerPrefs.mockResolvedValue(false);
  });

  it('renders boot chrome, not nothing, during the transient no-person-selected-yet frame', () => {
    useAuth.mockReturnValue({ people: [{ id: 7, name: 'Nate', isPrimary: true }], refreshPeople: vi.fn() });
    useAppState.mockReturnValue(baseAppState({ activePersonId: null }));

    const { container } = renderShell();

    expect(container).not.toBeEmptyDOMElement();
  });

  it('offers a way forward, not a blank screen, when the household has no people at all', () => {
    useAuth.mockReturnValue({ people: [], refreshPeople: vi.fn() });
    useAppState.mockReturnValue(baseAppState({ activePersonId: null }));

    const { container } = renderShell();

    expect(container).not.toBeEmptyDOMElement();
    expect(screen.getByText('No one to log for yet')).toBeInTheDocument();
    // A real navigation, like CriticalErrorFallback's -- signing back in re-reads the people list.
    expect(screen.getByRole('link', { name: 'Go to sign in' })).toHaveAttribute('href', '/login');
    expect(screen.getByRole('button', { name: 'Add a person' })).toBeInTheDocument();
  });
});

// Which person the app opens on with nothing persisted for this login yet -- the state EVERY
// member's first sign-in is in, and the state the per-login app-state re-key puts them in on a
// device a sibling has already used.
describe('AppShell paused member login', () => {
  const household = [
    { id: 7, name: 'Nate', isPrimary: true },
    { id: 8, name: 'Sam' },
  ];

  beforeEach(() => {
    vi.clearAllMocks();
    useUI.mockReturnValue(baseUI());
    migrateLegacyRestTimerPrefs.mockResolvedValue(false);
  });

  afterEach(() => vi.restoreAllMocks());

  /**
   * ⚠️ It replaces the app rather than disabling parts of it. A paused login is refused on EVERY
   * route, so leaving the normal screens up renders an app whose every control fails -- and fires
   * requests the server has already decided to refuse.
   */
  it('replaces the whole app with the paused screen, chrome included', () => {
    useAuth.mockReturnValue({
      people: household,
      refreshPeople: vi.fn(),
      user: { email: 'sam@example.com' },
      membership: { accountRole: 'MEMBER', personId: 8, status: 'PAUSED_PLAN' },
    });
    useAppState.mockReturnValue(baseAppState({ activePersonId: 8 }));

    const { container } = renderShell();

    expect(screen.getByText(/Your login is paused/i)).toBeInTheDocument();
    // No tabs, no person bar, no header -- there is nothing here they could use.
    expect(container.querySelector('[data-chrome="tabs"]')).toBeNull();
    expect(container.querySelector('[data-chrome="person"]')).toBeNull();
  });

  // The owner is never paused: they are the only one who can get the household back to Plus, and
  // the server never sends PAUSED_PLAN for them anyway.
  it('does not paint it for an owner', () => {
    useAuth.mockReturnValue({
      people: household,
      refreshPeople: vi.fn(),
      user: { email: 'nate@example.com' },
      membership: { accountRole: 'OWNER', personId: 7, status: 'ACTIVE' },
    });
    useAppState.mockReturnValue(baseAppState({ activePersonId: 7 }));

    const { container } = renderShell();

    expect(screen.queryByText(/Your login is paused/i)).not.toBeInTheDocument();
    expect(container.querySelector('[data-chrome="tabs"]')).not.toBeNull();
  });

  /**
   * ⚠️ Fails OPEN, like every other read in useAccountAccess. A v1 auth snapshot carries no
   * membership at all, and an absent status must mean NOT paused -- the alternative locks somebody
   * out of the entire app over a field they cannot do anything about. The server refuses every
   * request regardless, so being wrong here costs one 403 rather than a wrongly-bricked app.
   */
  it('does not paint it when the status is simply unknown', () => {
    useAuth.mockReturnValue({
      people: household,
      refreshPeople: vi.fn(),
      user: { email: 'nate@example.com' },
      membership: null,
    });
    useAppState.mockReturnValue(baseAppState({ activePersonId: 7 }));

    const { container } = renderShell();

    expect(screen.queryByText(/Your login is paused/i)).not.toBeInTheDocument();
    expect(container.querySelector('[data-chrome="tabs"]')).not.toBeNull();
  });
});

describe('AppShell default active person', () => {
  const household = [
    { id: 7, name: 'Nate', isPrimary: true },
    { id: 8, name: 'Sam' },
  ];

  beforeEach(() => {
    vi.clearAllMocks();
    useUI.mockReturnValue(baseUI());
    migrateLegacyRestTimerPrefs.mockResolvedValue(false);
  });

  afterEach(() => vi.restoreAllMocks());

  it("opens a member on their OWN person, not the household's primary", () => {
    useAuth.mockReturnValue({
      people: household,
      refreshPeople: vi.fn(),
      membership: { accountRole: "MEMBER", personId: 8 },
    });
    const appState = baseAppState({ activePersonId: null });
    useAppState.mockReturnValue(appState);

    renderShell();

    // Sam, not Nate. Picking the primary here greys out every write control on arrival, so the
    // app reads as broken before it reads as read-only.
    expect(appState.selectPerson).toHaveBeenCalledWith(8);
  });

  it("opens an owner on the household's primary, exactly as before", () => {
    useAuth.mockReturnValue({
      people: household,
      refreshPeople: vi.fn(),
      membership: { accountRole: "OWNER", personId: 7 },
    });
    const appState = baseAppState({ activePersonId: null });
    useAppState.mockReturnValue(appState);

    renderShell();

    expect(appState.selectPerson).toHaveBeenCalledWith(7);
  });

  // A v1 auth snapshot carries no membership at all (useAccountAccess reports null and fails
  // open), and so does a membership never pointed at a person. Both must land on the old
  // expression rather than on nobody.
  it('falls back to the primary when the login is not tied to a person', () => {
    useAuth.mockReturnValue({ people: household, refreshPeople: vi.fn(), membership: null });
    const appState = baseAppState({ activePersonId: null });
    useAppState.mockReturnValue(appState);

    renderShell();

    expect(appState.selectPerson).toHaveBeenCalledWith(7);
  });

  // A member whose own person is somehow not in the visible list (mid-refresh, or removed while
  // they were offline) must still get a screen -- the blank-frame failure this whole gate exists
  // to prevent.
  it("falls back when the member's own person is not in the visible list", () => {
    useAuth.mockReturnValue({
      people: household,
      refreshPeople: vi.fn(),
      membership: { accountRole: "MEMBER", personId: 999 },
    });
    const appState = baseAppState({ activePersonId: null });
    useAppState.mockReturnValue(appState);

    renderShell();

    expect(appState.selectPerson).toHaveBeenCalledWith(7);
  });
});

// The App Store app always starts on /app/log, and a Home Screen web app on its start URL. The open
// exercise used to come back with the persisted selection; now it is a route, so a cold start on
// the Log page goes on to the person's last Log screen.
describe('AppShell relaunch onto the last Log screen', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useAuth.mockReturnValue({ people: [{ id: 7, name: 'Nate', isPrimary: true }], refreshPeople: vi.fn() });
    useUI.mockReturnValue(baseUI());
    migrateLegacyRestTimerPrefs.mockResolvedValue(false);
  });

  it('reopens the exercise that was open', async () => {
    useAppState.mockReturnValue(baseAppState({ lastLogPath: '/app/log/exercise/42' }));
    const { where } = renderShell({ initialPath: '/app/log' });
    await waitFor(() => expect(where.pathname).toBe('/app/log/exercise/42'));
  });

  it('never steals any other URL it was opened on', async () => {
    useAppState.mockReturnValue(baseAppState({ lastLogPath: '/app/log/exercise/42' }));
    const { where } = renderShell({ initialPath: '/app/history' });
    await new Promise((r) => setTimeout(r, 0));
    expect(where.pathname).toBe('/app/history');
  });

  it('only at the start: arriving on the Log page later is a choice', async () => {
    useAppState.mockReturnValue(baseAppState({ lastLogPath: '/app/log' }));
    const { where, navigate } = renderShell({ initialPath: '/app/log' });
    useAppState.mockReturnValue(baseAppState({ lastLogPath: '/app/log/exercise/42' }));
    navigate('/app/history');
    navigate('/app/log');
    await new Promise((r) => setTimeout(r, 0));
    expect(where.pathname).toBe('/app/log');
  });
});

// The timed player's open/minimized state is the device's (Nate, Dec 7): a person switch follows it
// rather than the new person's last tab.
describe('pathOnSwitch', () => {
  const playFor = ({ inRun = [], minimized = false }) => ({
    includes: (id) => inRun.includes(id),
    minimized,
  });

  it('opens the player for someone in the run while it is open, whatever tab they last left', () => {
    expect(pathOnSwitch(playFor({ inRun: [8] }), 8, '/app/history', '/app/log')).toBe('/app/play');
  });

  it('keeps the player minimized for someone in the run: their last Log screen, not the player', () => {
    const play = playFor({ inRun: [8], minimized: true });
    expect(pathOnSwitch(play, 8, '/app/play', '/app/log/exercise/5')).toBe('/app/log/exercise/5');
    expect(pathOnSwitch(play, 8, '/app/history', '/app/log')).toBe('/app/history');
  });

  it('never lands someone outside the run on the player', () => {
    expect(pathOnSwitch(playFor({ inRun: [7] }), 8, '/app/play', null)).toBe('/app/log');
    expect(pathOnSwitch(playFor({ inRun: [7] }), 8, '/app/trends', '/app/log')).toBe('/app/trends');
  });

  // Kept as a last tab before those pages lost their names: a tap on a name would open App settings.
  it('never lands anyone on an account page', () => {
    expect(pathOnSwitch(playFor({}), 8, '/app/settings/units', '/app/log/exercise/5')).toBe('/app/log/exercise/5');
    expect(pathOnSwitch(playFor({}), 8, '/app/profile', null)).toBe('/app/log');
  });
});
