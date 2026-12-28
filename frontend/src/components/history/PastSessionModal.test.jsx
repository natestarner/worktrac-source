import { fireEvent, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderWithQuery } from '../../test/queryWrapper';
import PastSessionModal from './PastSessionModal';
import { useAppState } from '../../context/AppStateContext';
import { useAuth } from '../../context/AuthContext';
import { useHistoryWindow } from '../../hooks/useHistoryWindow';

vi.mock('../../context/AppStateContext', () => ({ useAppState: vi.fn() }));
vi.mock('../../context/AuthContext', () => ({ useAuth: vi.fn() }));
vi.mock('../../hooks/useHistoryWindow', () => ({ useHistoryWindow: vi.fn() }));
vi.mock('../../api/sessions', () => ({ createPastSession: vi.fn(), getHistory: vi.fn().mockResolvedValue([]) }));
// The gate itself reaches for UIContext (for its offline toast) and is covered by its own tests and
// by offline-gating.spec.ts. This file is about the window warning, so the gate is stubbed online --
// the thing being asserted is that the warning is independent of it either way.
vi.mock('../../hooks/useGatedMutation', () => ({
  useGatedMutation: () => ({ online: true, pending: false, run: (fn) => fn }),
}));

vi.mock('react-router-dom', async (importOriginal) => {
  const actual = await importOriginal();
  return { ...actual, useNavigate: () => vi.fn() };
});

const ninetyDaysAgo = new Date(Date.now() - 90 * 24 * 60 * 60 * 1000).toISOString();

const pickDay = (name) => {
  fireEvent.click(screen.getByRole('button', { name: /^Day/ }));
  fireEvent.click(screen.getByRole('button', { name }));
};
// Outside the 90-day window from any day this suite runs on: seven months back, from the calendar.
function pickLongAgo() {
  fireEvent.click(screen.getByRole('button', { name: /^Day/ }));
  for (let i = 0; i < 7; i += 1) fireEvent.click(screen.getByRole('button', { name: 'Previous month' }));
  fireEvent.click(within(screen.getByRole('grid')).getByRole('button', { name: / 15, / }));
}

function renderModal(props) {
  return renderWithQuery(
    <MemoryRouter>
      <PastSessionModal onClose={vi.fn()} {...props} />
    </MemoryRouter>,
  );
}

const WARNING = /outside the last 90 days, which is what History, PRs and Trends/;

describe('PastSessionModal and the Free-tier window', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useAppState.mockReturnValue({ activePersonId: 7, startEditingSession: vi.fn() });
    useAuth.mockReturnValue({ people: [{ id: 7, name: 'Nate' }], account: { plan: 'FREE' } });
    useHistoryWindow.mockReturnValue({
      historyWindow: { windowStart: ninetyDaysAgo, hiddenSessions: 0, earliestHiddenAt: null },
    });
  });

  it('says nothing about the window for a date inside it', () => {
    renderModal();
    expect(screen.queryByText(WARNING)).not.toBeInTheDocument();
  });

  // The whole point of warning here rather than only afterwards: the person finds out BEFORE they
  // spend a few minutes entering sets, not when History comes back empty.
  it('warns as soon as an out-of-window date is picked', () => {
    renderModal();
    pickLongAgo();

    expect(screen.getByText(WARNING)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'See Plus' })).toBeInTheDocument();
  });

  // ⚠️ WARN, NEVER BLOCK. The workout genuinely is saved and comes back on upgrade; a `minDate` on the
  // calendar would turn a display limit into a data-entry limit -- the app refusing to record
  // something that actually happened.
  it('still lets the workout be logged', () => {
    renderModal();
    pickLongAgo();

    expect(screen.getByRole('button', { name: 'Start adding sets' })).toBeEnabled();
  });

  it('says nothing to a Plus household, which has no window at all', () => {
    useAuth.mockReturnValue({ people: [{ id: 7, name: 'Nate' }], account: { plan: 'PLUS' } });
    useHistoryWindow.mockReturnValue({
      historyWindow: { windowStart: null, hiddenSessions: 0, earliestHiddenAt: null },
    });
    renderModal();
    pickLongAgo();

    expect(screen.queryByText(WARNING)).not.toBeInTheDocument();
  });

  // The comparison runs on every render, and a time field is empty while it is half-typed. Parsing that
  // with localDateTimeToIso throws a RangeError, which inside a render is a white screen.
  it('survives a half-typed time without throwing', () => {
    renderModal();
    fireEvent.change(screen.getByLabelText('Start time'), { target: { value: '' } });
    expect(screen.getByRole('button', { name: 'Start adding sets' })).toBeDisabled();
  });
});

// A workout dated next week sat at the top of History as the latest one (Duet, 2026-12-25).
describe('PastSessionModal and the future', () => {
  it('refuses a start that has not happened yet, and says why', () => {
    vi.useFakeTimers({ now: new Date(2026, 11, 25, 12, 0), toFake: ['Date'] });
    vi.clearAllMocks();
    useAppState.mockReturnValue({ activePersonId: 7, startEditingSession: vi.fn() });
    useAuth.mockReturnValue({ people: [{ id: 7, name: 'Nate' }], account: { plan: 'PLUS' } });
    useHistoryWindow.mockReturnValue({ historyWindow: null });
    renderModal();
    const start = screen.getByLabelText('Start time');
    fireEvent.change(start, { target: { value: '23:59' } });
    expect(screen.getByRole('alert')).toHaveTextContent('A workout can’t start in the future.');
    expect(screen.getByRole('button', { name: 'Start adding sets' })).toBeDisabled();

    pickDay(/December 24/);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Start adding sets' })).toBeEnabled();
    vi.useRealTimers();
  });
});

describe('PastSessionModal and the day chosen in History', () => {
  beforeEach(() => {
    vi.useFakeTimers({ now: new Date(2026, 11, 25, 12, 0), toFake: ['Date'] });
    useAppState.mockReturnValue({ activePersonId: 7, startEditingSession: vi.fn() });
    useAuth.mockReturnValue({ people: [{ id: 7, name: 'Nate' }], account: { plan: 'PLUS' } });
    useHistoryWindow.mockReturnValue({ historyWindow: null });
  });
  afterEach(() => vi.useRealTimers());

  it('opens on it', () => {
    renderModal({ day: '2026-12-22' });
    expect(screen.getByRole('button', { name: /^Day/ })).toHaveTextContent('Dec 22');
  });

  it('opens on today with none, or with one still to come', () => {
    renderModal({ day: '2026-12-30' });
    expect(screen.getByRole('button', { name: /^Day/ })).toHaveTextContent('Today');
  });
});
