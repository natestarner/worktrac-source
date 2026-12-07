import { render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import AdminOverview from './AdminOverview';
import { getOverview } from '../../api/admin';

vi.mock('../../api/admin', () => ({
  getOverview: vi.fn(),
}));

const overview = {
  totalAccounts: 20,
  totalUsers: 24,
  totalPeople: 41,
  totalSessions: 900,
  totalSets: 12000,
  signupsLast7Days: 2,
  signupsLast30Days: 6,
  activeAccountsLast7Days: 8,
  activeAccountsLast30Days: 12,
  pendingRegistrations: 1,
  activeLoginsToday: 4,
  activeLoginsLast7Days: 9,
  activeLoginsLast30Days: 15,
  activeLoginsByPlatformLast30Days: { IOS: 10, WEB: 7 },
  loginsTotal: 24,
  passwordLogins: 18,
  appleLogins: 5,
  googleLogins: 3,
  loginsWithoutPassword: 6,
  accountsByPlan: { FREE: 15, PLUS: 4, PRO: 1 },
  accountsWithRoutines: 10,
  accountsWithCustomExercises: 7,
  accountsWithCheckIns: 2,
  accountsWithMoreThanOneLogin: 3,
  accountsWithoutWorkouts: 5,
  pastDueAccounts: 2,
  cancelingAccounts: 1,
  compedAccounts: 3,
};

function tile(section, label) {
  const region = screen.getByRole('region', { name: section });
  return within(region).getByText(label).nextSibling.textContent;
}

describe('AdminOverview', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('groups the numbers and shows adoption as a share of households', async () => {
    getOverview.mockResolvedValue(overview);
    render(<AdminOverview />);

    expect(await screen.findByRole('region', { name: 'Totals' })).toBeInTheDocument();
    expect(tile('Totals', 'Households')).toBe('20');
    expect(tile('Needs a look', 'Past due')).toBe('2');
    expect(tile('Needs a look', 'Set to cancel')).toBe('1');
    expect(tile('Needs a look', 'Comped')).toBe('3');
    expect(tile('Growth and activity', 'Logins seen · today')).toBe('4');
    expect(tile('Growth and activity', 'On iOS · 30 days')).toBe('10');
    expect(tile('Sign-in methods', 'Apple')).toBe('5 · 21%');
    expect(tile('Sign-in methods', 'Apple or Google only')).toBe('6 · 25%');
    expect(tile('Plans', 'Plus')).toBe('4 · 20%');
    expect(tile('Feature use', 'Made a routine')).toBe('10 · 50%');
    expect(tile('Feature use', 'Never logged a workout')).toBe('5 · 25%');
  });

  it('shows the error rather than a blank page when the overview fails', async () => {
    getOverview.mockRejectedValue(new Error('Something went wrong on our end.'));
    render(<AdminOverview />);
    expect(await screen.findByText('Something went wrong on our end.')).toBeInTheDocument();
  });
});
