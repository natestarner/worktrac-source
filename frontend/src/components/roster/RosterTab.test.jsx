import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import RosterTab from './RosterTab';
import { listRoster } from '../../api/roster';
import { useAuth } from '../../context/AuthContext';

vi.mock('react-router-dom', () => ({ useNavigate: () => vi.fn() }));
vi.mock('../../api/roster', () => ({ listRoster: vi.fn() }));
vi.mock('../../context/AuthContext', () => ({ useAuth: vi.fn() }));
vi.mock('../../context/UIContext', () => ({ useUI: () => ({ showToast: vi.fn() }) }));
vi.mock('../../context/AppStateContext', () => ({ useAppState: () => ({ selectPerson: vi.fn() }) }));

const PRO_VOCAB = { account: 'practice', owner: 'trainer', member: 'client', manager: 'assistant' };

function renderTab() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <RosterTab />
    </QueryClientProvider>,
  );
}

function entry(overrides = {}) {
  return {
    personId: 1,
    personName: 'Dana',
    lastWorkoutAt: '2026-09-12T10:00:00Z',
    daysSinceLastWorkout: 2,
    sessionsInWindow: 3,
    currentStreakWeeks: 0,
    hasLogin: true,
    ...overrides,
  };
}

describe('RosterTab', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useAuth.mockReturnValue({ account: { plan: 'PRO', vocab: PRO_VOCAB } });
  });

  it("heads the screen with the account's own noun", async () => {
    listRoster.mockResolvedValue([entry()]);
    renderTab();

    expect(await screen.findByText('Clients')).toBeInTheDocument();
  });

  // ⚠️ THE ORDER IS THE SERVER'S. Re-sorting here would mean two orderings of one list, and the
  // client's would be computed against the device's clock -- so a phone with a wrong date would
  // reorder the one screen whose entire purpose is the order.
  it('renders the rows in exactly the order the server sent them', async () => {
    listRoster.mockResolvedValue([
      entry({ personId: 1, personName: 'Quiet', daysSinceLastWorkout: 30 }),
      entry({ personId: 2, personName: 'Busy', daysSinceLastWorkout: 1 }),
    ]);
    renderTab();

    await screen.findByText('Quiet');
    const rendered = screen.getAllByText(/Quiet|Busy/).map((node) => node.textContent);
    expect(rendered).toEqual(['Quiet', 'Busy']);
  });

  // "Never" is its own fact, not a very large number of days. The server sends null precisely so
  // this cannot render a number for somebody who has never trained.
  it('says never rather than a number for somebody who has never trained', async () => {
    listRoster.mockResolvedValue([
      entry({ daysSinceLastWorkout: null, lastWorkoutAt: null, sessionsInWindow: 0 }),
    ]);
    renderTab();

    expect(await screen.findByText('Has never logged a workout')).toBeInTheDocument();
  });

  it('names a client with no login as a separate case', async () => {
    listRoster.mockResolvedValue([
      entry({ daysSinceLastWorkout: null, lastWorkoutAt: null, hasLogin: false }),
    ]);
    renderTab();

    expect(await screen.findByText(/This client has no login/)).toBeInTheDocument();
  });

  it('reads today and yesterday as words rather than 0 and 1 days', async () => {
    listRoster.mockResolvedValue([
      entry({ personId: 1, personName: 'Today', daysSinceLastWorkout: 0 }),
      entry({ personId: 2, personName: 'Yesterday', daysSinceLastWorkout: 1 }),
    ]);
    renderTab();

    expect(await screen.findByText('Trained today')).toBeInTheDocument();
    expect(screen.getByText('Trained yesterday')).toBeInTheDocument();
  });

  it('mentions a streak only when there is one', async () => {
    listRoster.mockResolvedValue([
      entry({ personId: 1, personName: 'Streaky', currentStreakWeeks: 3 }),
      entry({ personId: 2, personName: 'Plain', currentStreakWeeks: 0 }),
    ]);
    renderTab();

    expect(await screen.findByText(/3 weeks running/)).toBeInTheDocument();
    // The one with a streak says it after the same words; the one without says nothing more.
    expect(screen.getByRole('button', { name: /^Streaky/ })).toHaveTextContent('Last trained 2 days ago · 3 weeks running');
    expect(screen.getByRole('button', { name: /^Plain/ })).toHaveTextContent('Last trained 2 days ago');
    expect(screen.getByRole('button', { name: /^Plain/ })).not.toHaveTextContent('·');
  });

  // A read with nothing cached behind it. A spinner over a request that will never succeed is the
  // outcome resilience.md forbids outright, and an empty list would read as "nobody is here".
  it('says it could not load rather than showing an empty roster', async () => {
    listRoster.mockRejectedValue(new Error('offline'));
    renderTab();

    expect(await screen.findByText(/Couldn’t load your clients/)).toBeInTheDocument();
  });

  it('falls back to family nouns when the account carries no vocab', async () => {
    useAuth.mockReturnValue({ account: { plan: 'PRO' } });
    listRoster.mockResolvedValue([entry()]);
    renderTab();

    expect(await screen.findByText('Family members')).toBeInTheDocument();
  });

  describe('the reminder bell', () => {
    it('is offered for each client with their own login, and nobody else', async () => {
      listRoster.mockResolvedValue([
        entry({ personId: 1, personName: 'Casey' }),
        entry({ personId: 2, personName: 'Drew', hasLogin: false }),
      ]);
      renderTab();

      expect(await screen.findByRole('button', { name: 'Remind Casey' })).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Remind Drew' })).not.toBeInTheDocument();
    });

    it('says when they were last reminded, and is a check mark for the rest of that day', async () => {
      listRoster.mockResolvedValue([
        entry({ personId: 1, personName: 'Casey', daysSinceReminded: 0 }),
        entry({ personId: 2, personName: 'Drew', daysSinceReminded: 2 }),
      ]);
      renderTab();

      expect(await screen.findByText('Reminded today')).toBeInTheDocument();
      expect(screen.getByRole('img', { name: 'Casey was reminded today' })).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Remind Casey' })).not.toBeInTheDocument();
      expect(screen.getByText('Reminded 2 days ago')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Remind Drew' })).toBeInTheDocument();
    });

    it('is crossed out for a client who turned reminders off', async () => {
      listRoster.mockResolvedValue([entry({ personName: 'Casey', remindersOff: true })]);
      renderTab();

      expect(await screen.findByRole('img', { name: 'Casey has turned off reminders' })).toBeInTheDocument();
      expect(screen.getByText('Turned off reminders')).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Remind Casey' })).not.toBeInTheDocument();
    });

    it('is not offered to an assistant for themselves', async () => {
      useAuth.mockReturnValue({
        account: { plan: 'PRO', vocab: PRO_VOCAB },
        membership: { accountRole: 'MANAGER', personId: 1 },
      });
      listRoster.mockResolvedValue([entry({ personId: 1, personName: 'Alex' }), entry({ personId: 2, personName: 'Casey' })]);
      renderTab();

      expect(await screen.findByRole('button', { name: 'Remind Casey' })).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Remind Alex' })).not.toBeInTheDocument();
    });

    it('is not offered on a plan without reminders', async () => {
      useAuth.mockReturnValue({ account: { plan: 'PLUS' } });
      listRoster.mockResolvedValue([entry()]);
      renderTab();

      await screen.findByText('Dana');
      expect(screen.queryByRole('button', { name: 'Remind Dana' })).not.toBeInTheDocument();
    });
  });

  // The trainer is not their own client. RosterService reads everyone the caller can see, which
  // includes the trainer's own training profile -- the filter belongs here, not the server, same
  // "no plan gate, filter is presentation" shape the rest of this screen already has.
  describe('the owner is not one of their own clients', () => {
    it('excludes the primary person, matched by id rather than by the viewer’s own identity', async () => {
      useAuth.mockReturnValue({
        account: { plan: 'PRO', vocab: PRO_VOCAB },
        people: [
          { id: 9, name: 'Coach Dana', isPrimary: true },
          { id: 1, name: 'Real Client', isPrimary: false },
        ],
      });
      listRoster.mockResolvedValue([
        entry({ personId: 9, personName: 'Coach Dana' }),
        entry({ personId: 1, personName: 'Real Client' }),
      ]);
      renderTab();

      await screen.findByText('Real Client');
      expect(screen.queryByText('Coach Dana')).not.toBeInTheDocument();
    });

    it('shows the empty state once filtering leaves nobody', async () => {
      useAuth.mockReturnValue({
        account: { plan: 'PRO', vocab: PRO_VOCAB },
        people: [{ id: 9, name: 'Coach Dana', isPrimary: true }],
      });
      listRoster.mockResolvedValue([entry({ personId: 9, personName: 'Coach Dana' })]);
      renderTab();

      expect(await screen.findByText('No clients yet')).toBeInTheDocument();
      expect(screen.queryByText('Coach Dana')).not.toBeInTheDocument();
    });

    // No `people` at all (an older auth snapshot, or a still-booting render) means no owner can be
    // identified -- fails open to showing everyone, the same direction every other unknown-state
    // default in this app takes, rather than guessing and hiding a real client.
    it('shows everyone when people is unavailable to identify the owner by', async () => {
      useAuth.mockReturnValue({ account: { plan: 'PRO', vocab: PRO_VOCAB } });
      listRoster.mockResolvedValue([entry({ personId: 9, personName: 'Coach Dana' })]);
      renderTab();

      expect(await screen.findByText('Coach Dana')).toBeInTheDocument();
    });
  });
});
