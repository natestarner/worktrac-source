import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderWithQuery } from '../../test/queryWrapper';
import CopyRoutineModal from './CopyRoutineModal';
import { copyRoutine } from '../../api/routines';
import { listRoster } from '../../api/roster';
import { queryKeys } from '../../api/queryKeys';
import { useAuth } from '../../context/AuthContext';
import { useUI } from '../../context/UIContext';

vi.mock('../../api/routines', () => ({ copyRoutine: vi.fn() }));
vi.mock('../../api/roster', () => ({ listRoster: vi.fn() }));
vi.mock('../../context/AuthContext', () => ({ useAuth: vi.fn() }));
vi.mock('../../context/UIContext', () => ({ useUI: vi.fn() }));

const routine = { id: 5, name: 'Push Day' };

const people = [
  { id: 1, name: 'Nate' },
  { id: 2, name: 'Sam' },
  { id: 3, name: 'Jordan' },
];

describe('CopyRoutineModal', () => {
  const showToast = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
    useAuth.mockReturnValue({ people, account: { plan: 'PLUS' } });
    useUI.mockReturnValue({ showToast });
    copyRoutine.mockResolvedValue([{ id: 6, name: 'Push Day' }]);
  });

  it('lists the routine\'s own person first, as another copy in this list, then everyone else', () => {
    renderWithQuery(<CopyRoutineModal routine={routine} personId={2} onClose={vi.fn()} />);

    const boxes = screen.getAllByRole('checkbox');
    expect(boxes.map((b) => b.getAttribute('aria-label'))).toEqual(['Sam', 'Nate', 'Jordan']);
    expect(screen.getByRole('checkbox', { name: 'Sam' })).toHaveAccessibleDescription('Another copy in this list');
    expect(screen.getByRole('checkbox', { name: 'Nate' })).not.toHaveAccessibleDescription();
  });

  // Nate, 2027-01-01: for anybody else the server says no, and Copy seemed to do nothing.
  it('lists only the people this login may copy to', () => {
    useAuth.mockReturnValue({ people, account: { plan: 'PLUS' }, membership: { accountRole: 'MEMBER', personId: 2 } });
    renderWithQuery(<CopyRoutineModal routine={routine} personId={2} onClose={vi.fn()} />);
    expect(screen.getAllByRole('checkbox').map((b) => b.getAttribute('aria-label'))).toEqual(['Sam']);
  });

  // 2.7's end user test, RTN-F4: "your" weights, on somebody else's page.
  it('says whose target weights go along', () => {
    const heavy = { ...routine, exercises: [{ targetWeight: 50 }] };
    useAuth.mockReturnValue({ people, account: { plan: 'PLUS' }, membership: { accountRole: 'MANAGER', personId: 1, ownerPersonId: 9 } });
    const { unmount } = renderWithQuery(<CopyRoutineModal routine={heavy} personId={2} onClose={vi.fn()} />);
    fireEvent.click(screen.getByRole('checkbox', { name: 'Nate' }));
    expect(screen.getByText('Sam’s target weights are copied too. They can be changed.')).toBeInTheDocument();
    unmount();
    renderWithQuery(<CopyRoutineModal routine={heavy} personId={1} onClose={vi.fn()} />);
    fireEvent.click(screen.getByRole('checkbox', { name: 'Sam' }));
    expect(screen.getByText(/^Your target weights/)).toBeInTheDocument();
  });

  it('copies to the same person', async () => {
    renderWithQuery(<CopyRoutineModal routine={routine} personId={1} onClose={vi.fn()} />);

    fireEvent.click(screen.getByRole('checkbox', { name: 'Nate' }));
    fireEvent.click(screen.getByRole('button', { name: 'Copy' }));

    await waitFor(() => expect(copyRoutine).toHaveBeenCalledWith(1, 5, [1], { letThemKnow: false }));
    await waitFor(() => expect(showToast).toHaveBeenCalledWith('Copied "Push Day" to Nate'));
  });

  // Disabled rather than an error after the tap: pressing it with nobody ticked used to drop focus
  // out of the dialog (the pending button disabled itself), after which Escape no longer closed it.
  it('keeps Copy disabled until someone is ticked, and never calls copyRoutine with nobody', () => {
    renderWithQuery(<CopyRoutineModal routine={routine} personId={1} onClose={vi.fn()} />);

    const copy = screen.getByRole('button', { name: 'Copy' });
    expect(copy).toBeDisabled();
    fireEvent.click(copy);
    expect(copyRoutine).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('checkbox', { name: 'Sam' }));
    expect(copy).toBeEnabled();
    fireEvent.click(screen.getByRole('checkbox', { name: 'Sam' }));
    expect(copy).toBeDisabled();
  });

  it('calls copyRoutine with the selected target ids and closes on success', async () => {
    const onClose = vi.fn();
    renderWithQuery(<CopyRoutineModal routine={routine} personId={1} onClose={onClose} />);

    fireEvent.click(screen.getByRole('checkbox', { name: 'Sam' }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'Jordan' }));
    fireEvent.click(screen.getByRole('button', { name: 'Copy' }));

    await waitFor(() => expect(copyRoutine).toHaveBeenCalledWith(1, 5, [2, 3], { letThemKnow: false }));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
  });

  it('shows a toast naming the target people on success', async () => {
    renderWithQuery(<CopyRoutineModal routine={routine} personId={1} onClose={vi.fn()} />);

    fireEvent.click(screen.getByRole('checkbox', { name: 'Sam' }));
    fireEvent.click(screen.getByRole('button', { name: 'Copy' }));

    await waitFor(() => expect(showToast).toHaveBeenCalledWith('Copied "Push Day" to Sam'));
  });

  it("invalidates each recipient's cached routines so the copy shows up immediately", async () => {
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const invalidateSpy = vi.spyOn(queryClient, 'invalidateQueries');
    render(
      <QueryClientProvider client={queryClient}>
        <CopyRoutineModal routine={routine} personId={1} onClose={vi.fn()} />
      </QueryClientProvider>,
    );

    fireEvent.click(screen.getByRole('checkbox', { name: 'Sam' }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'Jordan' }));
    fireEvent.click(screen.getByRole('button', { name: 'Copy' }));

    await waitFor(() => expect(copyRoutine).toHaveBeenCalled());
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: queryKeys.routines(2) });
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: queryKeys.routines(3) });
    // The copying person's own routines aren't the ones that changed.
    expect(invalidateSpy).not.toHaveBeenCalledWith({ queryKey: queryKeys.routines(1) });
  });

  describe('Let them know, on Pro', () => {
    beforeEach(() => {
      useAuth.mockReturnValue({ people: [{ id: 1, name: 'Nate', isPrimary: true }, ...people.slice(1)], account: { plan: 'PRO' } });
      listRoster.mockResolvedValue([
        { personId: 1, hasLogin: true },
        { personId: 2, hasLogin: true },
        { personId: 3, hasLogin: false },
      ]);
    });
    const tick = (name) => fireEvent.click(screen.getByRole('checkbox', { name }));
    const theSwitch = () => screen.findByRole('switch', { name: 'Let them know' });

    it('appears once someone with their own login is ticked, already on', async () => {
      renderWithQuery(<CopyRoutineModal routine={routine} personId={1} onClose={vi.fn()} />);
      tick('Nate');
      tick('Jordan');
      expect(screen.queryByRole('switch')).not.toBeInTheDocument();

      tick('Sam');
      expect(await theSwitch()).toBeChecked();
      fireEvent.click(screen.getByRole('button', { name: 'Copy' }));
      await waitFor(() => expect(copyRoutine).toHaveBeenCalledWith(1, 5, [1, 3, 2], { letThemKnow: true }));
    });

    it('is not offered for a copy that is only for whoever makes it', async () => {
      useAuth.mockReturnValue({ people: [{ id: 1, name: 'Nate', isPrimary: true }, ...people.slice(1)], account: { plan: 'PRO' }, membership: { accountRole: 'MANAGER', personId: 2 } });
      renderWithQuery(<CopyRoutineModal routine={routine} personId={2} onClose={vi.fn()} />);
      await waitFor(() => expect(listRoster).toHaveBeenCalled());
      tick('Sam');
      expect(screen.queryByRole('switch')).not.toBeInTheDocument();
      tick('Nate');
      expect(await theSwitch()).toBeChecked();
    });

    it('is not offered for a client who turned these off', async () => {
      listRoster.mockResolvedValue([{ personId: 2, hasLogin: true, remindersOff: true }, { personId: 3, hasLogin: true }]);
      renderWithQuery(<CopyRoutineModal routine={routine} personId={1} onClose={vi.fn()} />);
      tick('Jordan');
      await theSwitch();
      tick('Jordan');
      tick('Sam');
      expect(screen.queryByRole('switch')).not.toBeInTheDocument();
    });

    it('tells nobody when switched off', async () => {
      renderWithQuery(<CopyRoutineModal routine={routine} personId={1} onClose={vi.fn()} />);
      tick('Sam');
      fireEvent.click(await theSwitch());
      fireEvent.click(screen.getByRole('button', { name: 'Copy' }));
      await waitFor(() => expect(copyRoutine).toHaveBeenCalledWith(1, 5, [2], { letThemKnow: false }));
    });
  });
});
