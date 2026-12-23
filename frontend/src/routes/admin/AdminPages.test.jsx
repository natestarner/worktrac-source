import { render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import AdminPages from './AdminPages';
import { getPageViews } from '../../api/admin';

vi.mock('../../api/admin', () => ({ getPageViews: vi.fn() }));

describe('AdminPages', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('shows the funnel as shares of the step before, and the pages, referrers and days', async () => {
    getPageViews.mockResolvedValue({
      pages: [
        { source: 'MARKETING', page: '/', today: 4, last7Days: 30, last30Days: 200 },
        { source: 'APP', page: '/register', today: 1, last7Days: 8, last30Days: 40 },
      ],
      days: [
        { day: '2026-11-29', marketing: 10, app: 3 },
        { day: '2026-11-30', marketing: 4, app: 1 },
      ],
      referrers: [{ host: 'google.com', views: 25 }],
      funnel: {
        marketingViews: 200,
        signUpPageViews: 40,
        signUpsStarted: 20,
        householdsCreated: 10,
        newHouseholdsThatLoggedAWorkout: 5,
      },
    });
    render(<AdminPages />);

    const funnel = await screen.findByRole('region', { name: 'Sign-up funnel · last 30 days' });
    expect(within(funnel).getByText('Sign-up page views').nextSibling.textContent).toBe('40 · 20%');
    expect(within(funnel).getByText('Logged a first workout').nextSibling.textContent).toBe('5 · 50%');

    const pages = screen.getByRole('region', { name: 'Pages' });
    expect(within(pages).getByText('Website')).toBeInTheDocument();
    expect(within(pages).getByText('/register')).toBeInTheDocument();

    expect(screen.getByText('google.com')).toBeInTheDocument();
    // Newest day first, as a UTC calendar day (not the day before, west of Greenwich).
    const days = within(screen.getByRole('region', { name: 'By day' })).getAllByRole('row');
    expect(days[1]).toHaveTextContent('Nov 30, 2026');
  });

  const noViews = {
    pages: [],
    days: [],
    referrers: [],
    funnel: { marketingViews: 0, signUpPageViews: 0, signUpsStarted: 0, householdsCreated: 0, newHouseholdsThatLoggedAWorkout: 0 },
  };

  it('shows first workouts by sign-up month, as a share of households past their first 7 days', async () => {
    getPageViews.mockResolvedValue({
      ...noViews,
      firstWorkouts: {
        months: [
          { month: '2026-12', newHouseholds: 6, tooNew: 2, within7Days: 3, later: 0, never: 1 },
          { month: '2026-11', newHouseholds: 1, tooNew: 1, within7Days: 0, later: 0, never: 0 },
        ],
        excludedHouseholds: 17,
      },
    });
    render(<AdminPages />);

    const section = await screen.findByRole('region', { name: 'First workout by sign-up month' });
    expect(within(section).getByText(/17 of Huddle’s own accounts are left out/)).toBeInTheDocument();
    const cells = within(section)
      .getAllByRole('row')
      .slice(1)
      .map((row) => within(row).getAllByRole('cell').map((cell) => cell.textContent));
    expect(cells).toEqual([
      ['December 2026', '6', '3 · 75%', '0', '1', '2'],
      // Nobody has had their 7 days yet: a count, never a 0% that reads as a failure.
      ['November 2026', '1', '0', '0', '0', '1'],
    ]);
  });

  it('still shows the rest when the server is older and sends no first workouts', async () => {
    getPageViews.mockResolvedValue(noViews);
    render(<AdminPages />);
    expect(await screen.findByRole('region', { name: 'Pages' })).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'First workout by sign-up month' })).not.toBeInTheDocument();
  });
});
