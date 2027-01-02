import { act, fireEvent, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderWithQuery } from '../../test/queryWrapper';
import PastSessionTimes from './PastSessionTimes';
import { editSession } from '../../api/sessions';
import { queryKeys } from '../../api/queryKeys';

vi.mock('../../context/AuthContext', () => ({ useAuth: () => ({ account: { plan: 'FREE' } }) }));
const historyWindow = vi.hoisted(() => ({ current: null }));
vi.mock('../../hooks/useHistoryWindow', () => ({ useHistoryWindow: () => ({ historyWindow: historyWindow.current }) }));
vi.mock('../shared/PlusUpsell', () => ({ default: ({ children }) => <p>{children}</p> }));
vi.mock('../../api/sessions', () => ({ editSession: vi.fn(), getHistory: vi.fn().mockResolvedValue([]) }));
// The gate's own offline toast is useGatedMutation's and offline-gating.spec.ts's to prove. Here it
// is online, and a failed write resolves undefined exactly as the real gate's catch does.
vi.mock('../../hooks/useGatedMutation', () => ({
  useGatedMutation: ({ onError }) => ({
    online: true,
    pending: false,
    run: (fn) => async (...args) => {
      try {
        return await fn(...args);
      } catch (error) {
        onError(error.message);
        return undefined;
      }
    },
  }),
}));

// Local times, so the assertions read the same in any time zone the suite runs in.
const at = (y, mo, d, h, mi) => new Date(y, mo - 1, d, h, mi, 0, 0).toISOString();
const START = at(2026, 6, 10, 18, 0);
const HOUR = { id: 5, startedAt: START, endedAt: at(2026, 6, 10, 19, 0) };

function renderTimes(session) {
  const onSaved = vi.fn();
  const onClose = vi.fn();
  const { queryClient } = renderWithQuery(
    <PastSessionTimes session={session} personId={7} onSaved={onSaved} onClose={onClose} />,
  );
  return { onSaved, onClose, queryClient };
}

const startField = () => screen.getByLabelText('Start time');
const endField = () => screen.getByLabelText('End time');
const type = (field, value) => fireEvent.change(field, { target: { value } });
const save = () => act(async () => fireEvent.click(screen.getByRole('button', { name: 'Save' })));
const openDay = () => fireEvent.click(screen.getByRole('button', { name: /^Day/ }));
const pickDay = (name) => {
  openDay();
  fireEvent.click(within(screen.getByRole('grid')).getByRole('button', { name }));
};

describe('PastSessionTimes', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('says before saving that a day outside what Free shows goes out of sight', () => {
    historyWindow.current = { windowStart: at(2026, 6, 1, 0, 0) };
    renderTimes(HOUR);
    expect(screen.queryByText(/That’s outside/)).toBeNull();
    openDay();
    fireEvent.click(screen.getByRole('button', { name: /Previous month/ }));
    fireEvent.click(within(screen.getByRole('grid')).getAllByRole('button').find((b) => /May 12/.test(b.getAttribute('aria-label') ?? b.textContent)));
    expect(screen.getByText(/That’s outside/)).toBeInTheDocument();
    historyWindow.current = null;
  });

  it('opens on the saved day, start and end', () => {
    renderTimes(HOUR);

    expect(screen.getByRole('dialog', { name: 'Date and time' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Day\s?Wednesday, Jun 10/ })).toBeInTheDocument();
    expect(startField()).toHaveValue('18:00');
    expect(endField()).toHaveValue('19:00');
    expect(screen.queryByText('· not set')).not.toBeInTheDocument();
  });

  // Always open, the calendar pushed the times and Save off a phone's screen (Duet, 2026-12-25).
  it('opens the calendar from Day, with only the weeks the month has, and closes it on a day', () => {
    renderTimes(HOUR);
    expect(screen.queryByRole('grid')).not.toBeInTheDocument();
    openDay();
    expect(screen.getByRole('button', { name: /June 10/, pressed: true })).toBeInTheDocument();
    expect(within(screen.getByRole('grid')).getAllByRole('row')).toHaveLength(1 + 5);

    fireEvent.click(screen.getByRole('button', { name: /June 9/ }));
    expect(screen.queryByRole('grid')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Day\s?Tuesday, Jun 9/ })).toHaveFocus();
  });

  it('says a past workout with no length has no end yet', () => {
    renderTimes({ ...HOUR, endedAt: START });
    expect(endField()).toHaveValue('');
    // An empty time field is a blank box on an iPhone, so the label says why.
    expect(screen.getByText('· not set')).toBeInTheDocument();
  });

  it('offers no End for a workout still going', () => {
    renderTimes({ ...HOUR, endedAt: null });
    expect(screen.queryByLabelText('End time')).not.toBeInTheDocument();
    expect(startField()).toBeInTheDocument();
  });

  it('saves nothing until Save, then the end once, and closes', async () => {
    const saved = { ...HOUR, endedAt: at(2026, 6, 10, 19, 10) };
    editSession.mockResolvedValue(saved);
    const { onSaved, onClose } = renderTimes(HOUR);

    type(endField(), '01:00');
    type(endField(), '19:10');
    fireEvent.blur(endField());
    expect(editSession).not.toHaveBeenCalled();

    await save();
    expect(editSession).toHaveBeenCalledTimes(1);
    expect(editSession).toHaveBeenCalledWith(5, { endedAt: saved.endedAt });
    expect(onSaved).toHaveBeenCalledWith(saved, 7);
    expect(onClose).toHaveBeenCalled();
  });

  it('closes without a write when nothing changed', async () => {
    const { onClose } = renderTimes(HOUR);
    type(startField(), '17:00');
    type(startField(), '18:00');
    await save();
    expect(editSession).not.toHaveBeenCalled();
    expect(onClose).toHaveBeenCalled();
  });

  it('clearing the end takes the length away: the end is the start', async () => {
    editSession.mockResolvedValue({ ...HOUR, endedAt: START });
    renderTimes(HOUR);
    type(endField(), '');
    await save();
    expect(editSession).toHaveBeenCalledWith(5, { endedAt: START });
  });

  it('reads an earlier time as the next day, and says so', () => {
    const late = at(2026, 6, 10, 23, 30);
    renderTimes({ id: 5, startedAt: late, endedAt: late });
    expect(screen.queryByText(/next day/)).not.toBeInTheDocument();
    type(endField(), '00:40');
    expect(screen.getByText(/next day/)).toBeInTheDocument();
  });

  it('moves the whole workout from the calendar and Start, showing the end it will have', async () => {
    editSession.mockResolvedValue({ id: 5, startedAt: at(2026, 6, 9, 17, 30), endedAt: at(2026, 6, 9, 18, 30) });
    renderTimes(HOUR);
    pickDay(/June 9/);
    type(startField(), '17:30');
    expect(endField()).toHaveValue('18:30');
    await save();
    // The length is the server's to keep, so only the start is sent.
    expect(editSession).toHaveBeenCalledWith(5, { startedAt: at(2026, 6, 9, 17, 30) });
  });

  it('sends a new day and a new end together', async () => {
    editSession.mockResolvedValue({ id: 5, startedAt: at(2026, 6, 9, 18, 0), endedAt: at(2026, 6, 9, 19, 45) });
    renderTimes(HOUR);
    type(endField(), '19:45');
    pickDay(/June 9/);
    await save();
    expect(editSession).toHaveBeenCalledWith(5, {
      startedAt: at(2026, 6, 9, 18, 0),
      endedAt: at(2026, 6, 9, 19, 45),
    });
  });

  // A half-typed time ("--:50 PM") reports '' as its value, which for End means "no length".
  it('asks for a half-typed time instead of saving it', async () => {
    renderTimes(HOUR);
    Object.defineProperty(endField(), 'validity', { configurable: true, value: { badInput: true } });
    type(endField(), '');
    await save();
    expect(editSession).not.toHaveBeenCalled();
    expect(screen.getByRole('alert')).toHaveTextContent('Finish typing the time.');
  });

  it('asks for a start when it is cleared', async () => {
    renderTimes(HOUR);
    type(startField(), '');
    await save();
    expect(editSession).not.toHaveBeenCalled();
    expect(screen.getByRole('alert')).toHaveTextContent('Enter a start time.');
  });

  // Duet, 2026-12-18: an end before the start came back as a toast and the field snapped back.
  it('says why a time is wrong, keeps it, and clears the reason on the next change', async () => {
    renderTimes(HOUR);
    type(endField(), '17:00');
    await save();
    expect(editSession).not.toHaveBeenCalled();
    expect(endField()).toHaveValue('17:00');
    expect(screen.getByRole('alert')).toHaveTextContent("A workout can't end before it starts.");
    expect(endField()).toHaveAccessibleDescription("A workout can't end before it starts.");

    type(endField(), '19:30');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it("keeps the sheet and what was typed when the save fails, with the server's reason", async () => {
    editSession.mockRejectedValue(new Error("A workout can't end in the future."));
    const { onClose, onSaved } = renderTimes(HOUR);
    type(endField(), '19:30');
    await save();
    expect(screen.getByRole('alert')).toHaveTextContent("A workout can't end in the future.");
    expect(endField()).toHaveValue('19:30');
    expect(onSaved).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
  });

  // The session bar reads the person's live session, so a moved start shows there at once.
  describe('a workout in progress', () => {
    const live = { id: 5, startedAt: START, endedAt: null };
    const moved = { ...live, startedAt: at(2026, 6, 10, 17, 0) };

    async function moveStart(cached) {
      editSession.mockResolvedValue(moved);
      const { queryClient } = renderTimes(live);
      if (cached) queryClient.setQueryData(queryKeys.liveSession(7), cached);
      type(startField(), '17:00');
      await save();
      return queryClient;
    }

    it("writes the new start into the person's live session", async () => {
      const client = await moveStart({ ...live, lastActivityAt: START });
      expect(client.getQueryData(queryKeys.liveSession(7))).toEqual({ ...moved, lastActivityAt: START });
    });

    it('never builds a live session that is not cached', async () => {
      const client = await moveStart(null);
      expect(client.getQueryState(queryKeys.liveSession(7))).toBeUndefined();
    });

    it('never patches another workout', async () => {
      const other = { ...live, id: 9 };
      const client = await moveStart(other);
      expect(client.getQueryData(queryKeys.liveSession(7))).toBe(other);
    });
  });
});
