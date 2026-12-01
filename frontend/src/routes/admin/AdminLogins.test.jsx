import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import AdminLogins from './AdminLogins';
import { listLogins } from '../../api/admin';

vi.mock('../../api/admin', () => ({
  listLogins: vi.fn(),
}));

const base = {
  platformRole: 'USER',
  createdAt: '2026-10-01T12:00:00Z',
  lockedUntil: null,
  joinedAt: '2026-10-01T12:00:00Z',
  appleLastUsedAt: null,
  googleLastUsedAt: null,
  customExercisesCreated: 0,
};

describe('AdminLogins', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('shows how each login signs in, when it was last seen, and on what', async () => {
    listLogins.mockResolvedValue([
      {
        ...base,
        userId: 1,
        email: 'nate@example.com',
        accountId: 10,
        accountName: 'Starner',
        accountRole: 'OWNER',
        personName: 'Nate',
        signInMethods: ['PASSWORD', 'GOOGLE'],
        lastSeenOn: '2026-11-30',
        activeDaysLast30: 12,
        platformsLast30: ['IOS', 'WEB'],
        latestClientBuild: 'ios/1.5.0+46',
        customExercisesCreated: 3,
      },
      {
        ...base,
        userId: 2,
        email: 'teen@example.com',
        accountId: 10,
        accountName: 'Starner',
        accountRole: 'MANAGER',
        personName: 'Sam',
        signInMethods: ['APPLE'],
        lastSeenOn: null,
        activeDaysLast30: 0,
        platformsLast30: [],
        latestClientBuild: null,
        lockedUntil: '2099-01-01T00:00:00Z',
      },
    ]);
    render(<AdminLogins />);

    expect(await screen.findByText('nate@example.com')).toBeInTheDocument();
    expect(screen.getByText('Password')).toBeInTheDocument();
    expect(screen.getByText('Google')).toBeInTheDocument();
    expect(screen.getByText('Apple')).toBeInTheDocument();
    expect(screen.getByText('iOS')).toBeInTheDocument();
    expect(screen.getByText('Web')).toBeInTheDocument();
    expect(screen.getByText('ios/1.5.0+46')).toBeInTheDocument();
    expect(screen.getByText('12 of last 30 days')).toBeInTheDocument();
    // MANAGER is "Trusted" everywhere a person reads it.
    expect(screen.getByText('Trusted')).toBeInTheDocument();
    expect(screen.getByText('Locked')).toBeInTheDocument();
    // A UTC calendar day renders as that day, not the one before it west of Greenwich.
    expect(screen.getByText(/Nov 30, 2026/)).toBeInTheDocument();
  });

  it('says so when there are no logins', async () => {
    listLogins.mockResolvedValue([]);
    render(<AdminLogins />);
    expect(await screen.findByText('No logins yet.')).toBeInTheDocument();
  });
});
