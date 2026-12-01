import { render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import AdminErrors from './AdminErrors';
import { getErrors } from '../../api/admin';

vi.mock('../../api/admin', () => ({ getErrors: vi.fn() }));

const occurrence = {
  id: 9,
  occurredAt: '2026-11-30T14:00:00Z',
  kind: 'DATABASE',
  status: 503,
  method: 'POST',
  route: '/api/people/{id}/live-sets',
  exceptionClass: 'org.springframework.dao.QueryTimeoutException',
  message: 'Query timed out after 10s',
  correlationId: 'cid-abc',
  clientBuild: 'ios/1.5.0+46',
  userEmail: 'nate@example.com',
};

describe('AdminErrors', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('shows the totals, the errors grouped by endpoint, and the newest one by one', async () => {
    getErrors.mockResolvedValue({
      last24Hours: 3,
      last7Days: 5,
      last30Days: 12,
      perMinuteCap: 60,
      groups: [
        {
          kind: 'DATABASE',
          method: 'POST',
          route: '/api/people/{id}/live-sets',
          exceptionClass: 'org.springframework.dao.QueryTimeoutException',
          total: 12,
          last24Hours: 3,
          last7Days: 5,
          firstSeen: '2026-11-10T10:00:00Z',
          lastSeen: '2026-11-30T14:00:00Z',
          latestStatus: 503,
          latestMessage: 'Query timed out after 10s',
        },
      ],
      recent: [occurrence],
    });
    render(<AdminErrors />);

    const totals = await screen.findByRole('region', { name: 'Server errors' });
    expect(within(totals).getByText('Last 30 days').nextSibling.textContent).toBe('12');
    expect(within(totals).getByText(/At most 60 a minute/)).toBeInTheDocument();

    const groups = screen.getByRole('region', { name: 'By endpoint' });
    expect(within(groups).getByText('Database')).toBeInTheDocument();
    // The short class name, with the full one on hover.
    expect(within(groups).getByTitle('org.springframework.dao.QueryTimeoutException')).toHaveTextContent(
      'QueryTimeoutException',
    );

    const recent = screen.getByRole('region', { name: 'Most recent' });
    expect(within(recent).getByText('cid-abc')).toBeInTheDocument();
    expect(within(recent).getByText('nate@example.com')).toBeInTheDocument();
    expect(within(recent).getByText('ios/1.5.0+46')).toBeInTheDocument();
  });

  it('says so when there have been none', async () => {
    getErrors.mockResolvedValue({
      last24Hours: 0,
      last7Days: 0,
      last30Days: 0,
      perMinuteCap: 60,
      groups: [],
      recent: [],
    });
    render(<AdminErrors />);
    expect(await screen.findAllByText('No server errors in the last 30 days.')).toHaveLength(2);
  });
});
