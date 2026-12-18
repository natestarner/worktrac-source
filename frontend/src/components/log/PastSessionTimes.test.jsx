import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderWithQuery } from '../../test/queryWrapper';
import PastSessionTimes from './PastSessionTimes';
import { editSession } from '../../api/sessions';
import { queryKeys } from '../../api/queryKeys';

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

  it('moves the whole workout from Date and Start, on blur, and ignores a cleared field', async () => {
    editSession.mockResolvedValue({ id: 5, startedAt: at(2026, 6, 9, 18, 0), endedAt: at(2026, 6, 9, 19, 0) });
    renderTimes({ id: 5, startedAt: START, endedAt: at(2026, 6, 10, 19, 0) });
    const date = screen.getByLabelText('Session date');
    const time = screen.getByLabelText('Session time');

    fireEvent.change(date, { target: { value: '' } });
    await act(async () => fireEvent.blur(date));
    expect(editSession).not.toHaveBeenCalled();

    fireEvent.change(date, { target: { value: '2026-06-09' } });
    await act(async () => fireEvent.blur(date));
    expect(editSession).toHaveBeenCalledWith(5, { startedAt: at(2026, 6, 9, 18, 0) });

    fireEvent.change(time, { target: { value: '17:30' } });
    await act(async () => fireEvent.blur(time));
    expect(editSession).toHaveBeenLastCalledWith(5, { startedAt: at(2026, 6, 10, 17, 30) });
  });

  // A date or time field reports every keystroke and every turn of the iPhone's wheel: none of them
  // is a time anyone chose (Duet, 2026-12-14: each one saved, and moved the workout).
  it('saves nothing from Date or Start until the field is left, or Enter', async () => {
    editSession.mockResolvedValue({ id: 5, startedAt: at(2026, 6, 10, 17, 30), endedAt: at(2026, 6, 10, 18, 30) });
    renderTimes({ id: 5, startedAt: START, endedAt: at(2026, 6, 10, 19, 0) });
    const time = screen.getByLabelText('Session time');

    fireEvent.change(time, { target: { value: '01:00' } });
    fireEvent.change(time, { target: { value: '17:30' } });
    expect(editSession).not.toHaveBeenCalled();
    expect(time).toHaveValue('17:30');

    time.focus();
    await act(async () => fireEvent.keyDown(time, { key: 'Enter' }));
    expect(editSession).toHaveBeenCalledTimes(1);
    expect(editSession).toHaveBeenCalledWith(5, { startedAt: at(2026, 6, 10, 17, 30) });
  });

  it('saves nothing when a field is left as it was', async () => {
    renderTimes({ id: 5, startedAt: START, endedAt: at(2026, 6, 10, 19, 0) });
    const time = screen.getByLabelText('Session time');
    fireEvent.change(time, { target: { value: '18:00' } });
    await act(async () => fireEvent.blur(time));
    expect(editSession).not.toHaveBeenCalled();
  });

  // A half-typed time ("--:50 PM") reports '' as its value, which for End means "no length".
  it('saves nothing from a half-typed field', async () => {
    renderTimes({ id: 5, startedAt: START, endedAt: at(2026, 6, 10, 19, 5) });
    const end = endField();
    Object.defineProperty(end, 'validity', { configurable: true, value: { badInput: true } });

    fireEvent.change(end, { target: { value: '' } });
    await act(async () => fireEvent.blur(end));

    expect(editSession).not.toHaveBeenCalled();
    expect(end).toHaveValue('19:05');
  });

  // The session bar reads the person's live session, so a moved start shows there at once.
  it("writes a workout in progress's new start into the person's live session", async () => {
    const moved = { id: 5, startedAt: at(2026, 6, 10, 17, 0), endedAt: null };
    editSession.mockResolvedValue(moved);
    const { queryClient: client } = renderWithQuery(<PastSessionTimes personId={7} onSaved={vi.fn()} session={{ id: 5, startedAt: START, endedAt: null }} />);
    client.setQueryData(queryKeys.liveSession(7), { id: 5, startedAt: START, endedAt: null, lastActivityAt: START });

    const time = screen.getByLabelText('Session time');
    fireEvent.change(time, { target: { value: '17:00' } });
    await act(async () => fireEvent.blur(time));

    expect(client.getQueryData(queryKeys.liveSession(7))).toEqual(
      { id: 5, startedAt: moved.startedAt, endedAt: null, lastActivityAt: START });
  });

  it('never builds a live session that is not cached, nor patches another workout', async () => {
    editSession.mockResolvedValue({ id: 5, startedAt: at(2026, 6, 10, 17, 0), endedAt: null });
    const { queryClient: client } = renderWithQuery(<PastSessionTimes personId={7} onSaved={vi.fn()} session={{ id: 5, startedAt: START, endedAt: null }} />);
    const time = screen.getByLabelText('Session time');
    fireEvent.change(time, { target: { value: '17:00' } });
    await act(async () => fireEvent.blur(time));
    expect(client.getQueryState(queryKeys.liveSession(7))).toBeUndefined();

    const other = { id: 9, startedAt: START, endedAt: null };
    client.setQueryData(queryKeys.liveSession(7), other);
    fireEvent.change(time, { target: { value: '16:00' } });
    await act(async () => fireEvent.blur(time));
    expect(client.getQueryData(queryKeys.liveSession(7))).toBe(other);
  });

  // Duet, 2026-12-18: an end before the start went to the server, came back as a toast, and the
  // field snapped back, so the person had to find and retype both times.
  describe('a time the server would refuse', () => {
    it('keeps an end before the start on screen with the reason, saves nothing, and names the field', async () => {
      const onProblem = vi.fn();
      renderWithQuery(
        <PastSessionTimes
          session={{ id: 5, startedAt: START, endedAt: at(2026, 6, 10, 19, 5) }}
          personId={7}
          onSaved={vi.fn()}
          onProblem={onProblem}
        />,
      );

      fireEvent.change(endField(), { target: { value: '17:00' } });
      await act(async () => fireEvent.blur(endField()));

      expect(editSession).not.toHaveBeenCalled();
      expect(endField()).toHaveValue('17:00');
      expect(screen.getByRole('alert')).toHaveTextContent("A workout can't end before it starts.");
      expect(endField()).toHaveAttribute('aria-invalid', 'true');
      expect(endField()).toHaveAccessibleDescription("A workout can't end before it starts.");
      expect(onProblem).toHaveBeenLastCalledWith(endField());

      // Typing again answers it; a good time then saves and the problem is gone.
      editSession.mockResolvedValue({ id: 5, startedAt: START, endedAt: at(2026, 6, 10, 19, 30) });
      fireEvent.change(endField(), { target: { value: '19:30' } });
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
      await act(async () => fireEvent.blur(endField()));
      expect(editSession).toHaveBeenCalledWith(5, { endedAt: at(2026, 6, 10, 19, 30) });
      expect(onProblem).toHaveBeenLastCalledWith(null);
    });

    it('refuses a start in the future, and keeps it on screen', async () => {
      const onProblem = vi.fn();
      renderWithQuery(
        <PastSessionTimes
          session={{ id: 5, startedAt: START, endedAt: at(2026, 6, 10, 19, 0) }}
          personId={7}
          onSaved={vi.fn()}
          onProblem={onProblem}
        />,
      );
      const date = screen.getByLabelText('Session date');

      fireEvent.change(date, { target: { value: '2099-01-01' } });
      await act(async () => fireEvent.blur(date));

      expect(editSession).not.toHaveBeenCalled();
      expect(date).toHaveValue('2099-01-01');
      expect(screen.getByRole('alert')).toHaveTextContent("A workout can't start in the future.");
      expect(onProblem).toHaveBeenLastCalledWith(date);
    });

    it('putting the saved time back clears the problem without a write', async () => {
      const onProblem = vi.fn();
      renderWithQuery(
        <PastSessionTimes
          session={{ id: 5, startedAt: START, endedAt: at(2026, 6, 10, 19, 5) }}
          personId={7}
          onSaved={vi.fn()}
          onProblem={onProblem}
        />,
      );
      fireEvent.change(endField(), { target: { value: '17:00' } });
      await act(async () => fireEvent.blur(endField()));
      fireEvent.change(endField(), { target: { value: '19:05' } });
      await act(async () => fireEvent.blur(endField()));

      expect(editSession).not.toHaveBeenCalled();
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
      expect(onProblem).toHaveBeenLastCalledWith(null);
    });
  });
});
