import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderWithQuery } from '../../test/queryWrapper';
import PastSessionTimes from './PastSessionTimes';
import { editSession } from '../../api/sessions';

vi.mock('../../api/sessions', () => ({ editSession: vi.fn() }));
// The gate's own offline toast is useGatedMutation's and offline-gating.spec.ts's to prove. Here it
// is online, and a failed write resolves undefined exactly as the real gate's catch does.
vi.mock('../../hooks/useGatedMutation', () => ({
  useGatedMutation: () => ({
    online: true,
    pending: false,
    run: (fn) => async (...args) => {
      try {
        return await fn(...args);
      } catch {
        return undefined;
      }
    },
  }),
}));

// Local times, so the assertions read the same in any time zone the suite runs in.
const at = (y, mo, d, h, mi) => new Date(y, mo - 1, d, h, mi, 0, 0).toISOString();
const START = at(2026, 6, 10, 18, 0);

function renderTimes(session, onSaved = vi.fn()) {
  renderWithQuery(<PastSessionTimes session={session} personId={7} onSaved={onSaved} />);
  return onSaved;
}

const endField = () => screen.getByLabelText('Session end time');

describe('PastSessionTimes', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('labels the date, start and end, and shows the saved end', () => {
    renderTimes({ id: 5, startedAt: START, endedAt: at(2026, 6, 10, 19, 5) });

    expect(screen.getByText('Date')).toBeInTheDocument();
    expect(screen.getByText('Start')).toBeInTheDocument();
    expect(screen.getByText('End')).toBeInTheDocument();
    expect(endField()).toHaveValue('19:05');
    expect(screen.queryByText('· not set')).not.toBeInTheDocument();
  });

  it('leaves End empty for a past workout with no length, and offers none for a workout still going', () => {
    const { unmount } = renderWithQuery(
      <PastSessionTimes session={{ id: 5, startedAt: START, endedAt: START }} personId={7} onSaved={vi.fn()} />,
    );
    expect(endField()).toHaveValue('');
    // An empty time field is a blank box on an iPhone, so the label says why.
    expect(screen.getByText('· not set')).toBeInTheDocument();
    unmount();

    renderTimes({ id: 5, startedAt: START, endedAt: null });
    expect(screen.queryByLabelText('Session end time')).not.toBeInTheDocument();
    expect(screen.getByLabelText('Session time')).toBeInTheDocument();
  });

  // A time field reports every keystroke; "1" on the way to "19:10" is an end before the start.
  it('saves the end once, on blur, not on every change', async () => {
    const saved = { id: 5, startedAt: START, endedAt: at(2026, 6, 10, 19, 10) };
    editSession.mockResolvedValue(saved);
    const onSaved = renderTimes({ id: 5, startedAt: START, endedAt: START });

    fireEvent.change(endField(), { target: { value: '01:00' } });
    fireEvent.change(endField(), { target: { value: '19:10' } });
    expect(editSession).not.toHaveBeenCalled();
    expect(endField()).toHaveValue('19:10');

    await act(async () => fireEvent.blur(endField()));

    expect(editSession).toHaveBeenCalledTimes(1);
    expect(editSession).toHaveBeenCalledWith(5, { endedAt: at(2026, 6, 10, 19, 10) });
    expect(onSaved).toHaveBeenCalledWith(saved, 7);
  });

  it('saves on Enter too', async () => {
    editSession.mockResolvedValue({ id: 5, startedAt: START, endedAt: at(2026, 6, 10, 19, 0) });
    renderTimes({ id: 5, startedAt: START, endedAt: START });

    endField().focus();
    fireEvent.change(endField(), { target: { value: '19:00' } });
    await act(async () => fireEvent.keyDown(endField(), { key: 'Enter' }));

    expect(editSession).toHaveBeenCalledWith(5, { endedAt: at(2026, 6, 10, 19, 0) });
  });

  it('writes nothing when the end did not change', async () => {
    renderTimes({ id: 5, startedAt: START, endedAt: at(2026, 6, 10, 19, 5) });

    fireEvent.change(endField(), { target: { value: '19:05' } });
    await act(async () => fireEvent.blur(endField()));

    expect(editSession).not.toHaveBeenCalled();
  });

  it('clearing the end takes the length away: the end is the start', async () => {
    editSession.mockResolvedValue({ id: 5, startedAt: START, endedAt: START });
    renderTimes({ id: 5, startedAt: START, endedAt: at(2026, 6, 10, 19, 5) });

    fireEvent.change(endField(), { target: { value: '' } });
    await act(async () => fireEvent.blur(endField()));

    expect(editSession).toHaveBeenCalledWith(5, { endedAt: START });
  });

  it('reads an earlier time as the next day, and says so', () => {
    renderTimes({ id: 5, startedAt: at(2026, 6, 10, 23, 30), endedAt: at(2026, 6, 10, 23, 30) });
    expect(screen.queryByText(/next day/)).not.toBeInTheDocument();

    fireEvent.change(endField(), { target: { value: '00:40' } });

    expect(screen.getByText(/next day/)).toBeInTheDocument();
  });

  // Every field shows the SAVED workout: a refused or failed change must not look saved.
  it('goes back to the saved end when the change does not save', async () => {
    editSession.mockRejectedValue(new Error("A workout can't end in the future."));
    renderTimes({ id: 5, startedAt: START, endedAt: at(2026, 6, 10, 19, 5) });

    fireEvent.change(endField(), { target: { value: '21:00' } });
    await act(async () => fireEvent.blur(endField()));

    await waitFor(() => expect(endField()).toHaveValue('19:05'));
  });

  it('moves the whole workout from Date and Start, and ignores a cleared field', async () => {
    editSession.mockResolvedValue({ id: 5, startedAt: at(2026, 6, 9, 18, 0), endedAt: at(2026, 6, 9, 19, 0) });
    renderTimes({ id: 5, startedAt: START, endedAt: at(2026, 6, 10, 19, 0) });

    await act(async () => fireEvent.change(screen.getByLabelText('Session date'), { target: { value: '' } }));
    expect(editSession).not.toHaveBeenCalled();

    await act(async () => fireEvent.change(screen.getByLabelText('Session date'), { target: { value: '2026-06-09' } }));
    expect(editSession).toHaveBeenCalledWith(5, { startedAt: at(2026, 6, 9, 18, 0) });

    await act(async () => fireEvent.change(screen.getByLabelText('Session time'), { target: { value: '17:30' } }));
    expect(editSession).toHaveBeenLastCalledWith(5, { startedAt: at(2026, 6, 10, 17, 30) });
  });
});
